from datetime import datetime, timedelta, timezone

from app.admin.core import db
from app.admin.core.iot_status import threshold_seconds
from app.esp32_hourly_forecast import (DEFAULT_WINDOW_HOURS, MIN_COMPLETE_HOURS, aggregate_esp32_hourly)
from app.esp32_infection_risk import MIN_OBSERVED_HOURS, assess_infection_risk
from app.esp32_projection import DEFAULT_HISTORY_HOURS, HORIZON_HOURS, assess_projected_disease_risk, last_hours

VN = timezone(timedelta(hours=7))
RISK_LEVELS = ('low', 'medium', 'high', 'critical')
RISK_LABELS = {'low': 'Thấp', 'medium': 'Trung bình', 'high': 'Cao', 'critical': 'Nghiêm trọng'}


def _count(sql, params=()):
    return db.one(sql, params)['n']


# created_at của analysis_runs là VARCHAR ISO UTC (có thể 'T' hoặc dấu cách, kèm phần giây lẻ/offset).
# Chuẩn hóa về DATETIME UTC rồi đổi sang giờ Việt Nam bằng CONVERT_TZ (offset cố định, không cần bảng múi giờ).
RUN_VN = "CONVERT_TZ(CAST(REPLACE(SUBSTRING(created_at,1,19),'T',' ') AS DATETIME),'+00:00','+07:00')"
NOW_VN = "CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+07:00')"


def device_counts():
    """online = đã gắn ruộng và có tín hiệu trong ngưỡng; unassigned = chưa gắn ruộng; còn lại offline."""
    seconds = threshold_seconds()
    row = db.one('''SELECT COUNT(*) total,
                    COALESCE(SUM(field_id IS NULL),0) unassigned,
                    COALESCE(SUM(field_id IS NOT NULL AND status NOT IN ('inactive','maintenance')
                                 AND last_seen_at>=UTC_TIMESTAMP()-INTERVAL %s SECOND),0) online
                    FROM iot_devices''', (seconds,))
    total, unassigned, online = int(row['total']), int(row['unassigned']), int(row['online'])
    return {'total': total, 'online': online, 'unassigned': unassigned,
            'offline': total - online - unassigned, 'online_threshold_minutes': round(seconds / 60, 2)}


def overview():
    return dict(
        users={'total': _count('SELECT COUNT(*) n FROM users'),
               'active_7d': _count('SELECT COUNT(*) n FROM users WHERE last_login_at>=UTC_TIMESTAMP()-INTERVAL 7 DAY')},
        farms=_count('SELECT COUNT(*) n FROM farms'),
        plots=_count('SELECT COUNT(*) n FROM farm_fields'),
        devices=device_counts(),
        detections_today=_count(f'SELECT COUNT(*) n FROM analysis_runs WHERE DATE({RUN_VN})=DATE({NOW_VN})'),
        alerts_open=_count("SELECT COUNT(*) n FROM alerts WHERE status='open'"),
    )


def detections_by_day(days):
    rows = db.query(f'''SELECT DATE({RUN_VN}) day, COUNT(*) count FROM analysis_runs
                       WHERE DATE({RUN_VN})>=DATE({NOW_VN})-INTERVAL %s DAY GROUP BY day ORDER BY day''', (days,))
    found = {str(r['day']): int(r['count']) for r in rows}
    today = datetime.now(VN).date()
    # Điền các ngày không có lượt chẩn đoán bằng 0 để đường xu hướng không bị đứt.
    return [{'day': (d := (today - timedelta(days=i)).isoformat()), 'count': found.get(d, 0)} for i in range(days, -1, -1)]


def disease_distribution(days):
    return db.query('''SELECT disease_label disease, COUNT(*) count FROM disease_detections
                       WHERE created_at>=UTC_TIMESTAMP()-INTERVAL %s DAY GROUP BY disease_label
                       ORDER BY count DESC''', (days,))


def users_by_week(days):
    return db.query('''SELECT DATE_FORMAT(created_at,'%%x-W%%v') week, COUNT(*) count FROM users
                       WHERE created_at>=UTC_TIMESTAMP()-INTERVAL %s DAY GROUP BY week ORDER BY week''', (days,))


def hourly_by_field(end_at, window_hours=DEFAULT_WINDOW_HOURS):
    """Gộp số đo ESP32 theo (ruộng, giờ) ngay trong MySQL để không phải tải số đo thô về backend.

    Trả {plot_id: kết quả cùng dạng aggregate_esp32_hourly}; cùng cửa sổ giờ và cùng bộ lọc giá trị.
    """
    window = aggregate_esp32_hourly([], end_at=end_at, window_hours=window_hours)
    start, end = (datetime.fromisoformat(window[k]).replace(tzinfo=None) for k in ('window_start', 'window_end'))
    rows = db.query('''SELECT plot_id, DATE_FORMAT(observed_at,'%%Y-%%m-%%dT%%H:00:00+00:00') hour, COUNT(*) samples,
                       AVG(temperature) avg_t, MIN(temperature) min_t, MAX(temperature) max_t, AVG(humidity) avg_h
                       FROM esp32_telemetry_readings
                       WHERE observed_at>=%s AND observed_at<%s AND plot_id IS NOT NULL
                         AND temperature BETWEEN -50 AND 60 AND humidity BETWEEN 0 AND 100
                       GROUP BY plot_id, hour''', (start, end))
    found = {}
    for row in rows:
        found.setdefault(row['plot_id'], {})[row['hour']] = {
            'start_at': row['hour'], 'status': 'complete', 'sample_count': int(row['samples']),
            'avg_temperature_c': round(float(row['avg_t']), 2), 'min_temperature_c': round(float(row['min_t']), 2),
            'max_temperature_c': round(float(row['max_t']), 2), 'avg_humidity_pct': round(float(row['avg_h']), 2)}
    result = {}
    for plot_id, hours in found.items():
        series = [hours.get(slot['start_at'], slot) for slot in window['hourly_series']]
        complete = sum(slot['status'] == 'complete' for slot in series)
        result[plot_id] = dict(window, hourly_series=series, complete_hours=complete,
                               missing_hours=window['window_hours'] - complete,
                               coverage_ratio=round(complete / window['window_hours'], 4))
    return result


INFECTION_WINDOW_HOURS = 168


def risk_distribution():
    """Đếm ruộng đang hoạt động theo mức nguy cơ dự báo 72h cao nhất từ số đo ESP32 thật (đồng nhất với Mobile & trang Dự báo 72h).

    Ruộng chưa đủ số giờ đo không được xếp mức, chỉ đếm vào insufficient_fields.
    """
    fields = db.query("SELECT external_id FROM farm_fields WHERE status='active'")
    hourly = hourly_by_field(datetime.now(timezone.utc), window_hours=INFECTION_WINDOW_HOURS)
    counts = dict.fromkeys(RISK_LEVELS, 0)
    projected_fields = 0
    for field in fields:
        plot_hourly = hourly.get(field['external_id'])
        if not plot_hourly:
            continue
        projection = assess_projected_disease_risk(last_hours(plot_hourly, DEFAULT_HISTORY_HOURS))
        result = assess_infection_risk(plot_hourly, projection)
        if result['status'] == 'forecast_ready':
            if projection['status'] == 'forecast_ready':
                projected_fields += 1
            worst = max(result['diseases'].values(), key=lambda d: (RISK_LEVELS.index(d['risk_level']), d['score']))
            counts[worst['risk_level']] += 1
    assessed = sum(counts.values())
    items = [{'risk_level': k, 'label': RISK_LABELS[k], 'count': counts[k]} for k in RISK_LEVELS]
    return {'items': items, 'assessed_fields': assessed, 'projected_fields': projected_fields,
            'insufficient_fields': len(fields) - assessed,
            'window_hours': HORIZON_HOURS, 'horizon_hours': HORIZON_HOURS, 'min_hours': MIN_OBSERVED_HOURS}
