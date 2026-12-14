from app.admin.core import db
from app.admin.core.filters import like as _user_like, user_clause
from app.admin.core.sensors import conflicting
from app.admin.core.iot_status import connection_case, threshold_seconds
from app.simulated_rainfall import sync_simulated_plot_sensors


def sync_simulated_sensors(plot_ids=None):
    with db.get_db().cursor() as cur:
        sync_simulated_plot_sensors(cur, plot_ids=plot_ids)

# Số đo mới nhất lấy từ esp32_telemetry_readings theo device_uid (không phân biệt hoa/thường, như binding).
LATEST = """LEFT JOIN esp32_telemetry_readings lr ON lr.reading_id=(SELECT MAX(r.reading_id)
           FROM esp32_telemetry_readings r WHERE r.device_uid=CONVERT(d.device_uid USING utf8mb4))"""
SOURCE = f'''iot_devices d LEFT JOIN farm_fields p ON p.field_id=d.field_id
            LEFT JOIN farms f ON f.farm_id=p.farm_id
            LEFT JOIN crop_cycles c ON c.crop_cycle_id=d.crop_cycle_id JOIN users u ON u.user_id=d.user_id {LATEST}'''


def _select(case):
    return f'''d.external_id id, d.device_code, d.device_uid, d.device_name, d.protocol, d.firmware_version,
            d.sensor_type, d.status, {case} connection_status, d.source, d.last_seen_at, d.installed_at, d.api_created_at created_at,
            lr.temperature last_temperature, lr.humidity last_humidity, lr.observed_at last_reading_at,
            p.external_id plot_id, p.field_name plot_name, f.external_id farm_id, f.farm_name,
            c.external_id season_id, c.name season_name,
            u.external_id owner_id, u.email owner_email, u.full_name owner_name'''


def list_page(filters, q=None, user=None):
    case = connection_case(threshold_seconds())
    columns = {'sensor_type': 'd.sensor_type', 'status': 'd.status', 'source': 'd.source', 'owner_id': 'u.external_id',
               'plot_id': 'p.external_id', 'connection_status': case}
    where = [f'{columns[k]}=%s' for k in filters if k in columns]
    params = [v for k, v in filters.items() if k in columns]
    if user:
        where.append(user_clause()); params += [_user_like(user)] * 2
    if q:
        like = '%' + q.replace('%', r'\%').replace('_', r'\_') + '%'
        where.append('(d.device_code LIKE %s OR d.device_name LIKE %s)'); params += [like, like]
    return db.paged(_select(case), SOURCE, where, params, 'd.device_id DESC')


def unregistered():
    """Mạch ESP32 đã gắn ruộng (esp32_device_bindings) nhưng chưa có dòng trong iot_devices.

    Danh sách thiết bị đọc iot_devices nên không thấy các mạch này. Kết nối suy ra từ số đo gần nhất,
    cùng ngưỡng phút với thiết bị đã đăng ký. season_id là mùa vụ đang hoạt động của ruộng (có thể trống).
    """
    # Số đo mới nhất gộp một lần cho mọi mạch (skip scan trên idx_esp32_device_latest); truy vấn con
    # tương quan đọc lại toàn bộ lịch sử của từng mạch nhiều lần.
    seconds = int(threshold_seconds())
    return db.query(f'''SELECT b.device_uid, b.device_name, b.updated_at bound_at,
            p.external_id plot_id, p.field_name plot_name, f.external_id farm_id, f.farm_name,
            u.external_id owner_id, u.email owner_email, u.full_name owner_name,
            (SELECT c.external_id FROM crop_cycles c WHERE c.field_id=p.field_id AND c.status='active'
             ORDER BY c.start_date DESC, c.crop_cycle_id DESC LIMIT 1) season_id,
            lr.temperature last_temperature, lr.humidity last_humidity, lr.observed_at last_reading_at,
            CASE WHEN lr.created_at>=UTC_TIMESTAMP()-INTERVAL {seconds} SECOND THEN 'online' ELSE 'offline' END connection_status
            FROM esp32_device_bindings b
            JOIN farm_fields p ON p.external_id=CONVERT(b.plot_id USING utf8mb4)
            JOIN farms f ON f.farm_id=p.farm_id JOIN users u ON u.user_id=p.user_id
            LEFT JOIN (SELECT device_uid, MAX(reading_id) reading_id FROM esp32_telemetry_readings
                 GROUP BY device_uid) newest ON newest.device_uid=b.device_uid
            LEFT JOIN esp32_telemetry_readings lr ON lr.reading_id=newest.reading_id
            WHERE b.plot_id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM iot_devices d WHERE UPPER(d.device_uid)=UPPER(CONVERT(b.device_uid USING utf8mb4)))
            ORDER BY b.updated_at DESC, b.device_uid''')


def detail(identifier):
    return db.one(f'SELECT {_select(connection_case(threshold_seconds()))} FROM {SOURCE} WHERE d.external_id=%s', (identifier,))


def find(identifier):
    return db.one('SELECT device_id, field_id, sensor_type, status FROM iot_devices WHERE external_id=%s', (identifier,))


def registration(identifier, lock=False):
    return db.one('''SELECT d.device_id, d.device_uid, p.external_id plot_id FROM iot_devices d
                     LEFT JOIN farm_fields p ON p.field_id=d.field_id WHERE d.external_id=%s'''
                  + (' FOR UPDATE' if lock else ''), (identifier,))


def lock_binding(device_uid):
    # The row a claim locks first: a claim running now either finishes before the
    # release or sees that the device is no longer registered.
    db.execute('''INSERT INTO esp32_device_bindings(device_uid, plot_id, updated_at)
                  VALUES (%s,NULL,UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE device_uid=device_uid''', (device_uid,))


def release(device_id, device_uid, placeholder):
    db.execute("UPDATE iot_devices SET device_uid=%s, sensor_type=NULL, status='inactive' WHERE device_id=%s",
               (placeholder, device_id))
    db.execute('DELETE FROM esp32_device_bindings WHERE device_uid=%s', (device_uid,))


def season_context(season_external_id):
    return db.one('SELECT crop_cycle_id, field_id, user_id FROM crop_cycles WHERE external_id=%s', (season_external_id,))


def code_exists(user_id, code):
    return db.one('SELECT 1 x FROM iot_devices WHERE user_id=%s AND device_code=%s', (user_id, code)) is not None


def uid_exists(device_uid):
    # The column is case-sensitive but bindings are not.
    return db.one('SELECT 1 x FROM iot_devices WHERE UPPER(device_uid)=UPPER(%s)', (device_uid,)) is not None


def uid_bound_elsewhere(device_uid, field_id):
    return db.one('''SELECT 1 x FROM esp32_device_bindings b WHERE b.device_uid=%s AND b.plot_id IS NOT NULL
                     AND b.plot_id<>(SELECT external_id FROM farm_fields WHERE field_id=%s)''',
                  (device_uid, field_id)) is not None


def sensor_taken(field_id, sensor_type, exclude_device_id=None):
    kinds = conflicting(sensor_type)  # thiết bị tích hợp loại trừ cảm biến rời cùng thông số
    return db.one(f'SELECT 1 x FROM iot_devices WHERE field_id=%s AND sensor_type IN ({",".join(["%s"] * len(kinds))}) AND device_id<>%s',
                  (field_id, *kinds, exclude_device_id or 0)) is not None


def create(values):
    db.execute('''INSERT INTO iot_devices(external_id,user_id,field_id,crop_cycle_id,device_uid,device_code,device_name,sensor_type,
                  protocol,firmware_version,status,source,api_created_at)
                  VALUES (%(external_id)s,%(user_id)s,%(field_id)s,%(crop_cycle_id)s,%(device_uid)s,%(device_code)s,
                  %(device_name)s,%(sensor_type)s,%(protocol)s,%(firmware_version)s,'offline',%(source)s,%(created_at)s)''', values)


def update(device_id, fields):
    sets = ','.join(f'{k}=%s' for k in fields)  # khóa lấy từ danh sách cố định ở routes
    db.execute(f'UPDATE iot_devices SET {sets} WHERE device_id=%s', [*fields.values(), device_id])


def real_telemetry(device_uid, start=None, end=None, limit=200):
    """Số đo ESP32 thật của một thiết bị, mới nhất trước. Trả cùng dạng với telemetry mô phỏng để giao diện dùng chung."""
    where, params = ['r.device_uid=CONVERT(%s USING utf8mb4)'], [device_uid]
    if start:
        where.append('r.observed_at>=%s'); params.append(start)
    if end:
        where.append('r.observed_at<=%s'); params.append(end)
    return db.query(f'''SELECT r.observed_at start_at, r.temperature air_temperature_c, r.humidity relative_humidity_pct, NULL leaf_wet
                        FROM esp32_telemetry_readings r WHERE {' AND '.join(where)}
                        ORDER BY r.reading_id DESC LIMIT %s''', [*params, limit])


def device_uid_of(device_id):
    return db.one('SELECT device_uid FROM iot_devices WHERE device_id=%s', (device_id,))['device_uid']


def telemetry(device_id, start=None, end=None):
    where, params = ['device_id=%s'], [device_id]
    if start:
        where.append('start_at>=%s'); params.append(start)
    if end:
        where.append('start_at<=%s'); params.append(end)
    return db.query(f'''SELECT start_at, air_temperature_c, relative_humidity_pct, leaf_wet
                        FROM mock_hourly_readings WHERE {' AND '.join(where)} ORDER BY start_at DESC LIMIT 500''', params)
