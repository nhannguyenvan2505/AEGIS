import sqlite3
import re
from datetime import datetime, timezone
from pathlib import Path

from flask import Blueprint, current_app, g, jsonify, request, send_file
from .auth import require_auth
from .limits import limit_detection
from .idempotency import reserve, mark_uncertain, release

from .ai_service import AIServiceError, known_quality_issues, predict_image
from .storage import save_analysis, get_analysis, list_analyses, get_image_record
from .repeat_scan import same_model
from .repositories import repository
from . import confirmed_photos

api = Blueprint('api', __name__)


@api.get('/health')
def health():
    # Liveness only: this endpoint does not imply the AI service is ready.
    return jsonify(success=True, service='aegis-backend', status='running')


@api.post('/api/disease/detect')
@require_auth
@limit_detection
def detect():
    key = request.headers.get('Idempotency-Key')
    if key is not None and re.fullmatch(r'[A-Za-z0-9._:-]{1,128}', key) is None:
        return jsonify(success=False, error={'code': 'invalid_idempotency_key', 'message': 'Idempotency-Key: 1–128 ký tự ASCII chữ, số hoặc . _ : -.'}), 400
    images = request.files.getlist('image')
    if len(images) != 1:
        return jsonify(success=False, error={'code': 'missing_or_multiple_images', 'message': 'Gửi đúng một file ở trường image.'}), 400
    payload = images[0].stream.read(current_app.config['MAX_IMAGE_BYTES'] + 1)
    if not payload:
        return jsonify(success=False, error={'code': 'empty_image', 'message': 'File ảnh rỗng.'}), 400
    if len(payload) > current_app.config['MAX_IMAGE_BYTES']:
        return jsonify(success=False, error={'code': 'upload_too_large', 'message': 'Ảnh tối đa 8 MiB.'}), 413
    # AI decodes actual bytes and validates format, dimensions and orientation.
    key_hash = None
    try:
        # Only for requests without an Idempotency-Key: a key has its own replay rules.
        repeats = current_app.extensions['repeat_scans']
        repeat_key = None if key is not None else repeats.key(g.user['id'], payload)
        if repeat_key is not None:
            answered = answer_again(repeats, repeat_key, payload)
            if answered is not None:
                return answered
        if key is not None:
            key_hash, state, analysis_id = reserve(current_app.config, g.user['id'], key, payload)
            if state == 'completed':
                stored = get_analysis(analysis_id, current_app.config, g.user['id'])
                g.analysis_id, g.model_sha256 = stored['analysis_id'], stored['model_sha256']
                response = jsonify(with_confirmation(stored, payload))
                response.headers['Idempotency-Replayed'] = 'true'
                return response
            if state != 'new':
                codes = {'conflict': 'idempotency_conflict', 'running': 'idempotency_in_progress',
                         'uncertain': 'idempotency_uncertain'}
                return jsonify(success=False, error={'code': codes[state], 'message': 'Khóa đã được dùng. Kiểm tra lịch sử trước khi gửi một tác vụ mới.'}), 409
        result = predict_image(payload, current_app.config, g.request_id)
        result['request_id'] = g.request_id
        diagnosis = result.pop('diagnosis_record', None)
        if result.get('rejected'):  # not rice / unusable image: a normal answer, never stored
            if key_hash is not None:
                release(current_app.config, g.user['id'], key_hash)
            g.model_sha256 = result['model_sha256']
            # The completion log is the only trace of a rejection; it is how they are counted.
            g.diagnosis_status = result['status']
            if result['status'] == 'rejected_poor_quality':
                g.quality_issues = known_quality_issues(result.get('quality'))
            if repeat_key is not None:
                gate = result.get('gatekeeper')
                repeats.put(repeat_key, result['model_sha256'],
                            gate.get('sha256') if isinstance(gate, dict) else None, rejection=result)
            return jsonify(with_confirmation(result, payload))
        if key_hash is None:
            stored = save_analysis(payload, result, current_app.config, g.user['id'], diagnosis=diagnosis)
        else:
            stored = save_analysis(payload, result, current_app.config, g.user['id'], key_hash=key_hash,
                                   diagnosis=diagnosis)
        g.analysis_id, g.model_sha256 = stored['analysis_id'], stored['model_sha256']
        if diagnosis is not None:  # a validated /v2 status; replays do not log it again
            g.diagnosis_status = diagnosis['diagnosis_status']
        if result.get('ai_status'):
            stored = {**stored, 'diagnosis': {'status': result['ai_status'], 'is_rice': result.get('is_rice'), 'message': result.get('ai_message')}}
        if repeat_key is not None:
            repeats.put(repeat_key, stored['model_sha256'], (diagnosis or {}).get('gatekeeper_sha256'),
                        analysis_id=stored['analysis_id'], first=stored)
        return jsonify(with_confirmation(stored, payload))
    except AIServiceError as error:
        if key_hash is not None:
            # Give the key back only when inference certainly did not run; anything unclear stays locked.
            settle = release if error.not_run else mark_uncertain
            settle(current_app.config, g.user['id'], key_hash)
        g.ai_error_code = error.code
        current_app.logger.warning('AI request failed request_id=%s code=%s', g.request_id, error.code)
        response = jsonify(success=False, error={'code': error.code, 'message': error.message})
        response.status_code = error.status
        if error.retry_after is not None:
            response.headers['Retry-After'] = str(error.retry_after)
        return response
    except (sqlite3.Error, OSError):
        if key_hash is not None:
            try:
                mark_uncertain(current_app.config, g.user['id'], key_hash)
            except sqlite3.Error:
                pass  # A durable running reservation also prevents automatic retries.
        current_app.logger.exception('Cannot persist analysis request_id=%s', g.request_id)
        return jsonify(success=False, error={'code': 'storage_error', 'message': 'Không thể lưu kết quả phân tích. Vui lòng thử lại.'}), 500


def with_confirmation(body, payload):
    """Ảnh quản trị viên đã xác nhận thì trả theo nhãn đó; không lưu vào bản ghi hay bộ nhớ quét lại."""
    confirmed = confirmed_photos.find(current_app.config, payload)
    return body if confirmed is None else confirmed_photos.answer(body, confirmed)


def answer_again(repeats, repeat_key, payload):
    """The earlier answer for this photo, or None when the AI has to run."""
    entry = repeats.get(repeat_key)
    if entry is None or not same_model(current_app.config, entry):
        return None
    if 'rejection' in entry:
        body = dict(entry['rejection'], request_id=g.request_id)
        g.diagnosis_status = body['status']
    else:
        # The stored record must still be there; the answer is the one the first scan returned.
        if get_analysis(entry['analysis_id'], current_app.config, g.user['id']) is None:
            return None
        body = entry['first']
        g.analysis_id = entry['analysis_id']
    g.model_sha256 = entry['model_sha256']
    response = jsonify(with_confirmation(body, payload))
    response.headers['X-Cached-Result'] = 'true'
    return response


@api.get('/api/disease/analyses/<uuid:analysis_id>')
@require_auth
def analysis_detail(analysis_id):
    try:
        result = get_analysis(str(analysis_id), current_app.config, g.user['id'])
    except sqlite3.Error:
        current_app.logger.exception('Cannot read analysis request_id=%s', g.request_id)
        return jsonify(success=False, error={'code': 'storage_error', 'message': 'Không thể đọc kết quả phân tích.'}), 500
    if result is None:
        return jsonify(success=False, error={'code': 'analysis_not_found', 'message': 'Không tìm thấy kết quả phân tích.'}), 404
    return jsonify(with_confirmation(result, stored_photo(str(analysis_id))))


def stored_photo(analysis_id):
    """Đường dẫn ảnh đã lưu của lượt phân tích, để tra nhãn xác nhận khi mở lại lịch sử."""
    record = get_image_record(analysis_id, g.user['id'], current_app.config)
    if record is None:
        return None
    root = Path(current_app.config['UPLOAD_DIR']).resolve()
    path = (root / record['image_path']).resolve()
    return path if path.is_relative_to(root) and path.is_file() else None


FEEDBACK_ANSWERS = ('rice_blast', 'brown_spot', 'sheath_blight', 'healthy', 'other', 'unsure')


@api.put('/api/disease/analyses/<uuid:analysis_id>/feedback')
@require_auth
def analysis_feedback(analysis_id):
    """The owner says a result is wrong. A hint for whoever reviews photos: the saved result stays."""
    data = request.get_json(silent=True)
    answer = data.get('answer') if isinstance(data, dict) else None
    if answer not in FEEDBACK_ANSWERS:
        return jsonify(success=False, error={'code': 'invalid_answer', 'message': 'answer: ' + ', '.join(FEEDBACK_ANSWERS) + '.'}), 400
    try:
        if get_analysis(str(analysis_id), current_app.config, g.user['id']) is None:
            return jsonify(success=False, error={'code': 'analysis_not_found', 'message': 'Không tìm thấy kết quả phân tích.'}), 404
        with repository(current_app.config) as db:
            db.set_feedback(str(analysis_id), answer, datetime.now(timezone.utc).isoformat())
    except sqlite3.Error:
        current_app.logger.exception('Cannot save feedback request_id=%s', g.request_id)
        return jsonify(success=False, error={'code': 'storage_error', 'message': 'Không thể lưu phản hồi.'}), 500
    return jsonify(success=True, answer=answer)


@api.get('/api/disease/analyses')
@require_auth
def analysis_history():
    values = []
    for name, default, maximum in [('page', '1', 1_000_000), ('page_size', '20', 100)]:
        raw = request.args.get(name, default)
        if len(request.args.getlist(name)) > 1 or not raw.isascii() or not raw.isdigit() or len(raw) > 7:
            return jsonify(success=False, error={'code': 'invalid_pagination', 'message': 'page và page_size phải là số nguyên dương.'}), 400
        value = int(raw)
        if not 1 <= value <= maximum:
            return jsonify(success=False, error={'code': 'invalid_pagination', 'message': 'page tối đa 1000000; page_size từ 1 đến 100.'}), 400
        values.append(value)
    try:
        filters = history_filters(request.args)
    except ValueError:
        return jsonify(success=False, error={'code': 'invalid_filter', 'message': (
            'disease là rice_blast, brown_spot hoặc sheath_blight; result là detected hoặc none; '
            'from và to là thời điểm ISO 8601 có múi giờ, from trước to.')}), 400
    return jsonify(list_analyses(current_app.config, g.user['id'], *values, filters=filters))


HISTORY_DISEASES = ('rice_blast', 'brown_spot', 'sheath_blight')


def history_filters(args):
    """Optional history filters; `from` is inclusive and `to` exclusive, both instants with an offset."""
    filters = {}
    for name in ('disease', 'result', 'from', 'to'):
        values = args.getlist(name)
        if not values:
            continue
        if len(values) > 1:
            raise ValueError(name)
        filters[name] = values[0]
    if filters.get('disease', HISTORY_DISEASES[0]) not in HISTORY_DISEASES:
        raise ValueError('disease')
    if filters.get('result', 'none') not in ('detected', 'none'):
        raise ValueError('result')
    for name in ('from', 'to'):
        if name in filters:
            parsed = datetime.fromisoformat(filters[name].replace('Z', '+00:00'))
            if parsed.tzinfo is None or not 2000 <= parsed.year <= 9998:
                raise ValueError(name)
            # Stored created_at values are UTC isoformat strings, so they compare as text.
            filters[name] = parsed.astimezone(timezone.utc).isoformat()
    if 'from' in filters and 'to' in filters and filters['from'] >= filters['to']:
        raise ValueError('range')
    return filters


@api.get('/api/disease/analyses/<uuid:analysis_id>/image')
@require_auth
def analysis_image(analysis_id):
    record = get_image_record(str(analysis_id), g.user['id'], current_app.config)
    if record is None:
        return jsonify(success=False, error={'code': 'analysis_not_found', 'message': 'Không tìm thấy kết quả phân tích.'}), 404
    root = Path(current_app.config['UPLOAD_DIR']).resolve()
    path = (root / record['image_path']).resolve()
    if not path.is_relative_to(root):
        current_app.logger.error('Invalid stored image location for analysis %s', analysis_id)
        return jsonify(success=False, error={'code': 'storage_error', 'message': 'Không thể đọc ảnh.'}), 500
    try:
        with path.open('rb') as stream:
            header = stream.read(12)
        if header.startswith(b'\xff\xd8\xff'):
            mime, extension = 'image/jpeg', 'jpg'
        elif header.startswith(b'\x89PNG\r\n\x1a\n'):
            mime, extension = 'image/png', 'png'
        elif header.startswith(b'RIFF') and header[8:12] == b'WEBP':
            mime, extension = 'image/webp', 'webp'
        else:
            return jsonify(success=False, error={'code': 'storage_error', 'message': 'Dữ liệu ảnh lưu trữ không hợp lệ.'}), 500
        response = send_file(path, mimetype=mime, download_name=f'{analysis_id}.{extension}',
                             conditional=False, etag=False, max_age=0)
    except FileNotFoundError:
        return jsonify(success=False, error={'code': 'image_not_found', 'message': 'Không tìm thấy file ảnh.'}), 404
    except OSError:
        current_app.logger.exception('Cannot read stored image request_id=%s', g.request_id)
        return jsonify(success=False, error={'code': 'storage_error', 'message': 'Không thể đọc ảnh.'}), 500
    response.headers['X-Content-Type-Options'] = 'nosniff'
    return response


@api.after_request
def private_responses(response):
    if request.path.startswith('/api/disease/'):
        response.headers['Cache-Control'] = 'private, no-store'
        response.vary.add('Authorization')
    return response
