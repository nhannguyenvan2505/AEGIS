from datetime import datetime, timedelta, timezone

from app.admin.core import db
from app.admin.core.iot_status import threshold_seconds

VN = timezone(timedelta(hours=7))
RISK_LEVELS = ('low', 'medium', 'high', 'critical')
RISK_LABELS = {'low': 'Thấp', 'medium': 'Trung bình', 'high': 'Cao', 'critical': 'Nghiêm trọng'}
MIN_REAL_RISK_ROWS = 5
# Dữ liệu minh họa chỉ trả về khi dữ liệu thật quá ít; không bao giờ ghi vào DB.
SAMPLE_RISK = {'low': 12, 'medium': 7, 'high': 3, 'critical': 1}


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


def risk_distribution(days):
    """Luôn trả đủ 4 mức theo thứ tự thấp→nghiêm trọng. Thiếu dữ liệu thật thì trả mẫu có cờ simulated."""
    rows = db.query('''SELECT risk_level, COUNT(*) count FROM risk_predictions
                       WHERE predicted_at>=UTC_TIMESTAMP()-INTERVAL %s DAY GROUP BY risk_level''', (days,))
    real = {r['risk_level']: int(r['count']) for r in rows}
    real_total = sum(real.values())
    simulated = real_total < MIN_REAL_RISK_ROWS
    source = SAMPLE_RISK if simulated else real
    items = [{'risk_level': k, 'label': RISK_LABELS[k], 'count': source.get(k, 0)} for k in RISK_LEVELS]
    return {'items': items, 'simulated': simulated, 'real_total': real_total}
