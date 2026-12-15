from flask import Blueprint, current_app, request

from app.admin.core import db
from app.admin.core.security import ApiError, audit, body, ok, require_role
from app.simulated_rainfall import sync_simulated_plot_sensors
from app.iot_mqtt import (
    bind_device_to_plot,
    get_mqtt_status,
    publish_esp32_config,
    query_esp32_telemetry,
    save_esp32_reading,
)

from . import repository as repo

bp = Blueprint('admin_iot', __name__, url_prefix='/api/admin/iot')


@bp.get('/readings')
@require_role()
def list_esp32_readings():
    raw_limit = request.args.get('limit', '50')
    if not raw_limit.isascii() or not raw_limit.isdigit() or not 1 <= int(raw_limit) <= 200:
        raise ApiError('invalid_limit', 'limit phải từ 1 đến 200.', 422)
    data = query_esp32_telemetry(
        current_app.config,
        plot_ids=None,  # administrators see every device
        plot_id=request.args.get('plot_id') or None,
        device_uid=request.args.get('device_uid') or None,
        limit=int(raw_limit),
    )
    return ok(mqtt=get_mqtt_status(current_app), **data)


@bp.post('/ingest')
@require_role('admin')
def ingest_esp32():
    payload = body()
    try:
        item = save_esp32_reading(
            current_app.config,
            payload,
            source='esp32_admin',
            trust_plot_id=True,  # administrators may assign any plot
        )
    except ValueError as exc:
        raise ApiError('invalid_telemetry', str(exc), 422)
    audit('iot.ingest', 'esp32', item['device_uid'], {'temperature': item['temperature'], 'humidity': item['humidity']})
    return ok(item=item), 201


@bp.put('/bindings')
@require_role('admin')
def bind_esp32():
    payload = body()
    device_uid = str(payload.get('device_uid', '')).strip()
    plot_id = payload.get('plot_id')
    if plot_id:
        plot = db.one('SELECT external_id FROM farm_fields WHERE external_id=%s', (str(plot_id),))
        if plot is None:
            raise ApiError('not_found', 'Không tìm thấy ruộng (plot_id).', 404)
    try:
        item = bind_device_to_plot(current_app.config, device_uid, plot_id, payload.get('device_name'))
    except ValueError as exc:
        raise ApiError('invalid_binding', str(exc), 422)
    audit('iot.bind', 'esp32', item['device_uid'], {'plot_id': item['plot_id']})
    return ok(item=item)


@bp.put('/config')
@require_role('admin')
def push_esp32_config():
    """Push Wi-Fi / interval config directly by hardware device_uid (even before registration)."""
    payload = body()
    uid = str(payload.get('device_uid', '')).strip()
    try:
        result = publish_esp32_config(
            current_app,
            uid,
            interval_ms=payload.get('interval_ms'),
            wifi_ssid=payload.get('wifi_ssid'),
            wifi_pass=payload.get('wifi_pass'),
            restart=bool(payload.get('restart', False)),
        )
    except ValueError as exc:
        raise ApiError('invalid_remote_config', str(exc), 422)
    audit('iot.remote_config', 'esp32', uid, {
        'interval_ms': payload.get('interval_ms'),
        'wifi_ssid': (str(payload.get('wifi_ssid') or '').strip() or None),
        'restart': bool(payload.get('restart', False)),
        'published': result['published'],
    })
    return ok(**result)



def _round(value):
    return None if value is None else round(float(value), 1)


def _series(rows, starts, prefix, bucket):
    """Đủ các khung liên tiếp; khung không có số đo giữ null để biểu đồ để trống thay vì nối giả."""
    by_slot = {int(r['slot']): r for r in rows}
    points = []
    for start in starts:
        row = by_slot.get(repo.bucket_key(start, bucket))
        points.append({'hour': start.astimezone(repo.VN).isoformat(timespec='seconds'),
                       'avg': _round(row[prefix + '_avg']) if row else None, 'min': _round(row[prefix + '_min']) if row else None,
                       'max': _round(row[prefix + '_max']) if row else None, 'n': int(row['n']) if row else 0})
    return points


@bp.get('/hourly')
@require_role()
def hourly():
    """Số đo gộp theo khung của một ruộng (plot_id) hoặc một thiết bị (device_uid): đủ 4 thông số, từ số đo đã lưu."""
    plot_id, device_uid = request.args.get('plot_id') or None, request.args.get('device_uid') or None
    if bool(plot_id) == bool(device_uid):
        raise ApiError('invalid_filter', 'Chỉ truyền một trong plot_id hoặc device_uid.', 422)
    raw = request.args.get('hours', '24')
    if not raw.isascii() or not raw.isdigit() or not 1 <= int(raw) <= repo.MAX_HOURS:
        raise ApiError('invalid_hours', f'hours phải từ 1 đến {repo.MAX_HOURS}.', 422)
    hours = int(raw)
    raw_bucket = request.args.get('bucket', '60')
    if raw_bucket not in [str(b) for b in repo.BUCKETS]:
        raise ApiError('invalid_bucket', 'bucket (phút) phải là 5, 30, 60 hoặc 180.', 422)
    bucket = int(raw_bucket)
    if plot_id and not repo.plot_exists(plot_id):
        raise ApiError('not_found', 'Không tìm thấy ruộng.', 404)
    with db.get_db().cursor() as cur:
        sync_simulated_plot_sensors(cur, plot_ids=[plot_id] if plot_id else None)
    since, starts = repo.window(hours, bucket)
    rows = repo.hourly_rows(since, plot_id=plot_id, device_uid=device_uid, bucket=bucket)
    installed = repo.plot_sensor_types(plot_id) if plot_id else set()

    def metric(name, unit, prefix):
        points = _series(rows, starts, prefix, bucket) if prefix else []
        if any(p['n'] for p in points):
            status = 'ok'
        elif plot_id and name not in installed and not rows:
            status = 'no_device'  # ruộng chưa gắn thiết bị đo thông số này
        else:
            status = 'no_data'
        return {'unit': unit, 'status': status, 'points': points}

    metrics = {'temperature': metric('temperature', '°C', 't'), 'humidity': metric('humidity', '%', 'h')}
    sensor_rows = repo.sensor_rows(since, plot_id=plot_id, device_uid=device_uid, bucket=bucket)
    for name, unit in zip(repo.SENSOR_METRICS, ('pH', 'mm')):
        configured = not plot_id or name in installed
        by_slot = {int(r['slot']): r for r in sensor_rows if r['metric'] == name} if configured else {}
        points = []
        for start in starts:
            row = by_slot.get(repo.bucket_key(start, bucket))
            # Lượng mưa: `avg` là tổng mm của khung; pH: trung bình.
            main = 'v_sum' if name == 'rainfall' else 'v_avg'
            points.append({'hour': start.astimezone(repo.VN).isoformat(timespec='seconds'),
                           **{key: round(float(row[column]), 2) if row else None
                              for key, column in (('avg', main), ('min', 'v_min'), ('max', 'v_max'))},
                           'n': int(row['n']) if row else 0})
        status = 'no_device' if not configured else ('ok' if by_slot else 'no_data')
        metrics[name] = {'unit': unit, 'status': status, 'points': points}
    return ok(hours=hours, metrics=metrics)
