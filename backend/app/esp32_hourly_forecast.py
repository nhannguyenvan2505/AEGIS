"""Hourly aggregation and agronomic disease risk scoring from real ESP32 SHT30 telemetry.

Aggregates raw readings from `esp32_telemetry_readings` into 1-hour UTC buckets and
evaluates multi-hour rice disease risk (rice_blast, sheath_blight, brown_spot) based on
sustained temperature/humidity windows, diurnal temperature swing, and humidity swing.
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import importlib.util
import math

try:
    from .simulated_rainfall import simulate_rainfall_mm
except ImportError:
    _sim_spec = importlib.util.spec_from_file_location(
        'simulated_rainfall', Path(__file__).resolve().with_name('simulated_rainfall.py')
    )
    _sim_mod = importlib.util.module_from_spec(_sim_spec)
    _sim_spec.loader.exec_module(_sim_mod)
    simulate_rainfall_mm = _sim_mod.simulate_rainfall_mm


MIN_COMPLETE_HOURS = 6
DEFAULT_WINDOW_HOURS = 72
MAX_WINDOW_HOURS = 168


def _parse_utc(value):
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, str):
        dt = datetime.fromisoformat(value.strip().replace('Z', '+00:00'))
    else:
        raise ValueError('Timestamp must be datetime or ISO8601 string')
    if dt.tzinfo is None or dt.utcoffset() is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _floor_hour(dt):
    return dt.replace(minute=0, second=0, microsecond=0)


def _risk_level(score):
    if score < 0.25:
        return 'low'
    if score < 0.50:
        return 'medium'
    if score < 0.75:
        return 'high'
    return 'critical'


def _longest_streak(flags):
    best = run = 0
    for flag in flags:
        run = run + 1 if flag else 0
        if run > best:
            best = run
    return best


def aggregate_esp32_hourly(readings, *, end_at=None, window_hours=DEFAULT_WINDOW_HOURS, min_samples_per_hour=1):
    """Aggregate raw ESP32 readings into 1-hour UTC slots over `[end_hour - window_hours, end_hour)`."""
    if not 1 <= int(window_hours) <= MAX_WINDOW_HOURS:
        raise ValueError(f'window_hours must be between 1 and {MAX_WINDOW_HOURS}')
    window_hours = int(window_hours)
    min_samples = max(1, int(min_samples_per_hour))
    end_dt = _floor_hour(_parse_utc(end_at)) if end_at is not None else _floor_hour(datetime.now(timezone.utc))
    start_dt = end_dt - timedelta(hours=window_hours)

    buckets = {start_dt + timedelta(hours=i): [] for i in range(window_hours)}
    for row in readings:
        try:
            temp = float(row['temperature'])
            rh = float(row['humidity'])
            observed = _parse_utc(row['observed_at'])
        except (KeyError, TypeError, ValueError):
            continue
        if not (math.isfinite(temp) and math.isfinite(rh)):
            continue
        if not (-50.0 <= temp <= 60.0 and 0.0 <= rh <= 100.0):
            continue
        slot = _floor_hour(observed)
        rain = None
        if 'rainfall' in row and row['rainfall'] is not None:
            try:
                rv = float(row['rainfall'])
                if math.isfinite(rv) and 0.0 <= rv <= 500.0:
                    rain = rv
            except (TypeError, ValueError):
                rain = None
        if slot in buckets:
            buckets[slot].append((temp, rh, rain, bool(row.get('rainfall_simulated'))))

    series = []
    complete_hours = 0
    for slot in sorted(buckets):
        samples = buckets[slot]
        count = len(samples)
        if count >= min_samples:
            temps = [item[0] for item in samples]
            rhs = [item[1] for item in samples]
            rains = [item[2] for item in samples if item[2] is not None]
            complete_hours += 1
            entry = {
                'start_at': slot.isoformat(),
                'status': 'complete',
                'sample_count': count,
                'avg_temperature_c': round(sum(temps) / count, 2),
                'min_temperature_c': round(min(temps), 2),
                'max_temperature_c': round(max(temps), 2),
                'avg_humidity_pct': round(sum(rhs) / count, 2),
            }
            if rains:
                entry['avg_rainfall_mm'] = round(sum(rains) / len(rains), 2)
                entry['rainfall_simulated'] = all(item[3] for item in samples if item[2] is not None)
            series.append(entry)
        else:
            series.append({
                'start_at': slot.isoformat(),
                'status': 'missing',
                'sample_count': count,
                'avg_temperature_c': None,
                'min_temperature_c': None,
                'max_temperature_c': None,
                'avg_humidity_pct': None,
            })

    return {
        'window_start': start_dt.isoformat(),
        'window_end': end_dt.isoformat(),
        'window_hours': window_hours,
        'complete_hours': complete_hours,
        'missing_hours': window_hours - complete_hours,
        'coverage_ratio': round(complete_hours / window_hours, 4),
        'hourly_series': series,
    }


def attach_simulated_rainfall(hourly_result, *, plot_id=None, sensor_rainfall=None):
    """Attach observed (`sensor_rainfall` map of hour_iso -> mm) or simulated rainfall to complete slots."""
    sensor_map = sensor_rainfall or {}
    enriched = []
    for slot in hourly_result['hourly_series']:
        item = dict(slot)
        if item['status'] == 'complete' and 'avg_rainfall_mm' not in item:
            key = _floor_hour(_parse_utc(item['start_at'])).isoformat()
            if key in sensor_map:
                item['avg_rainfall_mm'] = round(float(sensor_map[key]), 2)
                item['rainfall_simulated'] = False
            else:
                item['avg_rainfall_mm'] = simulate_rainfall_mm(plot_id, item['start_at'], item['avg_humidity_pct'])
                item['rainfall_simulated'] = True
        enriched.append(item)
    return dict(hourly_result, hourly_series=enriched)


def _rain_tag(slots):
    return 'mưa mô phỏng' if any(s.get('rainfall_simulated', True) for s in slots if 'avg_rainfall_mm' in s) else 'mưa đo được'


def _score_blast(complete_slots, diurnal_swing):
    flags = [20.0 <= s['avg_temperature_c'] <= 28.0 and s['avg_humidity_pct'] >= 85.0 for s in complete_slots]
    optimal = [24.0 <= s['avg_temperature_c'] <= 28.0 and s['avg_humidity_pct'] >= 90.0 for s in complete_slots]
    rain_wet = [20.0 <= s['avg_temperature_c'] <= 28.0 and s['avg_humidity_pct'] >= 85.0
                and (s.get('avg_rainfall_mm') or 0.0) >= 2.0 for s in complete_slots]
    matching = sum(flags)
    streak = _longest_streak(flags)
    rain_hours = sum(rain_wet)
    total = len(complete_slots)
    base = 0.55 * min(1.0, streak / 8.0) + 0.30 * (matching / total) + 0.15 * (sum(optimal) / total)
    if diurnal_swing is not None and diurnal_swing >= 8.0 and matching > 0:
        base += 0.10
    if rain_hours >= 2:
        base += min(0.12, 0.03 * rain_hours)
    score = round(min(1.0, base), 4)
    reasons = [f'Đạt ngưỡng Đạo ôn (20–28°C, RH >= 85%) {matching}/{total} giờ (liên tục tối đa {streak} giờ).']
    if diurnal_swing is not None and diurnal_swing >= 8.0:
        reasons.append(f'Biên độ nhiệt ngày–đêm {diurnal_swing:.1f}°C (>= 8°C) làm tăng nguy cơ phát sinh.')
    if rain_hours >= 2:
        reasons.append(f'Kết hợp {_rain_tag(complete_slots)} (>= 2 mm/h) và ẩm cao trong {rain_hours} giờ làm lá ướt kéo dài.')
    return {'risk_score': score, 'risk_level': _risk_level(score), 'matching_hours': matching,
            'max_consecutive_hours': streak, 'rain_humid_hours': rain_hours, 'reasons': reasons}


def _score_sheath_blight(complete_slots):
    flags = [24.0 <= s['avg_temperature_c'] <= 32.0 and s['avg_humidity_pct'] >= 88.0 for s in complete_slots]
    optimal = [28.0 <= s['avg_temperature_c'] <= 32.0 and s['avg_humidity_pct'] >= 95.0 for s in complete_slots]
    rain_wet = [24.0 <= s['avg_temperature_c'] <= 32.0 and s['avg_humidity_pct'] >= 88.0
                and (s.get('avg_rainfall_mm') or 0.0) >= 3.5 for s in complete_slots]
    matching = sum(flags)
    streak = _longest_streak(flags)
    rain_hours = sum(rain_wet)
    total = len(complete_slots)
    base = 0.50 * min(1.0, streak / 8.0) + 0.30 * (matching / total) + 0.20 * (sum(optimal) / total)
    if rain_hours >= 2:
        base += min(0.12, 0.04 * rain_hours)
    score = round(min(1.0, base), 4)
    reasons = [f'Đạt ngưỡng Khô vằn (24–32°C, RH >= 88%) {matching}/{total} giờ (liên tục tối đa {streak} giờ).']
    if rain_hours >= 2:
        reasons.append(f'Kết hợp {_rain_tag(complete_slots)} lớn (>= 3.5 mm/h) và ẩm cao {rain_hours} giờ tạo tiểu khí hậu nóng ẩm dưới tán.')
    return {'risk_score': score, 'risk_level': _risk_level(score), 'matching_hours': matching,
            'max_consecutive_hours': streak, 'rain_humid_hours': rain_hours, 'reasons': reasons}


def _score_brown_spot(complete_slots, humidity_swing):
    flags = [25.0 <= s['avg_temperature_c'] <= 30.0 and s['avg_humidity_pct'] >= 78.0 for s in complete_slots]
    rain_wet = [25.0 <= s['avg_temperature_c'] <= 30.0 and s['avg_humidity_pct'] >= 78.0
                and (s.get('avg_rainfall_mm') or 0.0) >= 2.0 for s in complete_slots]
    matching = sum(flags)
    streak = _longest_streak(flags)
    rain_hours = sum(rain_wet)
    total = len(complete_slots)
    base = 0.50 * min(1.0, streak / 10.0) + 0.35 * (matching / total)
    if humidity_swing is not None and humidity_swing >= 15.0 and matching > 0:
        base += 0.15
    if rain_hours >= 2:
        base += min(0.10, 0.03 * rain_hours)
    score = round(min(1.0, base), 4)
    reasons = [f'Đạt ngưỡng Đốm nâu (25–30°C, RH >= 78%) {matching}/{total} giờ (liên tục tối đa {streak} giờ).']
    if humidity_swing is not None and humidity_swing >= 15.0:
        reasons.append(f'Độ ẩm biến động {humidity_swing:.1f}% (>= 15%) thuận lợi cho bào tử phát tán.')
    if rain_hours >= 2:
        reasons.append(f'Kết hợp {_rain_tag(complete_slots)} (>= 2 mm/h) và ẩm cao {rain_hours} giờ giúp bào tử phát tán qua giọt mưa.')
    return {'risk_score': score, 'risk_level': _risk_level(score), 'matching_hours': matching,
            'max_consecutive_hours': streak, 'rain_humid_hours': rain_hours, 'reasons': reasons}


def assess_hourly_disease_risk(hourly_result, *, min_complete_hours=MIN_COMPLETE_HOURS):
    """Score rice_blast, sheath_blight, and brown_spot from aggregated ESP32 hourly buckets."""
    series = hourly_result['hourly_series']
    complete = [slot for slot in series if slot['status'] == 'complete']
    coverage = {
        'window_start': hourly_result['window_start'],
        'window_end': hourly_result['window_end'],
        'window_hours': hourly_result['window_hours'],
        'complete_hours': hourly_result['complete_hours'],
        'missing_hours': hourly_result['missing_hours'],
        'coverage_ratio': hourly_result['coverage_ratio'],
    }
    if len(complete) < min_complete_hours:
        return {
            'status': 'insufficient_data',
            'source': 'esp32_hourly',
            'is_mock': False,
            'field_validated': False,
            'coverage': coverage,
            'diurnal_swing_c': None,
            'humidity_swing_pct': None,
            'diseases': {},
            'message': f'Cần tối thiểu {min_complete_hours} giờ có số đo ESP32 (hiện có {len(complete)} giờ).',
            'hourly_series': series,
        }

    recent_24 = complete[-24:]
    diurnal_swing = round(max(s['max_temperature_c'] for s in recent_24) - min(s['min_temperature_c'] for s in recent_24), 2)
    humidity_swing = round(max(s['avg_humidity_pct'] for s in recent_24) - min(s['avg_humidity_pct'] for s in recent_24), 2)
    diseases = {
        'rice_blast': _score_blast(complete, diurnal_swing),
        'sheath_blight': _score_sheath_blight(complete),
        'brown_spot': _score_brown_spot(complete, humidity_swing),
    }
    has_rain = any('avg_rainfall_mm' in s for s in complete)
    result = {
        'status': 'forecast_ready',
        'source': 'esp32_hourly',
        'is_mock': False,
        'field_validated': False,
        'coverage': coverage,
        'diurnal_swing_c': diurnal_swing,
        'humidity_swing_pct': humidity_swing,
        'diseases': diseases,
        'message': 'Đánh giá nguy cơ theo chuỗi giờ từ số đo thật ESP32 SHT30 (chưa hiệu chỉnh nhãn đồng ruộng).',
        'hourly_series': series,
    }
    if has_rain:
        rain_24 = [s.get('avg_rainfall_mm') or 0.0 for s in recent_24]
        sim = any(s.get('rainfall_simulated', True) for s in complete if 'avg_rainfall_mm' in s)
        result['rainfall_summary'] = {
            'total_24h_mm': round(sum(rain_24), 2),
            'rainy_hours': sum(1 for s in complete if (s.get('avg_rainfall_mm') or 0.0) >= 2.0),
            'source': 'simulated_from_humidity' if sim else 'sensor',
        }
    return result

