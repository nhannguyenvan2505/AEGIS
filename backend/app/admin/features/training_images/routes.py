import io
import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from flask import Blueprint, current_app, g, request, send_file
from PIL import Image, ImageOps

from app.admin.core.security import ApiError, audit, body, ok, optional_text, require_role
from app.confirmed_photos import LABELS, fingerprint

from . import repository as repo

bp = Blueprint('admin_training_images', __name__, url_prefix='/api/admin/training-images')
STATUSES = ('pending', 'accepted', 'rejected')
EXPORT_LIMIT = 500


def _file(relative):
    """Tệp ảnh trong thư mục tải lên, hoặc None (kể cả đường dẫn thoát ra ngoài)."""
    root = Path(current_app.config['UPLOAD_DIR']).resolve()
    path = (root / relative).resolve()
    return path if root in path.parents and path.is_file() else None


def clean_jpeg(path):
    """Ảnh đã xoay đúng chiều, ghi lại từ điểm ảnh nên không còn EXIF, GPS hay thông tin máy.

    None nếu tệp không đọc được thành ảnh.
    """
    try:
        with Image.open(path) as source:
            pixels = ImageOps.exif_transpose(source).convert('RGB')
    except (OSError, ValueError, SyntaxError):  # UnidentifiedImageError là OSError
        current_app.logger.warning('Unreadable training image %s', path.name)
        return None
    clean = Image.new('RGB', pixels.size)
    clean.paste(pixels)
    out = io.BytesIO()
    clean.save(out, 'JPEG', quality=95)
    out.seek(0)
    return out


@bp.get('')
@require_role('admin')
def list_images():
    status = request.args.get('status') or 'pending'
    if status not in STATUSES:
        raise ApiError('invalid_filter', 'status là pending, accepted hoặc rejected.', 422)
    items, page, size, total = repo.list_page(status)
    for item in items:
        item['image_url'] = f'/api/admin/training-images/{item["id"]}/image'
        item['expires_at'] = repo.expires_at(item['reviewed_at']) if item['decision'] == 'rejected' else None
    return ok(items=items, page=page, page_size=size, total=total, pending=repo.pending_summary())


@bp.get('/<identifier>/image')
@require_role('admin')
def image(identifier):
    relative = repo.image_path(identifier)
    path = _file(relative) if relative else None
    cleaned = clean_jpeg(path) if path else None
    if cleaned is None:
        raise ApiError('not_found', 'Không tìm thấy ảnh.', 404)
    return send_file(cleaned, mimetype='image/jpeg')


@bp.put('/<identifier>')
@require_role('admin')
def review(identifier):
    data = body()
    decision = data.get('decision')
    if decision not in ('accepted', 'rejected'):
        raise ApiError('invalid_field', 'decision là accepted hoặc rejected.', 422)
    note = optional_text(data, 'note', 200)
    # Không gửi label thì giữ nguyên xác nhận cũ; gửi null thì bỏ xác nhận.
    label = data.get('label')
    if label is not None and label not in LABELS:
        raise ApiError('invalid_field', 'label là ' + ', '.join(LABELS) + ' hoặc null.', 422)
    relative = repo.image_path(identifier)
    if relative is None:  # không tồn tại, hoặc chủ ảnh đã rút đồng ý
        raise ApiError('not_found', 'Không tìm thấy ảnh được phép dùng.', 404)
    print_ = None
    if label is not None and decision == 'accepted':
        path = _file(relative)
        print_ = fingerprint(path) if path else None
        if print_ is None:
            raise ApiError('not_found', 'Không đọc được ảnh để ghi nhớ.', 404)
    moment = datetime.now(timezone.utc).isoformat()
    repo.review(identifier, decision, note, g.user['id'], moment)
    if print_ is not None:
        repo.confirm(identifier, label, *print_, g.user['id'], moment)
    elif decision == 'rejected' or 'label' in data:
        repo.unconfirm(identifier)
    audit('training_image.review', 'analysis', identifier, {'decision': decision, 'label': label})
    return ok()


@bp.get('/export')
@require_role('admin')
def export():
    """Zip các ảnh đã giữ (chủ ảnh vẫn đồng ý) để vẽ khung. Gợi ý của model chỉ nằm trong manifest, không phải nhãn."""
    rows = repo.accepted(EXPORT_LIMIT + 1)
    manifest, archive = [], io.BytesIO()
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_STORED) as zipped:
        for row in rows[:EXPORT_LIMIT]:
            path = _file(row['path'])
            cleaned = clean_jpeg(path) if path else None
            if cleaned is None:
                continue
            name = f'images/{row["id"]}.jpg'
            zipped.writestr(name, cleaned.getvalue())
            manifest.append({'file': name, 'captured_on': str(row['created_at'])[:10],
                             'model_version': row['model_version'], 'note': row['note'],
                             'user_answer': row['user_answer'], 'confirmed_label': row['confirmed_label'],
                             'model_suggestions': repo.detections(row['id'])})
        zipped.writestr('manifest.json', json.dumps(
            {'images': manifest, 'truncated': len(rows) > EXPORT_LIMIT}, ensure_ascii=False, indent=1, default=str))
    audit('training_image.export', 'analysis', None, {'images': len(manifest)})
    archive.seek(0)
    return send_file(archive, mimetype='application/zip', as_attachment=True, download_name='aegis-anh-huan-luyen.zip')
