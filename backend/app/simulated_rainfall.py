"""Deterministic simulated rainfall coupled with air humidity and agronomic rain+humidity alerts.

ESP32 nodes in AEGIS measure air temperature and relative humidity (SHT30) without a physical rain
gauge. When no real `rainfall` row exists in `iot_sensor_readings`, this module derives a reproducible
simulated hourly rainfall (0..15 mm, matching the mobile simulator range) from `(plot_id, hour_utc)`
and relative humidity, then evaluates disease alert rules grounded in the three agronomic references
documented in `docs/BAO_CAO_DU_BAO_THEO_GIO_ESP32.md`:
- Rice blast (Pyricularia oryzae): cool/mild wet conditions (18–28°C, RH >= 85%) + rain keeping leaves wet.
- Sheath blight (Rhizoctonia solani): warm humid conditions (24–34°C, RH >= 88%) + heavy rain.
- Brown spot (Bipolaris oryzae): warm humid conditions (25–32°C, RH >= 78%) + rain splash dispersing spores.

Every message and payload explicitly marks the rainfall figure as simulated (`is_simulated=True`) whenever
it does not come from a physical rain sensor.
"""
from datetime import datetime, timezone
import hashlib

RAINFALL_MIN_MM = 0.0
RAINFALL_MAX_MM = 15.0
RAIN_ELIGIBLE_RH_PCT = 78.0


def _hour_key(observed_at):
    if isinstance(observed_at, datetime):
        dt = observed_at if observed_at.tzinfo else observed_at.replace(tzinfo=timezone.utc)
        dt = dt.astimezone(timezone.utc)
    else:
        dt = datetime.fromisoformat(str(observed_at).strip().replace('Z', '+00:00'))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        dt = dt.astimezone(timezone.utc)
    return dt.strftime('%Y-%m-%dT%H')


def simulate_rainfall_mm(plot_id, observed_at, humidity_pct):
    """Return a deterministic simulated rainfall (0.0..15.0 mm) for a plot, hour, and air humidity.

    Dry or moderate air (< 78% RH) produces 0.0 mm. Above 78% RH, a hash of `(plot_id, hour_utc)`
    decides whether a rain shower occurs (~65% of humid hours) and scales intensity with humidity.
    """
    rh = float(humidity_pct)
    if rh < RAIN_ELIGIBLE_RH_PCT:
        return 0.0
    seed_str = f"{str(plot_id or 'default').lower()}|{_hour_key(observed_at)}"
    digest = hashlib.sha256(seed_str.encode('utf-8')).digest()
    gate = int.from_bytes(digest[:2], 'big') / 65535.0
    # Higher humidity makes rain showers more likely (from ~45% at 78% RH up to ~85% at 98% RH).
    rain_prob = min(0.88, 0.45 + 0.02 * (rh - RAIN_ELIGIBLE_RH_PCT))
    if gate > rain_prob:
        return 0.0
    unit = int.from_bytes(digest[2:4], 'big') / 65535.0
    humidity_factor = min(1.0, (rh - RAIN_ELIGIBLE_RH_PCT) / (98.0 - RAIN_ELIGIBLE_RH_PCT))
    raw_mm = (1.2 + 13.8 * (0.35 * unit + 0.65 * humidity_factor)) * (0.6 + 0.4 * unit)
    return round(min(RAINFALL_MAX_MM, max(RAINFALL_MIN_MM, raw_mm)), 1)


def evaluate_rainfall_humidity_alert(temperature, humidity, rainfall_mm, *, is_simulated=True):
    """Evaluate combined rainfall + air humidity against rice disease outbreak conditions.

    Returns None when conditions do not warrant a rain+humidity warning, or a dict with
    `source_key`, `severity`, `disease`, `title`, `message`, `rainfall_mm`, and `is_simulated`.
    """
    t = float(temperature)
    rh = float(humidity)
    rain = round(float(rainfall_mm), 1)
    if rain < 2.0 or rh < RAIN_ELIGIBLE_RH_PCT:
        return None

    rain_tag = 'Lượng mưa mô phỏng' if is_simulated else 'Lượng mưa đo được'
    advisory_note = ' (dữ liệu mưa giả lập kết hợp độ ẩm để tham khảo, cần kiểm tra thực địa).' if is_simulated else '.'

    # 1. Rice blast: cool-to-mild + high humidity + sustained rain wetting leaves
    if 18.0 <= t <= 28.0 and rh >= 85.0 and rain >= 2.5:
        return {
            'source_key': 'esp32_rain:rice_blast',
            'severity': 'high',
            'disease': 'rice_blast',
            'rainfall_mm': rain,
            'is_simulated': is_simulated,
            'title': 'Nguy cơ cao mưa ẩm · Bệnh đạo ôn',
            'message': (
                f'{rain_tag} {rain:g} mm kết hợp độ ẩm {rh:g}% ở {t:g}°C làm lá ướt kéo dài, '
                f'rất thuận lợi cho nấm BỆNH ĐẠO ÔN (Pyricularia oryzae) xâm nhiễm{advisory_note}'
            ),
        }

    # 2. Sheath blight: warm + very humid + heavy rain
    if 24.0 <= t <= 34.0 and rh >= 88.0 and rain >= 4.5:
        return {
            'source_key': 'esp32_rain:sheath_blight',
            'severity': 'warning',
            'disease': 'sheath_blight',
            'rainfall_mm': rain,
            'is_simulated': is_simulated,
            'title': 'Cảnh báo mưa ẩm · Bệnh khô vằn',
            'message': (
                f'{rain_tag} {rain:g} mm cùng độ ẩm cao {rh:g}% ({t:g}°C) tạo tiểu khí hậu nóng ẩm dưới tán lúa, '
                f'tăng nguy cơ BỆNH KHÔ VẰN (Rhizoctonia solani) lây lan{advisory_note}'
            ),
        }

    # 3. Brown spot: warm + humid + rain splash dispersing spores
    if 25.0 <= t <= 32.0 and rh >= 78.0 and rain >= 2.5:
        return {
            'source_key': 'esp32_rain:brown_spot',
            'severity': 'warning',
            'disease': 'brown_spot',
            'rainfall_mm': rain,
            'is_simulated': is_simulated,
            'title': 'Cảnh báo mưa ẩm · Bệnh đốm nâu',
            'message': (
                f'{rain_tag} {rain:g} mm kết hợp độ ẩm {rh:g}% ({t:g}°C) giúp bào tử nấm '
                f'BỆNH ĐỐM NÂU (Bipolaris oryzae) phát tán nhanh qua giọt mưa bắn{advisory_note}'
            ),
        }

    # 4. General heavy rain + high humidity anomaly outside specific temperature bands
    if rh >= 85.0 and rain >= 7.0:
        return {
            'source_key': 'esp32_rain:heavy_rain_humidity',
            'severity': 'info',
            'disease': None,
            'rainfall_mm': rain,
            'is_simulated': is_simulated,
            'title': 'Theo dõi · Mưa lớn và độ ẩm cao',
            'message': (
                f'{rain_tag} {rain:g} mm đi kèm độ ẩm không khí cao {rh:g}%, '
                f'cần theo dõi thoát nước và kiểm tra tán lúa{advisory_note}'
            ),
        }

    return None

