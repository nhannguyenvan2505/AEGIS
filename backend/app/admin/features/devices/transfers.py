"""Chuyển thiết bị IoT giữa các ruộng. Mọi hàm chạy trong giao dịch của request: lỗi => rollback toàn bộ."""
from app.admin.core import db
from app.admin.core.sensors import conflicting


def lock_device(identifier):
    return db.one('''SELECT d.device_id, d.device_uid, d.user_id, d.field_id, d.crop_cycle_id, d.sensor_type,
                     f.field_name from_name FROM iot_devices d LEFT JOIN farm_fields f ON f.field_id=d.field_id
                     WHERE d.external_id=%s FOR UPDATE''', (identifier,))


def lock_target(plot_external_id):
    return db.one('''SELECT field_id, user_id, field_name, status, external_id FROM farm_fields
                     WHERE external_id=%s FOR UPDATE''', (plot_external_id,))


def sensor_taken(field_id, sensor_type, device_id):
    # Đọc có khóa (FOR UPDATE) để thấy thay đổi đã commit của giao dịch khác, không dùng snapshot cũ.
    kinds = conflicting(sensor_type)  # thiết bị tích hợp loại trừ cảm biến rời cùng thông số
    return db.one(f'SELECT 1 x FROM iot_devices WHERE field_id=%s AND sensor_type IN ({",".join(["%s"] * len(kinds))}) '
                  'AND device_id<>%s FOR UPDATE', (field_id, *kinds, device_id)) is not None


def active_cycle(field_id):
    row = db.one("SELECT crop_cycle_id FROM crop_cycles WHERE field_id=%s AND status='active' "
                 'ORDER BY start_date DESC, crop_cycle_id DESC LIMIT 1', (field_id,))
    return row['crop_cycle_id'] if row else None


def move(device_id, field_id, cycle_id):
    db.execute('UPDATE iot_devices SET field_id=%s, crop_cycle_id=%s WHERE device_id=%s', (field_id, cycle_id, device_id))


def set_binding(device_uid, plot_external_id):
    db.execute('''INSERT INTO esp32_device_bindings(device_uid, plot_id, updated_at) VALUES (%s,%s,UTC_TIMESTAMP(6))
                  ON DUPLICATE KEY UPDATE plot_id=VALUES(plot_id), updated_at=VALUES(updated_at)''',
               (device_uid, plot_external_id))


def record(values):
    db.execute('''INSERT INTO iot_device_transfers(device_id,from_field_id,from_field_name,to_field_id,to_field_name,
                  from_crop_cycle_id,to_crop_cycle_id,transferred_by,reason)
                  VALUES (%(device_id)s,%(from_field_id)s,%(from_name)s,%(to_field_id)s,%(to_name)s,
                  %(from_cycle)s,%(to_cycle)s,%(user_id)s,%(reason)s)''', values)


def history(device_id):
    return db.query('''SELECT t.transfer_id id, t.transferred_at, t.from_field_name, t.to_field_name,
                       fp.external_id from_plot_id, tp.external_id to_plot_id, t.reason,
                       u.email by_email, u.full_name by_name
                       FROM iot_device_transfers t LEFT JOIN farm_fields fp ON fp.field_id=t.from_field_id
                       LEFT JOIN farm_fields tp ON tp.field_id=t.to_field_id LEFT JOIN users u ON u.user_id=t.transferred_by
                       WHERE t.device_id=%s ORDER BY t.transferred_at DESC, t.transfer_id DESC LIMIT 200''', (device_id,))
