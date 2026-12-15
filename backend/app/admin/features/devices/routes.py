import re
import uuid
from datetime import datetime, timezone

from flask import Blueprint, current_app, g, request

from app.admin.core.filters import time_arg
from app.admin.core.sensors import SENSOR_TYPES
from app.admin.core.security import ApiError, audit, body, ok, pick, require_role
from app.admin.features.iot import repository as iot_repo
from app.iot_mqtt import (
    RELEASED_PREFIX,
    get_esp32_config_status,
    publish_esp32_config,
)

from . import repository as repo
from . import transfers

bp = Blueprint('admin_devices', __name__, url_prefix='/api/admin/devices')
STATUSES = ('online', 'offline', 'maintenance', 'inactive')
SOURCES = ('mock', 'synthetic', 'field', 'bench', 'legacy')
FILTERS = ('sensor_type', 'status', 'connection_status', 'source', 'owner_id', 'plot_id')
CONNECTION = ('online', 'offline', 'unassigned')
CODE = re.compile(r'[A-Za-z0-9._-]{1,64}')
HARDWARE_UID = re.compile(r'[\x21-\x7e](?:[\x20-\x7e]{0,98}[\x21-\x7e])?')
RESERVED_PREFIXES = ('mock:', 'raw:', RELEASED_PREFIX)


def _present(row):
    row['is_simulated'] = (
        row['source'] in ('mock', 'synthetic') or row['sensor_type'] in iot_repo.SENSOR_METRICS
    )  # để giao diện gắn nhãn "dữ liệu mô phỏng"
    if row['sensor_type'] in iot_repo.SENSOR_METRICS:
        row['last_value'], row['last_reading_at'] = iot_repo.latest_sensor(
            row['device_uid'], row['sensor_type'], row.get('plot_id')
        )
    return row


def _device(identifier):
    row = repo.find(identifier)
    if row is None:
        raise ApiError('not_found', 'Không tìm thấy thiết bị.', 404)
    return row


@bp.get('')
@require_role()
def list_devices():
    filters = {k: request.args[k] for k in FILTERS if request.args.get(k)}
    if filters.get('connection_status') not in (None, *CONNECTION):
        raise ApiError('invalid_filter', 'connection_status phải là online, offline hoặc unassigned.', 422)
    repo.sync_simulated_sensors([filters['plot_id']] if filters.get('plot_id') else None)
    items, page, size, total = repo.list_page(filters, request.args.get('q'), request.args.get('user'))
    return ok(items=[_present(i) for i in items], page=page, page_size=size, total=total)


@bp.get('/unregistered')
@require_role()
def unregistered_hardware():
    """Mạch ESP32 đã gắn ruộng nhưng chưa đăng ký thành thiết bị: admin thấy và đăng ký được từ danh sách."""
    return ok(items=repo.unregistered())


@bp.get('/<identifier>')
@require_role()
def get_device(identifier):
    repo.sync_simulated_sensors()
    row = repo.detail(identifier)
    if row is None:
        raise ApiError('not_found', 'Không tìm thấy thiết bị.', 404)
    return ok(device=_present(row))


@bp.post('')
@require_role('admin')
def create_device():
    data = body()
    season = repo.season_context(data.get('season_id'))
    if season is None:
        raise ApiError('not_found', 'Không tìm thấy mùa vụ (season_id).', 404)
    # A hardware id means a physical device: do not label it simulated unless the caller says so.
    code, protocol = str(data.get('device_code', '')), data.get('protocol', 'HTTP')
    source = data.get('source', 'field' if data.get('device_uid') else 'mock')
    if not CODE.fullmatch(code):
        raise ApiError('invalid_code', 'device_code chỉ gồm chữ, số, . _ - (tối đa 64).', 422)
    sensor_type = data.get('sensor_type')
    if sensor_type not in SENSOR_TYPES:
        raise ApiError('invalid_sensor_type', 'sensor_type phải là: ' + ', '.join(SENSOR_TYPES) + '.', 422)
    if protocol not in ('MQTT', 'HTTP') or source not in SOURCES:
        raise ApiError('invalid_field', 'protocol hoặc source không hợp lệ.', 422)
    if repo.code_exists(season['user_id'], code):
        raise ApiError('code_exists', 'device_code đã tồn tại cho người dùng này.', 409)
    hardware_uid = _hardware_uid(data.get('device_uid'), season)
    if repo.sensor_taken(season['field_id'], sensor_type):
        raise ApiError('sensor_exists', 'Ruộng này đã có thiết bị loại ' + sensor_type + '.', 409)
    external = str(uuid.uuid4())
    repo.create(dict(external_id=external, device_uid=hardware_uid or external, user_id=season['user_id'], field_id=season['field_id'],
                     crop_cycle_id=season['crop_cycle_id'], device_code=code, device_name=data.get('device_name'), sensor_type=sensor_type,
                     protocol=protocol, firmware_version=data.get('firmware_version'), source=source,
                     created_at=datetime.now(timezone.utc).isoformat(timespec='seconds')))
    if sensor_type in iot_repo.SENSOR_METRICS:
        repo.sync_simulated_sensors()
    audit('device.create', 'device', external, {'device_code': code, 'sensor_type': sensor_type, 'source': source,
                                               'device_uid': hardware_uid})
    return ok(id=external), 201


def _hardware_uid(value, season):
    """The id the physical device sends. Registering it lets the field's owner use it."""
    if value is None or value == '':
        return None
    uid = value.strip() if isinstance(value, str) else ''
    if not HARDWARE_UID.fullmatch(uid) or uid.lower() == 'unknown' or uid.lower().startswith(RESERVED_PREFIXES):
        raise ApiError('invalid_device_uid', 'device_uid: 1–100 ký tự ASCII, không dùng "Unknown" hoặc tiền tố '
                       '"mock:", "raw:", "released:".', 422)
    if repo.uid_exists(uid):
        raise ApiError('device_uid_exists', 'device_uid đã được đăng ký.', 409)
    if repo.uid_bound_elsewhere(uid, season['field_id']):
        raise ApiError('device_bound_elsewhere',
                       'device_uid đang được gán cho ruộng khác; gỡ hoặc đổi binding trước.', 409)
    return uid


@bp.post('/<identifier>/release')
@require_role('admin')
def release_device(identifier):
    """Free a hardware id so it can be registered for another field.

    The record and everything stored about it stay; it loses the hardware id, its
    sensor slot and any binding. Readings already stored stay with their plot.
    """
    device = repo.registration(identifier)
    if device is None:
        raise ApiError('not_found', 'Không tìm thấy thiết bị.', 404)
    uid = device['device_uid']
    repo.lock_binding(uid)
    device = repo.registration(identifier, lock=True)  # another release may have run while waiting
    if device['device_uid'] != uid or uid == identifier or uid.lower().startswith(RESERVED_PREFIXES):
        raise ApiError('nothing_to_release', 'Thiết bị không có ID phần cứng đang đăng ký.', 409)
    repo.release(device['device_id'], uid, RELEASED_PREFIX + identifier)
    audit('device.release', 'device', identifier, {'device_uid': uid, 'plot_id': device['plot_id']})
    return ok(released_device_uid=uid)


@bp.get('/<identifier>/config')
@require_role()
def get_remote_config(identifier):
    device = repo.registration(identifier)
    if device is None:
        raise ApiError('not_found', 'Không tìm thấy thiết bị.', 404)
    uid = device['device_uid']
    if not uid or uid == identifier or uid.lower().startswith(RESERVED_PREFIXES):
        return ok(remote_config=None)
    return ok(remote_config=get_esp32_config_status(current_app.config, uid))


@bp.put('/<identifier>/config')
@require_role('admin')
def update_remote_config(identifier):
    device = repo.registration(identifier)
    if device is None:
        raise ApiError('not_found', 'Không tìm thấy thiết bị.', 404)
    uid = device['device_uid']
    if not uid or uid == identifier or uid.lower().startswith(RESERVED_PREFIXES):
        raise ApiError('no_hardware_uid', 'Thiết bị chưa có ID phần cứng ESP32 (device_uid).', 422)
    data = body()
    try:
        result = publish_esp32_config(
            current_app,
            uid,
            interval_ms=data.get('interval_ms'),
            wifi_ssid=data.get('wifi_ssid'),
            wifi_pass=data.get('wifi_pass'),
            restart=bool(data.get('restart', False)),
        )
    except ValueError as exc:
        raise ApiError('invalid_remote_config', str(exc), 422)
    audit('device.remote_config', 'device', identifier, {
        'device_uid': uid,
        'interval_ms': data.get('interval_ms'),
        'wifi_ssid': (str(data.get('wifi_ssid') or '').strip() or None),
        'restart': bool(data.get('restart', False)),
        'published': result['published'],
    })
    return ok(**result)


@bp.put('/<identifier>')
@require_role('admin')
def update_device(identifier):
    device = _device(identifier)
    data = pick(body(), ('device_name', 'firmware_version', 'status', 'sensor_type'))
    if not data:
        raise ApiError('invalid_body', 'Không có trường nào để cập nhật.', 400)
    if 'status' in data and data['status'] not in STATUSES:
        raise ApiError('invalid_status', 'status không hợp lệ.', 422)
    if 'sensor_type' in data:
        if data['sensor_type'] not in SENSOR_TYPES:
            raise ApiError('invalid_sensor_type', 'sensor_type không hợp lệ.', 422)
        if repo.sensor_taken(device['field_id'], data['sensor_type'], device['device_id']):
            raise ApiError('sensor_exists', 'Ruộng này đã có thiết bị loại ' + data['sensor_type'] + '.', 409)
    update_fields = dict(data)
    if data.get('status') == 'offline':
        update_fields['last_seen_at'] = None
    repo.update(device['device_id'], update_fields)
    audit('device.update', 'device', identifier,
          {'before': {'status': device['status'], 'sensor_type': device['sensor_type']}, 'after': data})
    return ok()


@bp.get('/<identifier>/telemetry')
@require_role()
def telemetry(identifier):
    """Số đo ESP32 thật theo device_uid. Chỉ khi thiết bị chưa có số đo thật mới trả dữ liệu mô phỏng (simulated=true)."""
    device = _device(identifier)
    start, end = time_arg('from'), time_arg('to')
    real = repo.real_telemetry(repo.device_uid_of(device['device_id']), start, end)
    if real:
        return ok(items=real, simulated=False, source='esp32')
    return ok(items=repo.telemetry(device['device_id'], start, end), simulated=True, source='mock')


@bp.get('/<identifier>/transfers')
@require_role()
def transfer_history(identifier):
    device = _device(identifier)
    return ok(items=transfers.history(device['device_id']))


@bp.post('/<identifier>/transfer')
@require_role('admin')
def transfer_device(identifier):
    """Chuyển thiết bị sang ruộng khác CỦA CÙNG chủ sở hữu. Không tạo thiết bị mới; một giao dịch duy nhất."""
    data = body()
    if data.get('confirm') is not True:
        raise ApiError('confirmation_required', 'Cần xác nhận (confirm=true) trước khi chuyển thiết bị.', 400)
    reason = data.get('reason')
    if reason is not None and (not isinstance(reason, str) or len(reason.strip()) > 500):
        raise ApiError('invalid_field', 'Lý do phải là chuỗi tối đa 500 ký tự.', 422)
    device = transfers.lock_device(identifier)
    if device is None:
        raise ApiError('not_found', 'Không tìm thấy thiết bị.', 404)
    target = transfers.lock_target(str(data.get('to_plot_id') or ''))
    if target is None:
        raise ApiError('not_found', 'Không tìm thấy ruộng đích (to_plot_id).', 404)
    if target['field_id'] == device['field_id']:
        raise ApiError('same_plot', 'Thiết bị đã ở ruộng này.', 409)
    if target['user_id'] != device['user_id']:
        raise ApiError('owner_mismatch', 'Chỉ được chuyển thiết bị giữa các ruộng của cùng một chủ sở hữu.', 409)
    if target['status'] != 'active':
        raise ApiError('plot_inactive', 'Ruộng đích đang ngừng hoạt động.', 409)
    if device['sensor_type'] and transfers.sensor_taken(target['field_id'], device['sensor_type'], device['device_id']):
        raise ApiError('sensor_exists', 'Ruộng đích đã có thiết bị loại ' + device['sensor_type'] + '.', 409)
    cycle = transfers.active_cycle(target['field_id'])  # mùa vụ cũ thuộc ruộng cũ nên không giữ lại
    transfers.move(device['device_id'], target['field_id'], cycle)
    uid = device['device_uid']
    if uid != identifier and not uid.lower().startswith(RESERVED_PREFIXES):
        repo.lock_binding(uid)
        transfers.set_binding(uid, target['external_id'])  # số đo mới sẽ được gắn vào ruộng đích
    transfers.record(dict(device_id=device['device_id'], from_field_id=device['field_id'], from_name=device['from_name'],
                          to_field_id=target['field_id'], to_name=target['field_name'], from_cycle=device['crop_cycle_id'],
                          to_cycle=cycle, user_id=g.user['user_id'], reason=(reason or '').strip() or None))
    audit('device.transfer', 'device', identifier, {'from': device['from_name'], 'to': target['field_name'],
                                                    'to_plot_id': target['external_id'], 'reason': reason})
    return ok(plot_id=target['external_id'])
