"""Số đo giả lập để demo cho thiết bị có nguồn `mock`.

Số được tính từ device_uid và thời gian mỗi lần đọc: không ghi database, và cùng một thời điểm luôn cho cùng
một giá trị. Chỉ phục vụ trang quản trị.
"""
import hashlib
import math
from datetime import datetime, timedelta, timezone

from app.admin.core.sensors import measures_of
from app.admin.features.iot import repository as iot

UNITS = {'temperature': '°C', 'humidity': '%', 'soil_ph': 'pH', 'rainfall': 'mm'}
STEP = timedelta(minutes=5)


def applies(row):
    """Chỉ thiết bị mô phỏng đã gắn ruộng và không bị admin tạm ngừng mới "gửi" số đo."""
    return (row.get('source') == 'mock' and bool(row.get('sensor_type')) and bool(row.get('plot_id'))
            and row.get('status') not in ('maintenance', 'inactive'))


def _noise(*parts):
    """Số giả ngẫu nhiên 0..1, ổn định theo tham số."""
    digest = hashlib.sha256('|'.join(map(str, parts)).encode()).digest()
    return int.from_bytes(digest[:4], 'big') / 0xFFFFFFFF


def _value(uid, kind, moment):
    """Một lần đo (mỗi 5 phút): giá trị tại thời điểm đó; riêng mưa là số mm rơi trong 5 phút đó."""
    slot = iot.bucket_key(moment, 5)
    if kind in ('temperature', 'humidity'):
        local = moment.astimezone(iot.VN)
        # -1..1, nóng nhất khoảng 14 giờ; độ ẩm đi ngược nhiệt độ.
        day = math.cos(2 * math.pi * (local.hour + local.minute / 60 - 14) / 24)
        shift = _noise(uid, kind, 'base') - 0.5
        if kind == 'temperature':
            return round(28 + shift * 2 + 3.5 * day + (_noise(uid, kind, slot) - 0.5) * 0.3, 1)
        return round(80 + shift * 6 - 10 * day + (_noise(uid, kind, slot) - 0.5) * 1.2, 1)
    if kind == 'soil_ph':
        base = 5.6 + _noise(uid, 'base') * 0.8
        daily = 0.18 * math.sin(2 * math.pi * (slot % 288) / 288 + _noise(uid, 'phase') * 6)
        return round(base + daily + (_noise(uid, slot) - 0.5) * 0.06, 2)
    block, offset = divmod(slot, 36)  # mỗi khối 3 giờ: có hoặc không có một cơn mưa
    if _noise(uid, 'rain', block) > 0.25:
        return 0.0
    shape = math.sin(math.pi * (offset + 0.5) / 36)
    return round(_noise(uid, 'peak', block) * 1.2 * shape * (0.6 + 0.8 * _noise(uid, slot)), 2)


def _now():
    return iot.EPOCH + STEP * iot.bucket_key(datetime.now(timezone.utc), 5)


def apply(row):
    """Gắn số đo mới nhất vào dòng thiết bị. Lượng mưa là tổng 24 giờ gần nhất."""
    if not applies(row):
        return row
    now, uid = _now(), row['device_uid']
    for kind in measures_of(row['sensor_type']):
        if kind in ('temperature', 'humidity'):
            row['last_' + kind] = _value(uid, kind, now)
        elif kind == 'rainfall':
            row['last_value'] = round(sum(_value(uid, kind, now - STEP * i) for i in range(288)), 1)
        else:
            row['last_value'] = _value(uid, kind, now)
    stamp = now.astimezone(iot.VN).isoformat(timespec='seconds')
    row.update(last_reading_at=stamp, last_seen_at=stamp, connection_status='online')
    return row


def series(row, kind, hours, bucket):
    """Cùng dạng điểm với /iot/hourly. Trung bình mỗi khung; riêng mưa `avg` là tổng mm của khung."""
    if not applies(row):
        return []
    uid, now = row['device_uid'], _now()
    points = []
    for start in iot.window(hours, bucket)[1]:
        steps = [start + STEP * i for i in range(bucket // 5)]
        values = [_value(uid, kind, moment) for moment in steps if moment <= now]
        total = kind == 'rainfall'
        points.append({'hour': start.astimezone(iot.VN).isoformat(timespec='seconds'),
                       'avg': round(sum(values) if total else sum(values) / len(values), 2) if values else None,
                       'min': min(values) if values else None, 'max': max(values) if values else None, 'n': len(values)})
    return points
