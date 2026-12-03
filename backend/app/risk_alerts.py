"""Record a delivered forecast score and raise the admin `risk_probability` thresholds.

The pilot keeps its own sealed in-app policy (fixed 0.5, frontend/forecast_alert_policy.json);
this module does not touch it. Here a forecast that reached MySQL becomes one
risk_predictions row, and each active `risk_probability` threshold for its field,
its farm or everywhere that the score matches lists a `high_risk` alert. Same rules
as the IoT thresholds: one alert per threshold and field per cooldown, 'info' is
listed only, other severities queue a push. Runs on the caller's transaction.
The score is an uncalibrated model score, and every message says so.
"""
from datetime import datetime, timezone

from .iot_alerts import COOLDOWN_SECONDS, MAX_THRESHOLDS_PER_READING, SILENT_SEVERITY, THRESHOLD_TEXT, threshold_matches
from .push import enqueue

# Forecast disease name -> diseases.disease_name seeded by 007_admin_iot_schema.sql.
DISEASES = {'leaf_blast': 'rice_blast'}


def risk_level(score):
    return 'low' if score < .25 else 'medium' if score < .5 else 'high' if score < .75 else 'critical'


def _utc(value):
    return datetime.fromisoformat(value).astimezone(timezone.utc).replace(tzinfo=None)


class _Cursor:
    """push.enqueue expects a cursor; the repository closes each statement itself."""
    def __init__(self, repo):
        self.repo = repo

    def execute(self, sql, params=()):
        self.repo.execute(sql, params).close()


def raise_risk_alerts(repo, *, field_id, crop_cycle_id, model_version_id, result, inference_log_id=None):
    """Return (prediction_id, alert ids). Forecasts without a score are not recorded."""
    score = result.get('score')
    disease = DISEASES.get(result.get('disease'))
    if result.get('status') != 'forecast_ready' or score is None or disease is None:
        return None, []
    disease_row = repo.one('SELECT disease_id FROM diseases WHERE disease_name=%s', (disease,))
    if disease_row is None:
        return None, []
    cursor = repo.execute('''INSERT INTO risk_predictions(field_id,crop_cycle_id,disease_id,model_version_id,probability,
        risk_level,window_start,window_end,inference_log_id,predicted_at) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,UTC_TIMESTAMP())''',
        (field_id, crop_cycle_id, disease_row['disease_id'], model_version_id, round(float(score), 4), risk_level(score),
         _utc(result['issued_at']), _utc(result['target_window_end']), inference_log_id))
    prediction_id = cursor.lastrowid
    cursor.close()
    thresholds = repo.all('''SELECT t.threshold_id, t.operator, t.threshold_value, t.threshold_value_2, t.severity
        FROM farm_fields f JOIN alert_thresholds t
          ON t.field_id=f.field_id OR (t.field_id IS NULL AND t.farm_id=f.farm_id)
          OR (t.field_id IS NULL AND t.farm_id IS NULL)
        WHERE f.field_id=%s AND t.is_active AND t.metric='risk_probability'
        ORDER BY t.threshold_id LIMIT %s''', (field_id, MAX_THRESHOLDS_PER_READING))
    matched = []
    for row in thresholds:
        first = float(row['threshold_value'])
        second = None if row['threshold_value_2'] is None else float(row['threshold_value_2'])
        if threshold_matches(row['operator'], score, first, second):
            matched.append((row, THRESHOLD_TEXT[row['operator']].format(a=f'{first:g}', b=f'{second or 0:g}')))
    if not matched:
        return prediction_id, []
    # The field row lock serializes forecasts of one plot, as readings do.
    field = repo.one('SELECT field_id, field_name, user_id FROM farm_fields WHERE field_id=%s FOR UPDATE', (field_id,))
    created = []
    for row, limit in matched:
        key = f"risk_threshold:{row['threshold_id']}"
        if repo.one('''SELECT alert_id FROM alerts WHERE field_id=%s AND source_key=%s
                       AND generated_at > UTC_TIMESTAMP() - INTERVAL %s SECOND LIMIT 1 FOR UPDATE''',
                    (field_id, key, COOLDOWN_SECONDS)):
            continue
        title = 'Cảnh báo ngưỡng · Nguy cơ đạo ôn'
        message = (f"Điểm nguy cơ đạo ôn 72 giờ tới ở ruộng {field['field_name']} là {score:.2f}, chạm ngưỡng đã đặt "
                   f'({limit}). Đây là điểm mô hình thử nghiệm, chưa hiệu chỉnh ngoài đồng, không phải chẩn đoán bệnh.')
        cursor = repo.execute('''INSERT INTO alerts(field_id,prediction_id,alert_type,severity,title,message,generated_at,source_key)
                       VALUES (%s,%s,'high_risk',%s,%s,%s,UTC_TIMESTAMP(),%s)''',
                              (field_id, prediction_id, row['severity'], title, message, key))
        created.append(cursor.lastrowid)
        cursor.close()
        if row['severity'] != SILENT_SEVERITY:
            enqueue(_Cursor(repo), field['user_id'], created[-1], title, message)
    return prediction_id, created
