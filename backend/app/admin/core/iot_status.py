"""Trạng thái kết nối thiết bị IoT suy ra từ tín hiệu thực tế (last_seen_at), không dùng cột status lưu cứng."""
from app.admin.core import db

ONLINE_MINUTES_KEY = 'iot_online_threshold_minutes'
DEFAULT_ONLINE_MINUTES = 5  # khớp ngưỡng cảnh báo mất kết nối (iot_alerts.OFFLINE_AFTER_SECONDS)


def threshold_minutes():
    row = db.one('SELECT setting_value v FROM system_settings WHERE setting_key=%s', (ONLINE_MINUTES_KEY,))
    try:
        value = int(row['v']) if row else DEFAULT_ONLINE_MINUTES
    except (TypeError, ValueError):
        return DEFAULT_ONLINE_MINUTES
    return value if 0 < value <= 100_000 else DEFAULT_ONLINE_MINUTES


def connection_case(minutes, alias='d'):
    """unassigned = chưa gắn ruộng; online = có tín hiệu trong ngưỡng; còn lại offline. `minutes` luôn được ép về int."""
    return (f"CASE WHEN {alias}.field_id IS NULL THEN 'unassigned' "
            f"WHEN {alias}.last_seen_at>=UTC_TIMESTAMP()-INTERVAL {int(minutes)} MINUTE THEN 'online' ELSE 'offline' END")
