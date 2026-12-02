"""Ghi nông trại/ruộng. Admin chỉ sửa trường mô tả; chủ sở hữu (owner_user_id/user_id) không bao giờ bị cập nhật."""
from app.admin.core import db

FARM_COLUMNS = {'name': 'farm_name', 'address': 'address', 'manager': 'manager', 'notes': 'description'}
PLOT_COLUMNS = {'name': 'field_name', 'area_ha': 'area_ha', 'crop_type': 'crop_type', 'soil_type': 'soil_type',
                'location_text': 'location_text', 'status': 'status'}


def owner_user(external_id):
    return db.one('SELECT user_id FROM users WHERE external_id=%s', (external_id,))


def farm_row(identifier):
    return db.one('SELECT farm_id, owner_user_id FROM farms WHERE external_id=%s', (identifier,))


def plot_row(identifier):
    return db.one('SELECT field_id FROM farm_fields WHERE external_id=%s', (identifier,))


def insert_farm(values):
    db.execute('''INSERT INTO farms(external_id,owner_user_id,farm_name,address,manager,description,version,
                  api_created_at,api_updated_at) VALUES (%(id)s,%(user_id)s,%(name)s,%(address)s,%(manager)s,%(notes)s,1,
                  %(now)s,%(now)s)''', values)


def update_farm(farm_id, fields, now):
    sets = ','.join(f'{FARM_COLUMNS[k]}=%s' for k in fields)  # khóa lấy từ danh sách cố định
    db.execute(f'UPDATE farms SET {sets}, api_updated_at=%s, version=version+1 WHERE farm_id=%s',
               [*fields.values(), now, farm_id])


def insert_plot(values):
    db.execute('''INSERT INTO farm_fields(external_id,farm_id,user_id,field_name,area_ha,crop_type,soil_type,location_text,
                  status,api_created_at) VALUES (%(id)s,%(farm_id)s,%(user_id)s,%(name)s,%(area_ha)s,%(crop_type)s,
                  %(soil_type)s,%(location_text)s,%(status)s,%(now)s)''', values)


def update_plot(field_id, fields):
    sets = ','.join(f'{PLOT_COLUMNS[k]}=%s' for k in fields)
    db.execute(f'UPDATE farm_fields SET {sets} WHERE field_id=%s', [*fields.values(), field_id])
