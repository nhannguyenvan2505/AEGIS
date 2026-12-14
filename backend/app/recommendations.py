"""Treatment notes the administrator keeps, shown under a scan result.

MySQL only: SQLite fixtures have no treatment_recommendations table. Read only; the Web Admin
edits the rows (app/admin/features/knowledge). Only active rows of active diseases are returned.
"""
from flask import Blueprint, current_app, jsonify, request

from .auth import require_auth
from .repositories import repository

DISEASES = ('rice_blast', 'brown_spot', 'sheath_blight')  # diseases.disease_name, the detector classes
MAX_ITEMS = 20
_SELECT = '''SELECT r.recommendation_id id, r.title, r.recommendation_text, r.precautions, r.source_reference
             FROM treatment_recommendations r JOIN diseases d ON d.disease_id=r.disease_id
             WHERE d.disease_name=%s AND d.active AND r.active
             ORDER BY r.recommendation_id LIMIT %s'''

recommendations = Blueprint('recommendations', __name__)


@recommendations.get('/api/disease/recommendations')
@require_auth
def list_recommendations():
    disease = request.args.get('disease')
    if disease not in DISEASES:
        return jsonify(success=False, error={'code': 'invalid_disease', 'message': 'Tên bệnh không hợp lệ.'}), 422
    if current_app.config.get('STORAGE_BACKEND') != 'mysql':
        return jsonify(success=False, error={'code': 'recommendations_unavailable',
                                             'message': 'Khuyến nghị cần STORAGE_BACKEND=mysql.'}), 503
    with repository(current_app.config) as repo:
        rows = repo.all(_SELECT, (disease, MAX_ITEMS))
    return jsonify(success=True, items=[dict(row) for row in rows])
