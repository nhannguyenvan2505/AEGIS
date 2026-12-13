"""Early warning from ESP32 history: infection episodes, incubation window and decaying pressure.

For each disease the hourly temperature and humidity (the observed hours plus the 72 projected hours)
are scanned for runs of "favourable" hours, i.e. temperature inside the disease's band and humidity at or
above its limit. A run that lasts at least `min_hours` is an infection episode. Symptoms are expected
`incubation_days` after the episode ends, so every episode gives a window of dates, not one date.
Episodes add up with a half-life, are discounted when they come from the projection, and are dropped after
a dry spell. The sum becomes a score and one of four levels.

The limits depend on the season (Dong Xuan / He Thu) and are a starting proposal that nobody has validated:
there are no disease labels yet and the device measures air, not leaf wetness. Every result says so.
`PARAMS` is the single place to change them.
"""
from datetime import date, datetime, timedelta, timezone
import math

from .esp32_hourly_forecast import _parse_utc

LOCAL_TZ = timezone(timedelta(hours=7))
SEASON_LABELS = {'dong_xuan': 'Đông Xuân', 'he_thu': 'Hè Thu'}
DISEASE_LABELS = {'rice_blast': 'Đạo ôn', 'sheath_blight': 'Khô vằn', 'brown_spot': 'Đốm nâu'}
# Months 12-4 Dong Xuan, 5-9 He Thu; October and November are not a main season and use Dong Xuan.
HE_THU_MONTHS = frozenset(range(5, 10))

# (t_lo, t_hi, rh_min, min_hours, incubation_days_min, incubation_days_max)
PARAMS = {
    'rice_blast': {'dong_xuan': (18.0, 28.0, 90.0, 10, 4, 7), 'he_thu': (22.0, 30.0, 88.0, 8, 4, 7)},
    'sheath_blight': {'dong_xuan': (24.0, 30.0, 92.0, 12, 3, 6), 'he_thu': (26.0, 32.0, 90.0, 8, 3, 6)},
    'brown_spot': {'dong_xuan': (25.0, 30.0, 85.0, 10, 4, 7), 'he_thu': (25.0, 32.0, 82.0, 8, 4, 7)},
}
MIN_OBSERVED_HOURS = 24         # complete observed hours needed before anything is said
HALF_LIFE_DAYS = 3.0            # an episode counts half as much three days after it ended
PROJECTED_DISCOUNT = 0.4        # an episode made only of projected hours counts 1 - 0.4 of its strength
DRY_RH = 70.0                   # a local day with mean humidity under this is dry
DRY_DAYS_TO_RESET = 3           # this many dry days in a row end the pressure of earlier episodes
MIN_DAY_HOURS = 12              # complete hours needed for a day to be judged dry
MAX_AGE_DAYS = 7.0
MIN_WEIGHT_FOR_WINDOW = 0.1     # an episode shapes the symptom window only while it still weighs this much
LEVELS = ((0.25, 'low'), (0.50, 'medium'), (0.75, 'high'))
SOURCE = 'esp32_infection_risk'
METHOD = 'infection_episodes_with_incubation'
LIMITATIONS = (
    'Ngưỡng theo vụ là đề xuất khởi điểm, chưa kiểm chứng bằng số liệu bệnh ngoài đồng.',
    'Thiết bị đo nhiệt độ và độ ẩm không khí, không đo độ ẩm lá; độ ẩm cao liên tục chỉ là đại diện cho lá ướt.',
    'Một phần đợt xâm nhiễm lấy từ ước lượng 72 giờ tới, vốn không biết trước mưa hay front thời tiết.',
    'Khoảng ngày triệu chứng là ước lượng theo thời gian ủ bệnh chung, không phải chẩn đoán.',
)


def season_for(moment):
    """Season of a moment (UTC or aware), by the local (UTC+7) month."""
    return 'he_thu' if moment.astimezone(LOCAL_TZ).month in HE_THU_MONTHS else 'dong_xuan'


def level_for(score):
    for limit, name in LEVELS:
        if score < limit:
            return name
    return 'critical'


def _favourable(params, temp, rh):
    return params[0] <= temp <= params[1] and rh >= params[2]


def _optimal(params, temp, rh):
    middle = (params[1] - params[0]) / 4
    return params[0] + middle <= temp <= params[1] - middle and rh >= min(100.0, params[2] + 5.0)


def _slots(hourly, projection):
    """(start, temp, rh, projected) for every usable hour in time order; missing hours are left out."""
    slots = [(_parse_utc(item['start_at']), item['avg_temperature_c'], item['avg_humidity_pct'], False)
             for item in hourly['hourly_series'] if item['status'] == 'complete']
    if projection and projection.get('status') == 'forecast_ready':
        slots += [(_parse_utc(item['start_at']), item['temperature_c'], item['humidity_pct'], True)
                  for item in projection['projected_series']]
    return sorted(slots, key=lambda item: item[0])


def find_episodes(slots, disease, *, season=None):
    """Runs of consecutive favourable hours long enough to count, with the season of their first hour."""
    episodes, run = [], []

    def close():
        if not run:
            return
        start = run[0][0]
        chosen = season or season_for(start)
        params = PARAMS[disease][chosen]
        if len(run) >= params[3]:
            hours = len(run)
            episodes.append({
                'start': start, 'end': run[-1][0] + timedelta(hours=1), 'hours': hours,
                'projected_hours': sum(1 for item in run if item[3]),
                'optimal_hours': sum(1 for item in run if _optimal(params, item[1], item[2])),
                'season': chosen, 'params': params})
        run.clear()

    previous = None
    for slot in slots:
        usable = _favourable(PARAMS[disease][season or season_for(slot[0])], slot[1], slot[2])
        if usable and (previous is None or slot[0] - previous == timedelta(hours=1)):
            run.append(slot)
        else:
            close()
            if usable:
                run.append(slot)
        previous = slot[0] if usable else None
    close()
    return episodes


def _dry_cutoff(slots):
    """End of the most recent run of dry local days (observed hours only), or None."""
    by_day = {}
    for start, temp, rh, projected in slots:
        if not projected:
            by_day.setdefault(start.astimezone(LOCAL_TZ).date(), []).append(rh)
    dry = sorted(day for day, values in by_day.items()
                 if len(values) >= MIN_DAY_HOURS and sum(values) / len(values) < DRY_RH)
    cutoff, streak = None, 0
    for index, day in enumerate(dry):
        streak = streak + 1 if index and day - dry[index - 1] == timedelta(days=1) else 1
        if streak >= DRY_DAYS_TO_RESET:
            cutoff = datetime.combine(day + timedelta(days=1), datetime.min.time(), tzinfo=LOCAL_TZ)
    return cutoff


def _strength(episode):
    minimum = episode['params'][3]
    share = episode['optimal_hours'] / episode['hours']
    return min(1.0, episode['hours'] / (2 * minimum)) * (0.7 + 0.3 * share)


def _weight(episode, origin):
    age = max(0.0, (origin - episode['end']).total_seconds() / 86400)
    projected_share = episode['projected_hours'] / episode['hours']
    return _strength(episode) * (1 - PROJECTED_DISCOUNT * projected_share) * 0.5 ** (age / HALF_LIFE_DAYS), age


def _local_date(moment):
    return moment.astimezone(LOCAL_TZ).date()


def _window(episode):
    end = _local_date(episode['end'] - timedelta(seconds=1))
    return end + timedelta(days=episode['params'][4]), end + timedelta(days=episode['params'][5])


def _text_date(day):
    return f'{day.day:02d}/{day.month:02d}'


def _reason(episode, first, last):
    t_lo, t_hi, rh_min = episode['params'][:3]
    where = ' (một phần là ước lượng)' if episode['projected_hours'] else ''
    return (f"Độ ẩm ≥ {rh_min:g}% ở {t_lo:g}–{t_hi:g} °C kéo dài {episode['hours']} giờ{where}; "
            f'triệu chứng có thể hiện từ {_text_date(first)} đến {_text_date(last)}.')


def assess_infection_risk(hourly, projection=None, *, season=None):
    """Score the three diseases from the observed hours and, when given, the projected hours after them."""
    origin = _parse_utc(hourly['window_end'])
    base = {'source': SOURCE, 'method': METHOD, 'is_forecast': True, 'is_mock': False, 'field_validated': False,
            'limitations': list(LIMITATIONS), 'issued_at': origin.isoformat()}
    if hourly['complete_hours'] < MIN_OBSERVED_HOURS:
        return dict(base, status='insufficient_data', diseases={}, reason='history_too_short',
                    message=f"Cần tối thiểu {MIN_OBSERVED_HOURS} giờ có số đo (hiện có {hourly['complete_hours']} giờ).")
    slots = _slots(hourly, projection)
    cutoff = _dry_cutoff(slots)
    used_season = season or season_for(origin)
    diseases = {}
    for disease in PARAMS:
        found = [item for item in find_episodes(slots, disease, season=season)
                 if item['end'] > (cutoff or item['end'] - timedelta(seconds=1))]
        raw, kept, windows = 0.0, [], []
        for episode in found:
            weight, age = _weight(episode, origin)
            if age > MAX_AGE_DAYS:
                continue
            first, last = _window(episode)
            raw += weight
            kept.append({'start_at': episode['start'].isoformat(), 'end_at': episode['end'].isoformat(),
                         'hours': episode['hours'], 'projected_hours': episode['projected_hours'],
                         'season': episode['season'], 'weight': round(weight, 3),
                         'symptom_from': first.isoformat(), 'symptom_to': last.isoformat(),
                         'reason': _reason(episode, first, last)})
            if weight >= MIN_WEIGHT_FOR_WINDOW:
                windows.append((first, last))
        score = round(1 - math.exp(-raw), 3)
        level = level_for(score)
        window = None
        if windows:
            window = {'from': min(item[0] for item in windows).isoformat(),
                      'to': max(item[1] for item in windows).isoformat()}
        kept.sort(key=lambda item: item['weight'], reverse=True)
        diseases[disease] = {
            'label': DISEASE_LABELS[disease], 'risk_level': level, 'score': score, 'episodes': len(kept),
            'projected_only_episodes': sum(1 for item in kept if item['projected_hours'] == item['hours']),
            'symptom_window': window,
            'reasons': [item['reason'] for item in kept[:3]] or ['Chưa có đợt đủ điều kiện xâm nhiễm.'],
            'top_episodes': kept[:5]}
    return dict(base, status='forecast_ready', season=used_season, season_label=SEASON_LABELS[used_season],
                observed_hours=hourly['complete_hours'], dry_spell_reset=cutoff.isoformat() if cutoff else None,
                diseases=diseases,
                message='Ước lượng đợt xâm nhiễm và khoảng ngày triệu chứng từ nhiệt độ, độ ẩm không khí '
                        '(chưa kiểm chứng ngoài đồng).')


def window_dates(window):
    """(from, to) as dates from a stored symptom window, or None."""
    if not window:
        return None
    return date.fromisoformat(window['from']), date.fromisoformat(window['to'])


ALERT_LEVELS = ('high', 'critical')       # a forecast this high with a window is expected to be followed by symptoms
COVERING_LEVELS = ('medium', 'high', 'critical')   # a forecast this high "saw coming" an observed disease
DISEASES = tuple(PARAMS)


def compare_with_observations(forecasts, observations, *, today):
    """Line the kept forecasts up with the diseases people recorded on the plot.

    forecasts: [{'issued_at', 'diseases': {name: {'risk_level', 'symptom_window'}}}], observations:
    [{'disease', 'observed_on'}] with ISO dates. A window with no observation does not prove the field was
    healthy: nobody may have looked. Counts are what happened, not an accuracy figure.
    """
    today = date.fromisoformat(today) if isinstance(today, str) else today
    windows, covered = [], {id(item): False for item in observations}
    for forecast in forecasts:
        issued = _parse_utc(forecast['issued_at']).astimezone(LOCAL_TZ).date()
        for name, info in forecast['diseases'].items():
            span = window_dates(info.get('symptom_window'))
            if span is None:
                continue
            hits = [item for item in observations if item['disease'] == name
                    and span[0] <= date.fromisoformat(item['observed_on']) <= span[1]
                    and issued <= date.fromisoformat(item['observed_on'])]
            if info['risk_level'] in COVERING_LEVELS:
                for item in hits:
                    covered[id(item)] = True
            if info['risk_level'] in ALERT_LEVELS:
                outcome = 'observed' if hits else 'window_open' if today <= span[1] else 'no_observation'
                windows.append({'issued_at': forecast['issued_at'], 'disease': name, 'risk_level': info['risk_level'],
                                'window': info['symptom_window'], 'outcome': outcome})
    outcomes = [item['outcome'] for item in windows]
    missed = [item for item in observations if not covered[id(item)]]
    return {'warned_windows': windows,
            'summary': {'warned_windows': len(windows), 'observed': outcomes.count('observed'),
                        'window_open': outcomes.count('window_open'), 'no_observation': outcomes.count('no_observation'),
                        'observations': len(observations), 'observations_covered': len(observations) - len(missed),
                        'observations_not_forecast': len(missed)},
            'missed_observations': [{'disease': item['disease'], 'observed_on': item['observed_on']} for item in missed],
            'note': 'Cửa sổ không có quan sát không có nghĩa ruộng khỏe: có thể chưa ai kiểm tra. '
                    'Đây là số đếm sự việc, chưa phải độ chính xác.'}
