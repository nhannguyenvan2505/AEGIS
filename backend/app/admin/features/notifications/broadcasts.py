"""SQL cho thông báo hàng loạt. Người nhận được chọn bằng một truy vấn con để không phải kéo danh sách về Python."""
import json

from app.admin.core import db


def _audience_sql(scope, farm_ids):
    """(truy vấn con trả cột user_id, tham số). Chỉ người dùng đang hoạt động; chủ nhiều nông trại chỉ tính một lần."""
    if scope == 'all':
        return ('''SELECT u.user_id FROM users u JOIN roles r ON r.role_id=u.role_id
                   WHERE u.status='active' AND r.role_name='farmer' ''', [])
    marks = ','.join(['%s'] * len(farm_ids))
    return (f'''SELECT DISTINCT f.owner_user_id user_id FROM farms f JOIN users u ON u.user_id=f.owner_user_id
                WHERE u.status='active' AND f.external_id IN ({marks})''', list(farm_ids))


def unknown_farms(farm_ids):
    if not farm_ids:
        return []
    marks = ','.join(['%s'] * len(farm_ids))
    found = {r['external_id'] for r in db.query(f'SELECT external_id FROM farms WHERE external_id IN ({marks})', list(farm_ids))}
    return [f for f in farm_ids if f not in found]


def count(scope, farm_ids):
    sql, params = _audience_sql(scope, farm_ids)
    recipients = db.one(f'SELECT COUNT(*) n FROM ({sql}) r', params)['n']
    with_push = db.one(f'''SELECT COUNT(*) n FROM ({sql}) r WHERE EXISTS (
                           SELECT 1 FROM push_tokens t WHERE t.user_id=r.user_id AND t.disabled_at IS NULL)''', params)['n']
    return recipients, with_push


def find(broadcast_id):
    return db.one('SELECT broadcast_id, recipient_count FROM notification_broadcasts WHERE broadcast_id=%s',
                  (broadcast_id,))


def recent_by(user_id, seconds):
    return db.one('SELECT 1 x FROM notification_broadcasts WHERE created_by=%s AND created_at>UTC_TIMESTAMP(6)-INTERVAL %s SECOND',
                  (user_id, seconds)) is not None


def create(values, user_id, recipients):
    """Ghi lịch sử, rồi một dòng in_app cho mọi người nhận và một dòng push cho người có token. Trả số dòng push."""
    db.execute('''INSERT INTO notification_broadcasts(broadcast_id,title,message,category,scope,farm_ids,recipient_count,created_by,
                  parent_broadcast_id) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)''',
               (values['request_id'], values['title'], values['body'], values['category'], values['scope'],
                json.dumps(values['farm_ids']) if values['farm_ids'] else None, recipients, user_id, values['parent_id']))
    sql, params = _audience_sql(values['scope'], values['farm_ids'])
    head = (values['category'], values['title'], values['body'], user_id, values['request_id'])
    db.execute(f'''INSERT INTO notifications(user_id,channel,category,title,message,delivery_status,sent_at,created_by,broadcast_id)
                   SELECT r.user_id,'in_app',%s,%s,%s,'sent',UTC_TIMESTAMP(),%s,%s FROM ({sql}) r''', [*head, *params])
    pushed = db.execute(f'''INSERT INTO notifications(user_id,channel,category,title,message,delivery_status,created_by,broadcast_id)
                            SELECT r.user_id,'push',%s,%s,%s,'pending',%s,%s FROM ({sql}) r WHERE EXISTS (
                            SELECT 1 FROM push_tokens t WHERE t.user_id=r.user_id AND t.disabled_at IS NULL)''',
                        [*head, *params])[1]
    db.execute('UPDATE notification_broadcasts SET push_count=%s WHERE broadcast_id=%s', (pushed, values['request_id']))
    return pushed


def list_page():
    select = '''b.broadcast_id id, b.title, b.message, b.category, b.scope, b.farm_ids, b.recipient_count, b.push_count,
                b.created_at, b.parent_broadcast_id, p.title parent_title, u.email created_by_email,
                (SELECT COUNT(*) FROM notifications n WHERE n.broadcast_id=b.broadcast_id AND n.channel='in_app'
                 AND n.is_read=1) read_count'''
    return db.paged(select, '''notification_broadcasts b LEFT JOIN users u ON u.user_id=b.created_by
                    LEFT JOIN notification_broadcasts p ON p.broadcast_id=b.parent_broadcast_id''', [], [], 'b.created_at DESC')
