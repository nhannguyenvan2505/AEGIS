"""Trạng thái kết nối thiết bị IoT suy ra từ tín hiệu thực tế (last_seen_at), không dùng cột status lưu cứng."""
from app.admin.core import db

ONLINE_MINUTES_KEY = 'iot_online_threshold_minutes'
DEFAULT_ONLINE_SECONDS = 180  # khớp ngưỡng cảnh báo mất kết nối (iot_alerts.OFFLINE_AFTER_SECONDS)


def threshold_seconds():
    row = db.one('SELECT setting_value v FROM system_settings WHERE setting_key=%s', (ONLINE_MINUTES_KEY,))
    try:
        value = int(row['v']) if row else None
    except (TypeError, ValueError):
        return DEFAULT_ONLINE_SECONDS
    return value * 60 if value is not None and 0 < value <= 100_000 else DEFAULT_ONLINE_SECONDS


def threshold_minutes():
    return round(threshold_seconds() / 60, 2)


def connection_case(seconds, alias='d'):
    """unassigned = chưa gắn ruộng; inactive/maintenance = offline về kết nối; online = có tín hiệu trong ngưỡng. `seconds` luôn được ép về int."""
    return (f"CASE WHEN {alias}.field_id IS NULL THEN 'unassigned' "
            f"WHEN {alias}.status IN ('inactive','maintenance') THEN 'offline' "
            f"WHEN {alias}.last_seen_at>=UTC_TIMESTAMP()-INTERVAL {int(seconds)} SECOND THEN 'online' ELSE 'offline' END")
