"""What a farmer sees when opening one alert: the readings behind it, why it fired, what to do.

Alerts store no measurements (no schema change, decided 06/12/2026), so an IoT alert is
matched to the plot's ESP32 reading closest to the moment it was raised; the reading and
the alert are written in the same transaction, so they lie seconds apart. A forecast alert
reads its own risk_predictions row. The advice is general field guidance only: no product
names or doses, which stay with the local plant-protection officer.
"""
from datetime import timezone

from .iot_alerts import OFFLINE_AFTER_SECONDS, THRESHOLD_METRICS, THRESHOLD_TEXT

# Readings further than this from the alert are not shown as its cause.
MATCH_WINDOW_SECONDS = 120
ADVICE_NOTE = ('Lời khuyên chỉ mang tính tham khảo chung, không thay thế hướng dẫn của cán bộ '
               'khuyến nông hoặc bảo vệ thực vật tại địa phương.')

_ALERT = '''SELECT a.alert_type, a.source_key, a.prediction_id, a.generated_at, f.external_id plot_id,
        h.external_id farm_id, d.device_uid, d.device_name
    FROM alerts a JOIN farm_fields f ON f.field_id=a.field_id JOIN farms h ON h.farm_id=f.farm_id
    LEFT JOIN iot_devices d ON d.device_id=a.device_id WHERE a.alert_id=%s'''
_READING = f'''SELECT device_uid, temperature, humidity, created_at FROM esp32_telemetry_readings
    WHERE plot_id=%s AND created_at BETWEEN %s - INTERVAL {MATCH_WINDOW_SECONDS} SECOND
                                     AND %s + INTERVAL {MATCH_WINDOW_SECONDS} SECOND{{disease}}
    ORDER BY ABS(TIMESTAMPDIFF(MICROSECOND, created_at, %s)), reading_id DESC LIMIT 1'''
_PREDICTION = '''SELECT p.probability, p.risk_level, p.window_start, p.window_end, p.predicted_at
    FROM risk_predictions p WHERE p.prediction_id=%s'''
_THRESHOLD = '''SELECT metric, operator, threshold_value, threshold_value_2 FROM alert_thresholds
    WHERE threshold_id=%s'''

# Same bounds as iot_mqtt.evaluate_microclimate; keep both in step.
MICROCLIMATE_RULES = {
    'rice_blast': ('Nhiệt độ 18–26,5°C và độ ẩm không khí từ 85% trở lên: thời tiết mát ẩm giúp '
                   'bào tử nấm đạo ôn nảy mầm và lây lan.'),
    'sheath_blight': ('Nhiệt độ 28–34°C và độ ẩm không khí từ 85% trở lên: nóng ẩm kéo dài thuận lợi '
                      'cho nấm khô vằn phát triển ở bẹ lá.'),
    'brown_spot': ('Nhiệt độ 25–32°C và độ ẩm không khí 78–88%: điều kiện thuận lợi cho nấm đốm nâu, '
                   'nhất là khi lúa thiếu dinh dưỡng.'),
    'high_humidity': ('Nhiệt độ trên 26,5°C đến dưới 28°C và độ ẩm không khí từ 85% trở lên: độ ẩm cao '
                      'nhưng chưa khớp luật của bệnh cụ thể nào, nên chỉ cần theo dõi.'),
}

_CONTACT = 'Nếu thấy vết bệnh lan rộng, liên hệ cán bộ bảo vệ thực vật để được hướng dẫn xử lý đúng cách.'
ADVICE = {
    'rice_blast': [
        'Thăm đồng trong 1–2 ngày tới, xem lá có vết hình thoi màu xám tro, viền nâu hay không.',
        'Tạm ngừng bón phân đạm (urê) khi trời còn mát ẩm kéo dài.',
        'Giữ mực nước ruộng ổn định, không để ruộng khô hạn.',
        _CONTACT,
    ],
    'sheath_blight': [
        'Kiểm tra bẹ lá sát mặt nước, tìm vết loang hình bầu dục màu xám lục, viền nâu (vằn da hổ).',
        'Không bón thừa phân đạm; giữ ruộng thông thoáng, tránh lúa quá dày.',
        'Nếu giai đoạn sinh trưởng cho phép, có thể rút bớt nước để giảm ẩm ở gốc lúa.',
        _CONTACT,
    ],
    'brown_spot': [
        'Kiểm tra lá có các đốm nâu nhỏ, tròn hoặc bầu dục, tâm màu xám hay không.',
        'Bệnh hay gặp khi lúa thiếu dinh dưỡng: bón cân đối đạm, lân, kali theo khuyến cáo.',
        'Giữ đủ nước cho ruộng, tránh để ruộng khô nứt.',
        _CONTACT,
    ],
    'high_humidity': [
        'Thăm đồng thường xuyên hơn trong những ngày độ ẩm cao.',
        'Hạn chế bón phân đạm khi độ ẩm cao kéo dài.',
        'Theo dõi các thông báo tiếp theo: nếu nhiệt độ thay đổi, hệ thống sẽ báo bệnh cụ thể.',
    ],
    'threshold': [
        'Thăm ruộng để xem cây lúa có biểu hiện bất thường hay không.',
        'Kiểm tra cảm biến có bị che nắng, đọng nước hoặc đặt sai vị trí, vì số đo có thể lệch.',
        'Nếu số đo vượt ngưỡng kéo dài, liên hệ cán bộ kỹ thuật để được tư vấn.',
    ],
    'high_risk': [
        'Thăm đồng trong 1–2 ngày tới, xem lá có vết hình thoi màu xám tro, viền nâu hay không.',
        'Tạm ngừng bón phân đạm trong thời gian nguy cơ cao.',
        'Đây là điểm của mô hình thử nghiệm, chưa phải chẩn đoán: chụp ảnh lá bằng chức năng Quét '
        'để kiểm tra thêm.',
        _CONTACT,
    ],
    'device_offline': [
        'Kiểm tra nguồn điện hoặc pin của thiết bị.',
        'Kiểm tra sóng Wi-Fi hoặc mạng di động tại vị trí đặt thiết bị.',
        'Khi thiết bị gửi số đo trở lại, ứng dụng sẽ có thông báo kết nối lại.',
    ],
    'device_online': [
        'Không cần làm gì thêm. Số đo mới đã được cập nhật trên trang dự báo của ruộng.',
    ],
}
ADVICE['disease_detected'] = ADVICE['high_risk'][-2:]


def _iso(value):
    return None if value is None else value.replace(tzinfo=timezone.utc).isoformat(timespec='seconds')


def _reading(repo, row, disease=False, disease_name=None):
    # 'safe' readings also carry no disease, so they must not stand in for a high-humidity warning.
    sql = _READING.format(disease=" AND alert_disease <=> %s AND alert_level<>'safe'" if disease else '')
    at = row['generated_at']
    params = (row['plot_id'], at, at, *((disease_name,) if disease else ()), at)
    found = repo.one(sql, params)
    if found is None:
        return [], None, None
    readings = [
        dict(key='temperature', label='Nhiệt độ', value=round(found['temperature'], 1), unit='°C'),
        dict(key='humidity', label='Độ ẩm không khí', value=round(found['humidity'], 1), unit='%'),
    ]
    return readings, _iso(found['created_at']), found['device_uid']


def _threshold_reason(repo, threshold_id):
    rule = repo.one(_THRESHOLD, (threshold_id,))
    if rule is None:
        return None
    label, unit = THRESHOLD_METRICS.get(rule['metric'], ('Điểm nguy cơ', ''))
    second = rule['threshold_value_2']
    limit = THRESHOLD_TEXT[rule['operator']].format(a=f"{float(rule['threshold_value']):g}",
                                                    b=f'{float(second or 0):g}')
    return f'Ngưỡng do quản trị viên đặt cho {label.lower()}: {limit}{unit}.'


def _prediction(repo, prediction_id):
    found = repo.one(_PREDICTION, (prediction_id,)) if prediction_id else None
    if found is None:
        return []
    level = {'low': 'Thấp', 'medium': 'Trung bình', 'high': 'Cao', 'critical': 'Rất cao'}[found['risk_level']]
    return [
        dict(key='probability', label='Điểm nguy cơ đạo ôn', value=round(float(found['probability']), 2), unit=''),
        dict(key='risk_level', label='Mức nguy cơ', value=level, unit=''),
    ]


def alert_details(repo, alert_id):
    """Readings, reason and advice for one alert the caller already owns."""
    row = repo.one(_ALERT, (alert_id,))
    if row is None:
        return None
    source = row['source_key'] or ''
    readings, measured_at, device_uid = [], None, row['device_uid']
    reason, advice_key = None, row['alert_type']
    if source.startswith('esp32:'):
        rule = source.split(':', 1)[1]
        disease = None if rule == 'high_humidity' else rule
        readings, measured_at, device_uid = _reading(repo, row, True, disease)
        if not readings:  # an older reading row may have stored a different label
            readings, measured_at, device_uid = _reading(repo, row)
        reason = MICROCLIMATE_RULES.get(rule)
        advice_key = rule if rule in ADVICE else 'high_humidity'
    elif source.startswith('threshold:'):
        readings, measured_at, device_uid = _reading(repo, row)
        reason = _threshold_reason(repo, source.split(':', 1)[1])
        advice_key = 'threshold'
    elif row['alert_type'] == 'device_offline':
        reason = (f'Thiết bị không gửi số đo nào trong hơn {OFFLINE_AFTER_SECONDS // 60} phút, '
                  'trong khi bình thường cứ 1 phút gửi một lần.')
    elif row['alert_type'] == 'device_online':
        reason = 'Thiết bị đã gửi số đo trở lại sau một thời gian không có dữ liệu, hoặc vừa gửi số đo đầu tiên.'
    elif row['alert_type'] == 'high_risk':
        readings = _prediction(repo, row['prediction_id'])
        reason = ('Điểm nguy cơ đạo ôn 72 giờ tới của mô hình chạm ngưỡng cảnh báo do quản trị viên đặt. '
                  'Mô hình còn thử nghiệm, chưa được hiệu chỉnh ngoài đồng.')
    return dict(
        plot_id=row['plot_id'],
        farm_id=row['farm_id'],
        device=row['device_name'] or device_uid,
        readings=readings,
        measured_at=measured_at,
        readings_note=('Số đo của thiết bị gần thời điểm cảnh báo nhất.' if measured_at else None),
        reason=reason,
        advice=ADVICE.get(advice_key, []),
        advice_note=ADVICE_NOTE,
    )
