"""Phần dùng chung của thiết bị ảo: đọc cấu hình, tìm thiết bị ảo trong database, sinh số đo."""
import hashlib
import math
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'backend'))

import pymysql  # noqa: E402

from app.database_config import settings  # noqa: E402

VN = timezone(timedelta(hours=7))
EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
# Thiết bị ảo là thiết bị đăng ký với nguồn này.
VIRTUAL_SOURCE = 'synthetic'
SUPPORTED = ('air_climate', 'soil_ph', 'rainfall')


def load_mqtt_env():
    """Cùng file cấu hình với backend (backend/.env.mqtt); biến môi trường đã đặt được ưu tiên."""
    path = ROOT / 'backend' / '.env.mqtt'
    if path.exists():
        for line in path.read_text(encoding='utf-8').splitlines():
            key, _, value = line.strip().partition('=')
            if key.startswith('AEGIS_') and value:
                os.environ.setdefault(key, value.strip().strip('"\''))


def connect():
    return pymysql.connect(**settings()['MYSQL'], charset='utf8mb4', cursorclass=pymysql.cursors.DictCursor,
                           autocommit=False, connect_timeout=5)


def virtual_devices(connection, only=()):
    """Thiết bị ảo đang được phép chạy: đã gán ruộng, không bảo trì/ngừng."""
    with connection.cursor() as cur:
        cur.execute('''SELECT d.device_uid, d.sensor_type, f.external_id plot_id, f.field_name
                       FROM iot_devices d JOIN farm_fields f ON f.field_id=d.field_id
                       WHERE d.source=%s AND d.status IN ('online','offline') ORDER BY d.device_uid''', (VIRTUAL_SOURCE,))
        rows = cur.fetchall()
    connection.commit()
    return [r for r in rows if r['sensor_type'] in SUPPORTED and (not only or r['device_uid'] in only)]


def _noise(*parts):
    """Số giả ngẫu nhiên 0..1, ổn định theo tham số."""
    digest = hashlib.sha256('|'.join(map(str, parts)).encode()).digest()
    return int.from_bytes(digest[:4], 'big') / 0xFFFFFFFF


def sample(device, moment, seconds):
    """Số đo của một thiết bị tại `moment`; `seconds` là khoảng cách tới bản tin trước (để tính mm mưa)."""
    uid, kind = device['device_uid'], device['sensor_type']
    tick = int((moment - EPOCH).total_seconds())
    local = moment.astimezone(VN)
    if kind == 'air_climate':
        day = math.cos(2 * math.pi * (local.hour + local.minute / 60 - 14) / 24)  # nóng nhất khoảng 14 giờ
        # Khoảng 1/4 số ngày là đợt ẩm cao: độ ẩm trên 85% phần lớn thời gian.
        humid = 12.0 if _noise(uid, 'humid', local.toordinal() // 3) < 0.25 else 0.0
        temperature = 28 + 3.5 * day - humid * 0.15 + (_noise(uid, 't', tick) - 0.5) * 0.3
        humidity = 80 - 9 * day + humid + (_noise(uid, 'h', tick) - 0.5) * 1.2
        return {'temperature': round(temperature, 2), 'humidity': round(min(humidity, 99.0), 2)}
    if kind == 'soil_ph':
        daily = 0.18 * math.sin(2 * math.pi * (tick % 86400) / 86400 + _noise(uid, 'phase') * 6)
        return {'soil_ph': round(5.6 + _noise(uid, 'base') * 0.8 + daily + (_noise(uid, tick) - 0.5) * 0.06, 2)}
    block, offset = divmod(tick, 3 * 3600)  # mỗi khối 3 giờ: có hoặc không có một cơn mưa
    if _noise(uid, 'rain', block) > 0.25:
        return {'rainfall': 0.0}
    per_5_min = _noise(uid, 'peak', block) * 1.2 * math.sin(math.pi * offset / (3 * 3600))
    return {'rainfall': round(max(per_5_min, 0.0) * seconds / 300, 2)}
