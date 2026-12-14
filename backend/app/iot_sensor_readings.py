"""Nhận số đo pH đất và lượng mưa (MySQL, bảng iot_sensor_readings, migration 020).

Bản tin cùng topic với mạch nhiệt độ/độ ẩm, ví dụ {"device_uid": "PH_NODE_01", "soil_ph": 5.8}
hoặc {"device_uid": "RAIN_NODE_01", "rainfall": 0.2}. Ruộng lấy từ đăng ký thiết bị, không tin bản tin.
"""
from datetime import datetime, timedelta, timezone

SENSOR_RANGES = {'soil_ph': (0.0, 14.0), 'rainfall': (0.0, 500.0)}


def is_sensor_payload(payload):
    """Bản tin chỉ có pH/mưa; bản tin có nhiệt độ hoặc độ ẩm vẫn đi theo đường ESP32 cũ."""
    return (isinstance(payload, dict) and 'temperature' not in payload and 'humidity' not in payload
            and any(metric in payload for metric in SENSOR_RANGES))


def save_sensor_reading(config, payload, *, topic='', source='esp32_mqtt'):
    """Kiểm tra và lưu một bản tin; bản gửi lại cùng thời điểm không tạo dòng mới."""
    # Import tại chỗ: iot_mqtt cũng import module này.
    from .iot_alerts import CLOCK_SKEW_SECONDS, raise_rainfall_humidity_alerts
    from .iot_mqtt import (
        _db_cursor,
        _finite_number,
        _is_mysql,
        _is_plain_uid,
        _is_reserved_uid,
        _registry_device,
        _resolve_plot_for_device,
    )

    if not _is_mysql(config):
        raise ValueError('Soil pH and rainfall readings need MySQL')
    uid = payload.get('device_uid')
    if not isinstance(uid, str) or not 1 <= len(uid.strip()) <= 100 or not _is_plain_uid(uid.strip()):
        raise ValueError('device_uid must be a non-empty ASCII string (<= 100 chars)')
    uid = uid.strip()
    if _is_reserved_uid(uid):
        raise ValueError('device_uid is reserved')
    values = {metric: _finite_number(payload[metric], metric, *limits)
              for metric, limits in SENSOR_RANGES.items() if metric in payload}
    now = datetime.now(timezone.utc)
    observed = now
    if payload.get('observed_at') is not None:
        if not isinstance(payload['observed_at'], str):
            raise ValueError('observed_at must be an ISO8601 string')
        parsed = datetime.fromisoformat(payload['observed_at'].replace('Z', '+00:00'))
        observed = parsed.astimezone(timezone.utc) if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        if not 2000 <= observed.year <= 9998:
            raise ValueError('observed_at year is out of range')
        if observed > now + timedelta(seconds=CLOCK_SKEW_SECONDS):
            raise ValueError('observed_at is in the future')

    with _db_cursor(config) as (cur, is_mysql):
        device = _registry_device(cur, uid) if is_mysql else None
        if device is not None and device['status'] == 'inactive':
            if source == 'esp32_mqtt':
                return {'ignored': True, 'reason': 'device_inactive', 'device_uid': uid,
                        'observed_at': observed.isoformat(timespec='seconds')}
            raise ValueError('Thiết bị đang ở trạng thái Ngừng hoạt động.')
        plot_id = _resolve_plot_for_device(cur, is_mysql, uid)
        for metric, value in values.items():
            cur.execute('''INSERT INTO iot_sensor_readings
                           (device_uid, plot_id, metric, value, topic, source, observed_at, created_at)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON DUPLICATE KEY UPDATE reading_id=reading_id''',
                        (uid, plot_id, metric, value, topic[:200], source,
                         observed.replace(tzinfo=None), now.replace(tzinfo=None)))
        cur.execute("""UPDATE iot_devices SET status='online', last_seen_at=UTC_TIMESTAMP()
                       WHERE UPPER(device_uid)=UPPER(%s) AND status IN ('online','offline')""", (uid,))
        alert_ids = []
        if 'rainfall' in values and plot_id and (device is None or device['status'] != 'maintenance'):
            cur.execute('''SELECT temperature, humidity FROM esp32_telemetry_readings
                           WHERE plot_id=%s ORDER BY reading_id DESC LIMIT 1''', (plot_id,))
            latest_env = cur.fetchone()
            if latest_env is not None:
                device_id = device['device_id'] if device else None
                alert_ids = raise_rainfall_humidity_alerts(
                    cur,
                    plot_id=plot_id,
                    device_id=device_id,
                    temperature=float(latest_env['temperature']),
                    humidity=float(latest_env['humidity']),
                    rainfall_mm=values['rainfall'],
                    observed_at=observed.isoformat(timespec='seconds'),
                    is_simulated=(source == 'simulated_from_rh'),
                )
    return {'device_uid': uid, 'plot_id': plot_id, 'observed_at': observed.isoformat(timespec='seconds'),
            'alerts_created': alert_ids, **values}
