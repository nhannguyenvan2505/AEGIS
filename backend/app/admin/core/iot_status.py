"""Trạng thái kết nối thiết bị IoT suy ra từ tín hiệu thực tế (last_seen_at), không dùng cột status lưu cứng."""
from app.admin.core import db

ONLINE_SECONDS_KEY = 'iot_online_threshold_seconds'
ONLINE_MINUTES_KEY = 'iot_online_threshold_minutes'
DEFAULT_ONLINE_SECONDS = 15  # 3 chu kỳ gửi 5 giây của ESP32: rút nguồn sau ~15s sẽ chuyển Offline


def threshold_seconds():
    sec_row = db.one('SELECT setting_value v FROM system_settings WHERE setting_key=%s', (ONLINE_SECONDS_KEY,))
    if sec_row is not None:
        try:
            sec_val = int(sec_row['v'])
            if 5 <= sec_val <= 6_000_000:
                return sec_val
        except (TypeError, ValueError):
            pass
    row = db.one('SELECT setting_value v FROM system_settings WHERE setting_key=%s', (ONLINE_MINUTES_KEY,))
    try:
        value = float(row['v']) if row else None
    except (TypeError, ValueError):
        return DEFAULT_ONLINE_SECONDS
    # Giá trị seed mặc định '5' phút từ migration 017 quá dài cho mạch gửi 5s/lần; ưu tiên 15s mặc định.
    if value is None or value == 5.0 or not 0 < value <= 100_000:
        return DEFAULT_ONLINE_SECONDS
    return max(5, int(round(value * 60)))


def threshold_minutes():
    return round(threshold_seconds() / 60, 2)


def connection_case(seconds, alias='d'):
    """unassigned = chưa gắn ruộng; inactive/maintenance = offline về kết nối; online = có tín hiệu trong ngưỡng. `seconds` luôn được ép về int."""
    return (f"CASE WHEN {alias}.field_id IS NULL THEN 'unassigned' "
            f"WHEN {alias}.status IN ('inactive','maintenance') THEN 'offline' "
            f"WHEN {alias}.last_seen_at>=UTC_TIMESTAMP()-INTERVAL {int(seconds)} SECOND THEN 'online' ELSE 'offline' END")
