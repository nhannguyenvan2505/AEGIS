"""Hộp thư thông báo của nông dân: liệt kê, đánh dấu đã đọc.

Chỉ đọc các dòng `in_app` của chính người dùng. Dòng `push` chỉ là hàng đợi gửi Expo nên không hiện ở đây.
MySQL only: SQLite fixtures không có các cột thông báo mới.
"""
from datetime import timezone

from flask import Blueprint, current_app, g, jsonify, request

from .auth import require_auth
from .limits import check_limit
from .repositories import repository

inbox = Blueprint('notification_inbox', __name__, url_prefix='/api/notifications')
_SELECT = '''SELECT notification_id id, category, title, message, is_read, created_at, read_at
             FROM notifications WHERE user_id=%s AND channel='in_app' '''


@inbox.after_request
def private(response):
    response.headers['Cache-Control'] = 'private, no-store'
    response.vary.add('Authorization')
    return response


def _error(code, message, status):
    return jsonify(success=False, error={'code': code, 'message': message}), status


def _unavailable():
    if current_app.config.get('STORAGE_BACKEND') != 'mysql':
        return _error('notifications_unavailable', 'Thông báo cần STORAGE_BACKEND=mysql.', 503)
    return None


def _iso(value):
    """Lưu dạng UTC không múi giờ."""
    return None if value is None else value.replace(tzinfo=timezone.utc).isoformat(timespec='seconds')


def _item(row):
    return dict(row, is_read=bool(row['is_read']), created_at=_iso(row['created_at']), read_at=_iso(row['read_at']))


def _positive(name, default, maximum):
    raw = request.args.get(name, default)
    if len(request.args.getlist(name)) > 1 or not raw.isascii() or not raw.isdigit() or len(raw) > 7:
        return None
    value = int(raw)
    return value if 1 <= value <= maximum else None


@inbox.get('')
@require_auth
def list_notifications():
    blocked = _unavailable()
    if blocked is not None:
        return blocked
    page, size = _positive('page', '1', 1_000_000), _positive('page_size', '20', 100)
    if page is None or size is None:
        return _error('invalid_pagination', 'page tối đa 1000000; page_size từ 1 đến 100.', 400)
    unread_only = request.args.get('unread') == '1'
    with repository(current_app.config) as repo:
        user = repo.uid(g.user['id'])
        unread = repo.one("SELECT COUNT(*) n FROM notifications WHERE user_id=%s AND channel='in_app' AND is_read=0", (user,))['n']
        scope = " AND is_read=0" if unread_only else ''
        total = repo.one("SELECT COUNT(*) n FROM notifications WHERE user_id=%s AND channel='in_app'" + scope, (user,))['n']
        rows = repo.all(_SELECT + scope + ' ORDER BY created_at DESC, notification_id DESC LIMIT %s OFFSET %s',
                        (user, size, (page - 1) * size))
    pages = (total + size - 1) // size
    return jsonify(success=True, items=[_item(r) for r in rows], unread_count=unread,
                   pagination=dict(page=page, page_size=size, total=total, total_pages=pages, has_next=page < pages))


@inbox.post('/<int:notification_id>/read')
@require_auth
def mark_read(notification_id):
    blocked = _unavailable() or check_limit('notification_read', g.user['id'], 'FARM_WRITE_LIMIT')
    if blocked is not None:
        return blocked
    with repository(current_app.config) as repo:
        user = repo.uid(g.user['id'])
        row = repo.one(_SELECT + ' AND notification_id=%s', (user, notification_id))
        if row is None:
            return _error('notification_not_found', 'Không tìm thấy thông báo.', 404)
        repo.execute('''UPDATE notifications SET is_read=1, read_at=COALESCE(read_at,UTC_TIMESTAMP())
                        WHERE notification_id=%s AND user_id=%s AND channel='in_app' ''', (notification_id, user))
        row = repo.one(_SELECT + ' AND notification_id=%s', (user, notification_id))
    return jsonify(success=True, item=_item(row))


@inbox.post('/read-all')
@require_auth
def mark_all_read():
    blocked = _unavailable() or check_limit('notification_read', g.user['id'], 'FARM_WRITE_LIMIT')
    if blocked is not None:
        return blocked
    with repository(current_app.config) as repo:
        user = repo.uid(g.user['id'])
        repo.execute('''UPDATE notifications SET is_read=1, read_at=COALESCE(read_at,UTC_TIMESTAMP())
                        WHERE user_id=%s AND channel='in_app' AND is_read=0''', (user,))
    return jsonify(success=True)
