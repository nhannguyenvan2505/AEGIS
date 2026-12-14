"""Ảnh quét được chủ ảnh cho phép dùng để huấn luyện, và quyết định giữ/loại của quản trị viên."""
from datetime import datetime, timedelta, timezone

from app.admin.core import db

# Ảnh đã loại quá hạn này bị loại vĩnh viễn: không còn trên trang huấn luyện và không giữ lại được.
# Tệp ảnh và lịch sử của chủ ảnh không bị xóa (Nhân chốt 15/12).
REJECTED_DAYS = 7
STILL_HERE = "(r.decision IS NULL OR r.decision<>'rejected' OR r.reviewed_at>=%s)"


def cutoff():
    return (datetime.now(timezone.utc) - timedelta(days=REJECTED_DAYS)).isoformat()


def expires_at(reviewed_at):
    return (datetime.fromisoformat(reviewed_at) + timedelta(days=REJECTED_DAYS)).isoformat()

# Chỉ ảnh của người đang đồng ý và chụp từ lúc đồng ý. Không trả danh tính người chụp.
SOURCE = '''analysis_runs a
    JOIN users u ON u.user_id=a.user_id
    JOIN user_image_consents c ON c.user_external_id=u.external_id AND a.created_at>=c.consented_at
    JOIN crop_images i ON i.image_id=a.image_id
    LEFT JOIN training_image_reviews r ON r.analysis_external_id=a.external_id
    LEFT JOIN analysis_feedback f ON f.analysis_external_id=a.external_id
    LEFT JOIN confirmed_photos p ON p.analysis_external_id=a.external_id'''
TOP = '(SELECT MAX(d.confidence) FROM disease_detections d WHERE d.analysis_id=a.analysis_id)'
SELECT = f'''a.external_id id, a.created_at, a.diagnosis_status, a.model_version, i.image_width, i.image_height,
    (SELECT d.disease_label FROM disease_detections d WHERE d.analysis_id=a.analysis_id
     ORDER BY d.confidence DESC LIMIT 1) disease,
    {TOP} top_confidence,
    (SELECT COUNT(*) FROM disease_detections d WHERE d.analysis_id=a.analysis_id) detection_count,
    r.decision, r.note, r.reviewed_at, f.answer user_answer, p.label confirmed_label'''


def list_page(status):
    where, params = (['r.analysis_external_id IS NULL'], []) if status == 'pending' else (['r.decision=%s'], [status])
    # Ảnh người dùng báo sai lên đầu, rồi ảnh không phát hiện được gì hoặc kém chắc chắn.
    where.append(STILL_HERE); params.append(cutoff())
    return db.paged(SELECT, SOURCE, where, params,
                    f'f.answer IS NULL, COALESCE({TOP},0), a.created_at DESC, a.analysis_id DESC')


def pending_summary():
    """Số ảnh chờ duyệt theo lý do được xếp lên đầu; mỗi ảnh chỉ tính một lý do."""
    row = db.one(f'''SELECT COUNT(*) total,
        SUM(f.answer IS NOT NULL) reported,
        SUM(f.answer IS NULL AND {TOP} IS NULL) nothing_found,
        SUM(f.answer IS NULL AND {TOP} IS NOT NULL AND a.diagnosis_status='uncertain_lesion') uncertain
        FROM {SOURCE} WHERE r.analysis_external_id IS NULL''')
    return {key: int(row[key] or 0) for key in ('total', 'reported', 'nothing_found', 'uncertain')}


def image_path(identifier):
    row = db.one(f'SELECT i.image_url path FROM {SOURCE} WHERE a.external_id=%s AND {STILL_HERE}',
                 (identifier, cutoff()))
    return row['path'] if row else None


def review(identifier, decision, note, reviewer, moment):
    db.execute('''INSERT INTO training_image_reviews VALUES (%s,%s,%s,%s,%s) AS new
                  ON DUPLICATE KEY UPDATE decision=new.decision, note=new.note,
                  reviewed_by=new.reviewed_by, reviewed_at=new.reviewed_at''',
               (identifier, decision, note, reviewer, moment))


def confirm(identifier, label, thumbnail, aspect_ratio, reviewer, moment):
    db.execute('''INSERT INTO confirmed_photos VALUES (%s,%s,%s,%s,%s,%s) AS new
                  ON DUPLICATE KEY UPDATE label=new.label, thumbnail=new.thumbnail, aspect_ratio=new.aspect_ratio,
                  confirmed_by=new.confirmed_by, confirmed_at=new.confirmed_at''',
               (identifier, label, thumbnail, aspect_ratio, reviewer, moment))


def unconfirm(identifier):
    db.execute('DELETE FROM confirmed_photos WHERE analysis_external_id=%s', (identifier,))


def accepted(limit):
    return db.query(f'''SELECT {SELECT}, i.image_url path FROM {SOURCE} WHERE r.decision='accepted'
                        ORDER BY a.created_at, a.analysis_id LIMIT %s''', (limit,))


def detections(identifier):
    return db.query('''SELECT d.disease_label disease, d.confidence, d.source_bbox bbox FROM disease_detections d
                       JOIN analysis_runs a ON a.analysis_id=d.analysis_id WHERE a.external_id=%s''', (identifier,))
