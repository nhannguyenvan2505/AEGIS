"""Project the next hours of microclimate from one plot's own ESP32 history, then score it.

This is a transparent baseline, not a trained model. For temperature and humidity separately:

  profile[h]   = median of the hourly means seen at that UTC hour of day in the history window
  anomaly      = mean of (observed - profile) over the last ANCHOR_HOURS hours
  projected(k) = profile[hour k hours after the origin] + anomaly * exp(-k / ANOMALY_DECAY_HOURS)

Near hours follow how far the plot is from its usual daily cycle right now; far hours fall back to
that cycle. It cannot see weather that has not yet shown up in the readings (a front, rain), and it
uses no data after the origin. The projected series is scored with the same rules as the past-hours
assessment (`assess_hourly_disease_risk`); those rules are not changed here.

`backtest_projection` replays a stored history, issues the projection at many past origins and
compares it with what the sensor measured afterwards, so the projection can be measured without any
disease labels.
"""
from bisect import bisect_left
from datetime import datetime, timedelta, timezone
from statistics import median
import math

from .esp32_hourly_forecast import (
    MAX_WINDOW_HOURS,
    MIN_COMPLETE_HOURS,
    _floor_hour,
    _parse_utc,
    aggregate_esp32_hourly,
    assess_hourly_disease_risk,
)

HORIZON_HOURS = 72
DEFAULT_HISTORY_HOURS = 96
MIN_HISTORY_HOURS = 48       # complete hours needed before a projection is issued
ANCHOR_HOURS = 6             # recent hours used to measure the current deviation
MIN_ANCHOR_SLOTS = 3         # complete hours needed among the anchor hours
ANOMALY_DECAY_HOURS = 24.0
MAX_STALE_HOURS = 6          # the newest complete hour must be this recent
LEVELS = ('low', 'medium', 'high', 'critical')
HIGH_LEVEL_INDEX = 2         # "high" and above counts as an alert when scoring agreement
LEAD_BUCKETS = ((1, 6), (7, 24), (25, 48), (49, 72))
SOURCE = 'esp32_projection'
METHOD = 'diurnal_profile_with_decaying_anomaly'
LIMITATIONS = (
    'Ước lượng từ nhịp ngày–đêm của chính thửa ruộng, không biết trước mưa hay front thời tiết sắp tới.',
    'Công thức chấm điểm nguy cơ giữ nguyên như đánh giá 72 giờ đã qua; chưa kiểm chứng với số liệu bệnh ngoài đồng.',
    'Biên độ nhiệt và độ ẩm trong điểm số lấy từ trung bình theo giờ nên nhỏ hơn biên độ đo tức thời.',
)


def _clip(temp, rh):
    return min(60.0, max(-50.0, temp)), min(100.0, max(0.0, rh))


def _slot(start, temp, rh):
    temp, rh = round(temp, 2), round(rh, 2)
    return {'start_at': start.isoformat(), 'status': 'complete', 'sample_count': 0,
            'avg_temperature_c': temp, 'min_temperature_c': temp, 'max_temperature_c': temp,
            'avg_humidity_pct': rh}


def _missing_slot(start):
    return {'start_at': start.isoformat(), 'status': 'missing', 'sample_count': 0,
            'avg_temperature_c': None, 'min_temperature_c': None, 'max_temperature_c': None,
            'avg_humidity_pct': None}


def _hourly_result(series, start, hours):
    complete = sum(1 for slot in series if slot['status'] == 'complete')
    return {'window_start': start.isoformat(), 'window_end': (start + timedelta(hours=hours)).isoformat(),
            'window_hours': hours, 'complete_hours': complete, 'missing_hours': hours - complete,
            'coverage_ratio': round(complete / hours, 4), 'hourly_series': series}


def _insufficient(reason, message):
    return {'status': 'insufficient_data', 'reason': reason, 'message': message}


def _project_from_means(means, origin, horizon_hours):
    """Project `horizon_hours` hours after `origin`; `means` maps hour start (UTC) to (temp, rh), all before origin."""
    if len(means) < MIN_HISTORY_HOURS:
        return _insufficient('history_too_short',
                             f'Cần tối thiểu {MIN_HISTORY_HOURS} giờ có số đo (hiện có {len(means)} giờ).')
    by_hour = {hour: ([], []) for hour in range(24)}
    for start, (temp, rh) in means.items():
        by_hour[start.hour][0].append(temp)
        by_hour[start.hour][1].append(rh)
    if any(not values[0] for values in by_hour.values()):
        return _insufficient('daily_cycle_incomplete', 'Lịch sử chưa phủ đủ 24 giờ trong ngày.')
    profile = {hour: (median(values[0]), median(values[1])) for hour, values in by_hour.items()}

    newest = max(means)
    if origin - newest > timedelta(hours=MAX_STALE_HOURS + 1):
        return _insufficient('stale_data', f'Số đo mới nhất đã cũ hơn {MAX_STALE_HOURS} giờ.')
    anchor = [(means[start][0] - profile[start.hour][0], means[start][1] - profile[start.hour][1])
              for start in (origin - timedelta(hours=lag) for lag in range(1, ANCHOR_HOURS + 1)) if start in means]
    if len(anchor) < MIN_ANCHOR_SLOTS:
        return _insufficient('stale_data', 'Quá ít số đo trong vài giờ gần nhất.')
    anomaly_t = sum(item[0] for item in anchor) / len(anchor)
    anomaly_rh = sum(item[1] for item in anchor) / len(anchor)

    series, profile_series = [], []
    for lead in range(1, horizon_hours + 1):
        start = origin + timedelta(hours=lead - 1)
        base_t, base_rh = profile[start.hour]
        decay = math.exp(-lead / ANOMALY_DECAY_HOURS)
        series.append((start, *_clip(base_t + anomaly_t * decay, base_rh + anomaly_rh * decay)))
        profile_series.append((start, *_clip(base_t, base_rh)))
    return {'status': 'ready', 'series': series, 'profile_series': profile_series,
            'last_observed': means[newest], 'last_observed_at': newest,
            'anomaly_temperature_c': round(anomaly_t, 2), 'anomaly_humidity_pct': round(anomaly_rh, 2),
            'anchor_hours': len(anchor), 'history_hours_used': len(means)}


def _score(series_tuples, origin, hours):
    slots = [_slot(start, temp, rh) for start, temp, rh in series_tuples]
    return assess_hourly_disease_risk(_hourly_result(slots, origin, hours))


def assess_projected_disease_risk(hourly_result, *, horizon_hours=HORIZON_HOURS):
    """Project the hours after `hourly_result['window_end']` from its complete slots and score the projection."""
    horizon_hours = int(horizon_hours)
    if not 1 <= horizon_hours <= HORIZON_HOURS:
        raise ValueError(f'horizon_hours must be between 1 and {HORIZON_HOURS}')
    origin = _parse_utc(hourly_result['window_end'])
    means = {_parse_utc(slot['start_at']): (slot['avg_temperature_c'], slot['avg_humidity_pct'])
             for slot in hourly_result['hourly_series'] if slot['status'] == 'complete'}
    base = {'source': SOURCE, 'method': METHOD, 'is_forecast': True, 'is_mock': False, 'field_validated': False,
            'limitations': list(LIMITATIONS),
            'forecast_window': {'start': origin.isoformat(),
                                'end': (origin + timedelta(hours=horizon_hours)).isoformat(),
                                'hours': horizon_hours}}
    projection = _project_from_means(means, origin, horizon_hours) if means else _insufficient(
        'history_too_short', f'Cần tối thiểu {MIN_HISTORY_HOURS} giờ có số đo (hiện có 0 giờ).')
    history_basis = {'history_start': hourly_result['window_start'], 'history_end': hourly_result['window_end'],
                     'history_hours': hourly_result['window_hours'],
                     'complete_hours': hourly_result['complete_hours'],
                     'coverage_ratio': hourly_result['coverage_ratio']}
    if projection['status'] != 'ready':
        return dict(base, status='insufficient_data', reason=projection['reason'], message=projection['message'],
                    basis=history_basis, diseases={}, projected_series=[])
    risk = _score(projection['series'], origin, horizon_hours)
    return dict(base, status='forecast_ready',
                message=f'Ước lượng điều kiện vi khí hậu {horizon_hours} giờ tới từ nhịp ngày–đêm của chính thửa ruộng '
                        'và độ lệch hiện tại, rồi chấm nguy cơ (chưa kiểm chứng với số liệu bệnh).',
                basis=dict(history_basis, last_observation_at=projection['last_observed_at'].isoformat(),
                           anchor_hours=projection['anchor_hours'],
                           anomaly_temperature_c=projection['anomaly_temperature_c'],
                           anomaly_humidity_pct=projection['anomaly_humidity_pct']),
                diurnal_swing_c=risk['diurnal_swing_c'], humidity_swing_pct=risk['humidity_swing_pct'],
                diseases=risk['diseases'],
                projected_series=[{'start_at': start.isoformat(), 'temperature_c': round(temp, 2),
                                   'humidity_pct': round(rh, 2)} for start, temp, rh in projection['series']])


def project_esp32_readings(readings, *, end_at=None, history_hours=DEFAULT_HISTORY_HOURS,
                           horizon_hours=HORIZON_HOURS):
    """Aggregate raw readings (like the past-hours assessment) and project the hours after `end_at`."""
    history_hours = int(history_hours)
    if not MIN_HISTORY_HOURS <= history_hours <= MAX_WINDOW_HOURS:
        raise ValueError(f'history_hours must be between {MIN_HISTORY_HOURS} and {MAX_WINDOW_HOURS}')
    hourly = aggregate_esp32_hourly(readings, end_at=end_at, window_hours=history_hours)
    return assess_projected_disease_risk(hourly, horizon_hours=horizon_hours)


# --- measuring the projection against what the sensor measured afterwards -------------------------

def hourly_means_from_readings(readings):
    """Hour start (UTC) -> (mean temperature, mean humidity), with the same value filters as the aggregation."""
    sums = {}
    for row in readings:
        try:
            temp, rh, observed = float(row['temperature']), float(row['humidity']), _parse_utc(row['observed_at'])
        except (KeyError, TypeError, ValueError):
            continue
        if not (math.isfinite(temp) and math.isfinite(rh) and -50.0 <= temp <= 60.0 and 0.0 <= rh <= 100.0):
            continue
        total = sums.setdefault(_floor_hour(observed), [0.0, 0.0, 0])
        total[0] += temp
        total[1] += rh
        total[2] += 1
    return {hour: (total[0] / total[2], total[1] / total[2]) for hour, total in sums.items()}


def _bucket(lead):
    for low, high in LEAD_BUCKETS:
        if low <= lead <= high:
            return f'{low}-{high}h'
    return None


def _mean(values):
    return round(sum(values) / len(values), 3) if values else None


def _level_index(result, disease):
    return LEVELS.index(result['diseases'][disease]['risk_level'])


def backtest_projection(readings, *, history_hours=DEFAULT_HISTORY_HOURS, horizon_hours=HORIZON_HOURS,
                        step_hours=6, min_actual_hours=60):
    """Issue the projection at past origins using only earlier data and compare it with later readings.

    Weather error is reported for the projection, for the plot's daily profile alone and for "the last
    value stays". Risk agreement compares the projected risk with the risk of the hours that really
    followed, and with the existing past-hours assessment read as "the last 72 hours repeat".
    """
    history_hours, horizon_hours = int(history_hours), int(horizon_hours)
    step_hours, min_actual_hours = max(1, int(step_hours)), int(min_actual_hours)
    means = hourly_means_from_readings(readings)
    settings = {'history_hours': history_hours, 'horizon_hours': horizon_hours, 'step_hours': step_hours,
                'min_actual_hours': min_actual_hours}
    if not means:
        return {'status': 'no_data', 'settings': settings, 'origins': 0}
    hours = sorted(means)
    errors = {}
    risk = {disease: {'origins': 0, 'projection': {'exact': 0, 'within_one': 0, 'tp': 0, 'fp': 0, 'fn': 0, 'tn': 0},
                      'past_repeat': {'exact': 0, 'within_one': 0, 'tp': 0, 'fp': 0, 'fn': 0, 'tn': 0}}
            for disease in ('rice_blast', 'sheath_blight', 'brown_spot')}
    issued = skipped = 0
    origin = hours[0] + timedelta(hours=history_hours)
    while origin <= hours[-1]:
        lo, hi = bisect_left(hours, origin - timedelta(hours=history_hours)), bisect_left(hours, origin)
        history = {hour: means[hour] for hour in hours[lo:hi]}
        projection = _project_from_means(history, origin, horizon_hours) if history else None
        if projection is None or projection['status'] != 'ready':
            skipped += 1
            origin += timedelta(hours=step_hours)
            continue
        issued += 1
        last_t, last_rh = projection['last_observed']
        for lead in range(1, horizon_hours + 1):
            actual = means.get(origin + timedelta(hours=lead - 1))
            bucket = _bucket(lead)
            if actual is None or bucket is None:
                continue
            slot = errors.setdefault(bucket, {key: [] for key in (
                'model_t', 'profile_t', 'persist_t', 'model_rh', 'profile_rh', 'persist_rh')})
            model, profile = projection['series'][lead - 1], projection['profile_series'][lead - 1]
            slot['model_t'].append(abs(model[1] - actual[0]))
            slot['profile_t'].append(abs(profile[1] - actual[0]))
            slot['persist_t'].append(abs(last_t - actual[0]))
            slot['model_rh'].append(abs(model[2] - actual[1]))
            slot['profile_rh'].append(abs(profile[2] - actual[1]))
            slot['persist_rh'].append(abs(last_rh - actual[1]))

        realized_slots = [_slot(origin + timedelta(hours=k), *means[origin + timedelta(hours=k)])
                          if origin + timedelta(hours=k) in means else _missing_slot(origin + timedelta(hours=k))
                          for k in range(horizon_hours)]
        realized_hours = sum(1 for slot in realized_slots if slot['status'] == 'complete')
        past_slots = [_slot(origin - timedelta(hours=k), *history[origin - timedelta(hours=k)])
                      if origin - timedelta(hours=k) in history else _missing_slot(origin - timedelta(hours=k))
                      for k in range(horizon_hours, 0, -1)]
        if realized_hours < min(min_actual_hours, horizon_hours):
            origin += timedelta(hours=step_hours)
            continue
        realized = assess_hourly_disease_risk(_hourly_result(realized_slots, origin, horizon_hours))
        projected = _score(projection['series'], origin, horizon_hours)
        past = assess_hourly_disease_risk(_hourly_result(past_slots, origin - timedelta(hours=horizon_hours),
                                                         horizon_hours))
        if realized['status'] == 'forecast_ready' and projected['status'] == 'forecast_ready':
            for disease, tally in risk.items():
                truth = _level_index(realized, disease)
                tally['origins'] += 1
                for name, result in (('projection', projected), ('past_repeat', past)):
                    if result['status'] != 'forecast_ready':
                        continue
                    guess = _level_index(result, disease)
                    cell = tally[name]
                    cell['exact'] += guess == truth
                    cell['within_one'] += abs(guess - truth) <= 1
                    alarm, event = guess >= HIGH_LEVEL_INDEX, truth >= HIGH_LEVEL_INDEX
                    cell['tp' if alarm and event else 'fp' if alarm else 'fn' if event else 'tn'] += 1
        origin += timedelta(hours=step_hours)

    weather = {bucket: {'pairs': len(values['model_t']),
                        'temperature_mae_c': {'projection': _mean(values['model_t']),
                                              'daily_profile_only': _mean(values['profile_t']),
                                              'last_value_stays': _mean(values['persist_t'])},
                        'humidity_mae_pct': {'projection': _mean(values['model_rh']),
                                             'daily_profile_only': _mean(values['profile_rh']),
                                             'last_value_stays': _mean(values['persist_rh'])}}
               for bucket, values in sorted(errors.items(), key=lambda item: int(item[0].split('-')[0]))}
    return {'status': 'ok' if issued else 'insufficient_data', 'settings': settings,
            'data_range': {'first_hour': hours[0].isoformat(), 'last_hour': hours[-1].isoformat(),
                           'hours_with_data': len(hours)},
            'origins': issued, 'origins_skipped': skipped, 'weather_error': weather, 'risk_agreement': risk,
            'notes': ('past_repeat = đánh giá 72 giờ đã qua đọc như "điều kiện lặp lại". '
                      'tp/fp/fn/tn tính cho mức từ "high" trở lên; so với điều kiện thật sự xảy ra sau đó, '
                      'không phải với bệnh.')}
