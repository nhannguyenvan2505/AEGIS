"""Kiểm tra yêu cầu soạn thông báo của admin."""
import uuid

from app.admin.core.security import ApiError

CATEGORIES = ('system', 'maintenance', 'advisory', 'announcement')
SCOPES = ('all', 'farms')
MAX_FARMS = 200
TITLE_MAX, MESSAGE_MAX = 200, 2000


def _uuid(value, label):
    try:
        return str(uuid.UUID(str(value)))
    except ValueError:
        raise ApiError('invalid_field', f'{label} phải là UUID hợp lệ.', 422) from None


def _text(data, key, label, limit):
    value = data.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ApiError('invalid_field', f'{label} không được để trống.', 422)
    value = value.strip()
    if len(value) > limit:
        raise ApiError('invalid_field', f'{label} tối đa {limit} ký tự.', 422)
    return value


def audience(data):
    """(scope, farm_ids). `all` không được kèm danh sách nông trại để tránh gửi nhầm phạm vi."""
    scope = data.get('scope')
    if scope not in SCOPES:
        raise ApiError('invalid_field', 'scope phải là all hoặc farms.', 422)
    farm_ids = data.get('farm_ids') or []
    if scope == 'all':
        if farm_ids:
            raise ApiError('invalid_field', 'Phạm vi "all" không đi kèm farm_ids.', 422)
        return scope, []
    if not isinstance(farm_ids, list) or not 1 <= len(farm_ids) <= MAX_FARMS:
        raise ApiError('invalid_field', f'Chọn từ 1 đến {MAX_FARMS} nông trại.', 422)
    return scope, sorted({_uuid(f, 'farm_ids') for f in farm_ids})


def message(data):
    category = data.get('category')
    if category not in CATEGORIES:
        raise ApiError('invalid_field', 'category phải là: ' + ', '.join(CATEGORIES) + '.', 422)
    scope, farm_ids = audience(data)
    parent = data.get('replaces')
    return dict(parent_id=_uuid(parent, 'replaces') if parent else None, request_id=_uuid(data.get('request_id'), 'request_id'), title=_text(data, 'title', 'Tiêu đề', TITLE_MAX),
                body=_text(data, 'message', 'Nội dung', MESSAGE_MAX), category=category, scope=scope, farm_ids=farm_ids)
