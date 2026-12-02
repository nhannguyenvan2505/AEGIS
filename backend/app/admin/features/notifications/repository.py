from app.admin.core import db
from app.admin.core.filters import like as _like, user_clause

SELECT = '''n.notification_id id, n.channel, n.category, n.title, n.message, n.delivery_status, n.is_read,
            n.sent_at, n.read_at, n.created_at, n.broadcast_id, n.last_error,
            u.email user_email, u.full_name user_name, c.email created_by_email'''
SOURCE = 'notifications n JOIN users u ON u.user_id=n.user_id LEFT JOIN users c ON c.user_id=n.created_by'
FILTER_COLUMNS = {'delivery_status': 'n.delivery_status', 'category': 'n.category', 'channel': 'n.channel',
                  'broadcast_id': 'n.broadcast_id'}


def list_page(filters, user=None):
    where = [f'{FILTER_COLUMNS[k]}=%s' for k in filters if k in FILTER_COLUMNS]
    params = [v for k, v in filters.items() if k in FILTER_COLUMNS]
    if user:
        where.append(user_clause()); params += [_like(user)] * 2
    return db.paged(SELECT, SOURCE, where, params, 'n.notification_id DESC')


def detail(notification_id):
    return db.one(f'SELECT {SELECT} FROM {SOURCE} WHERE n.notification_id=%s', (notification_id,))


def requeue_failed(notification_id):
    return db.execute("UPDATE notifications SET delivery_status='pending' WHERE notification_id=%s "
                      "AND delivery_status='failed'", (notification_id,))[1]
