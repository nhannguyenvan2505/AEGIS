from flask import Blueprint, g, request

from app.admin.core.security import ApiError, audit, body, ok, require_role

from . import broadcasts, repository as repo
from . import validation

bp = Blueprint('admin_notifications', __name__, url_prefix='/api/admin/notifications')
FILTERS = ('delivery_status', 'category', 'channel', 'broadcast_id')
MIN_SECONDS_BETWEEN_BROADCASTS = 10


def _found(row):
    if row is None:
        raise ApiError('not_found', 'Không tìm thấy thông báo.', 404)
    return row


@bp.get('')
@require_role()
def list_notifications():
    filters = {k: request.args[k] for k in FILTERS if request.args.get(k)}
    items, page, size, total = repo.list_page(filters, request.args.get('user') or None)
    return ok(items=items, page=page, page_size=size, total=total)


@bp.get('/<int:notification_id>')
@require_role()
def get_notification(notification_id):
    return ok(item=_found(repo.detail(notification_id)))


@bp.post('/<int:notification_id>/resend')
@require_role('admin')
def resend(notification_id):
    """Đặt lại về pending; việc gửi thật do tiến trình đẩy thông báo (database/deliver_push.py) xử lý."""
    if not repo.requeue_failed(notification_id):
        if repo.detail(notification_id) is None:
            raise ApiError('not_found', 'Không tìm thấy thông báo.', 404)
        raise ApiError('not_resendable', 'Chỉ gửi lại được thông báo ở trạng thái failed.', 409)
    audit('notification.resend', 'notification', notification_id)
    return ok()


@bp.get('/broadcasts')
@require_role()
def list_broadcasts():
    items, page, size, total = broadcasts.list_page()
    return ok(items=items, page=page, page_size=size, total=total)


@bp.post('/broadcast/preview')
@require_role('admin')
def preview_broadcast():
    """Đếm người nhận trước khi gửi, để admin xác nhận đúng phạm vi."""
    scope, farm_ids = validation.audience(body())
    missing = broadcasts.unknown_farms(farm_ids)
    recipients, with_push = broadcasts.count(scope, farm_ids)
    return ok(recipient_count=recipients, push_count=with_push, unknown_farm_ids=missing)


@bp.post('/broadcast')
@require_role('admin')
def send_broadcast():
    values = validation.message(body())
    existing = broadcasts.find(values['request_id'])
    if existing is not None:  # cùng request_id gửi lại (bấm đúp, thử lại khi lỗi mạng): không gửi lần hai
        return ok(id=existing['broadcast_id'], recipient_count=existing['recipient_count'], duplicate=True)
    if values['parent_id'] and broadcasts.find(values['parent_id']) is None:
        raise ApiError('not_found', 'Không tìm thấy thông báo gốc (replaces).', 404)
    missing = broadcasts.unknown_farms(values['farm_ids'])
    if missing:
        raise ApiError('farm_not_found', f'Không tìm thấy {len(missing)} nông trại đã chọn.', 404)
    user_id = g.user['user_id']
    if broadcasts.recent_by(user_id, MIN_SECONDS_BETWEEN_BROADCASTS):
        raise ApiError('too_fast', f'Chờ {MIN_SECONDS_BETWEEN_BROADCASTS} giây giữa hai lần gửi.', 429)
    recipients, _ = broadcasts.count(values['scope'], values['farm_ids'])
    if recipients == 0:
        raise ApiError('no_recipients', 'Không có người nhận nào đang hoạt động trong phạm vi đã chọn.', 422)
    pushed = broadcasts.create(values, user_id, recipients)
    audit('notification.broadcast', 'broadcast', values['request_id'],
          {'title': values['title'], 'category': values['category'], 'scope': values['scope'],
           'farm_ids': values['farm_ids'], 'recipient_count': recipients, 'push_count': pushed,
           'replaces': values['parent_id']})
    return ok(id=values['request_id'], recipient_count=recipients, push_count=pushed, duplicate=False), 201
