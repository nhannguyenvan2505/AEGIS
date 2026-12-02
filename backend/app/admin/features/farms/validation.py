"""Kiểm tra dữ liệu mô tả nông trại/ruộng do admin nhập. Không có trường chủ sở hữu ở đây (không cho đổi)."""
from app.admin.core.security import ApiError

PLOT_STATUSES = ('active', 'inactive')
FARM_TEXT = {'name': 150, 'address': 500, 'manager': 120, 'notes': 5000}
PLOT_TEXT = {'name': 150, 'crop_type': 100, 'soil_type': 100, 'location_text': 500}
LABELS = {'name': 'Tên', 'address': 'Địa chỉ', 'manager': 'Người quản lý', 'notes': 'Ghi chú', 'crop_type': 'Loại cây trồng',
          'soil_type': 'Loại đất', 'location_text': 'Vị trí'}


def _text(key, value, limit, required):
    value = '' if value is None else value
    if not isinstance(value, str):
        raise ApiError('invalid_field', f'{LABELS[key]} phải là chuỗi.', 422)
    value = value.strip()
    if required and not value:
        raise ApiError('invalid_field', f'{LABELS[key]} không được để trống.', 422)
    if len(value) > limit:
        raise ApiError('invalid_field', f'{LABELS[key]} tối đa {limit} ký tự.', 422)
    return value


def _area(value):
    if value is None or value == '':
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 < value <= 1_000_000:
        raise ApiError('invalid_field', 'Diện tích (ha) phải là số lớn hơn 0 và không quá 1.000.000.', 422)
    return float(value)


def farm_fields(data, creating):
    """Khi tạo: bắt buộc `name`; khi sửa: chỉ kiểm tra các trường được gửi."""
    out = {}
    for key, limit in FARM_TEXT.items():
        if key in data or creating:
            out[key] = _text(key, data.get(key), limit, key == 'name')
    return out


def plot_fields(data, creating):
    out = {}
    for key, limit in PLOT_TEXT.items():
        required = key in ('name', 'crop_type')
        if key in data or creating:
            out[key] = _text(key, data.get(key), limit, required)
    if 'soil_type' in out:
        out['soil_type'] = out['soil_type'] or None
    if 'area_ha' in data or creating:
        out['area_ha'] = _area(data.get('area_ha'))
    if 'status' in data or creating:
        status = data.get('status', 'active')
        if status not in PLOT_STATUSES:
            raise ApiError('invalid_field', 'Trạng thái phải là active hoặc inactive.', 422)
        out['status'] = status
    return out
