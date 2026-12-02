"""Số đo ESP32 gộp theo giờ (giờ Việt Nam, UTC+7) để xem độ biến động, thay vì vẽ từng gói 6 giây."""
from datetime import datetime, timedelta, timezone

from app.admin.core import db
from app.admin.core.sensors import measures_of

VN = timezone(timedelta(hours=7))
MAX_HOURS = 168


def window(hours):
    """Mốc đầu cửa sổ (UTC, không múi giờ) và danh sách `hours` giờ liên tiếp tới giờ hiện tại, tính theo giờ VN."""
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    starts = [now - timedelta(hours=i) for i in range(hours - 1, -1, -1)]
    return starts[0].replace(tzinfo=None), starts


def plot_exists(plot_external_id):
    return db.one('SELECT 1 x FROM farm_fields WHERE external_id=%s', (plot_external_id,)) is not None


def plot_sensor_types(plot_external_id):
    rows = db.query('''SELECT DISTINCT d.sensor_type FROM iot_devices d JOIN farm_fields p ON p.field_id=d.field_id
                       WHERE p.external_id=%s AND d.sensor_type IS NOT NULL''', (plot_external_id,))
    return {m for r in rows for m in measures_of(r['sensor_type'])}  # thiết bị tích hợp tính cho cả nhiệt độ và độ ẩm


def hourly_rows(since, plot_id=None, device_uid=None):
    """Mỗi giờ một dòng: trung bình, thấp nhất, cao nhất của nhiệt độ và độ ẩm, số lần đo. Giờ lấy từ observed_at (UTC) cộng 7 tiếng."""
    where, params = ['r.observed_at>=%s'], [since]
    if plot_id:
        where.append('r.plot_id=%s'); params.append(plot_id)
    if device_uid:
        where.append('r.device_uid=CONVERT(%s USING utf8mb4)'); params.append(device_uid)
    return db.query(f'''SELECT DATE_FORMAT(r.observed_at,'%%Y-%%m-%%d %%H') utc_hour, COUNT(*) n,
                        AVG(r.temperature) t_avg, MIN(r.temperature) t_min, MAX(r.temperature) t_max,
                        AVG(r.humidity) h_avg, MIN(r.humidity) h_min, MAX(r.humidity) h_max
                        FROM esp32_telemetry_readings r WHERE {' AND '.join(where)}
                        GROUP BY utc_hour ORDER BY utc_hour''', params)
