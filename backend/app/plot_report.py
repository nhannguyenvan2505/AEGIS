"""Server data behind the field report (FAR-14): one owned plot over a range of local days.

Read only. What the server does not record is answered as null, never estimated:
leaf wetness (the ESP32 sends none) and risk forecasts (none are stored). Image
diagnoses are not linked to a plot, so they are counted for the whole account.
"""
from datetime import date, datetime, time, timedelta, timezone

from .alerts_api import _OWNED, _SELECT, _item
from .iot_mqtt import _db_cursor, _iso, _param
from .repositories import repository

LOCAL_TZ = timezone(timedelta(hours=7))
MAX_DAYS = 90
MAX_ALERTS = 50
MEASURES = ('temperature', 'humidity')


def period_bounds(first, last):
    """UTC instants from the start of `first` (inclusive) to the end of `last` (exclusive)."""
    return tuple(datetime.combine(day, time(), LOCAL_TZ).astimezone(timezone.utc)
                 for day in (first, last + timedelta(days=1)))


def _environment(config, plot_id, start, end):
    with _db_cursor(config) as (cursor, is_mysql):
        # MySQL keeps naive UTC DATETIMEs (migration 009); SQLite keeps ISO text with the offset.
        bounds = [value.replace(tzinfo=None) if is_mysql else value.isoformat(timespec='seconds')
                  for value in (start, end)]
        # Grouped by UTC hour: the local offset is whole hours, so each bucket belongs to one local day.
        cursor.execute(_param(
            '''SELECT SUBSTR(observed_at,1,13) utc_hour, source, device_uid, COUNT(*) readings,
                      MIN(temperature) temperature_min, MAX(temperature) temperature_max,
                      SUM(temperature) temperature_sum, MIN(humidity) humidity_min,
                      MAX(humidity) humidity_max, SUM(humidity) humidity_sum, MAX(observed_at) latest
               FROM esp32_telemetry_readings
               WHERE plot_id=%s AND observed_at>=%s AND observed_at<%s
               GROUP BY SUBSTR(observed_at,1,13), source, device_uid''', is_mysql), (plot_id, *bounds))
        rows = [dict(row) for row in cursor.fetchall()]
    days, sources, devices = {}, {}, set()
    for row in rows:
        utc = datetime.fromisoformat(row['utc_hour'] + ':00+00:00')
        key = utc.astimezone(LOCAL_TZ).date().isoformat()
        days.setdefault(key, []).append(row)
        sources[row['source']] = sources.get(row['source'], 0) + row['readings']
        devices.add(row['device_uid'])

    def summary(group):
        count = sum(row['readings'] for row in group)
        values = {name: dict(average=round(sum(row[name + '_sum'] for row in group) / count, 1),
                             minimum=round(min(row[name + '_min'] for row in group), 1),
                             maximum=round(max(row[name + '_max'] for row in group), 1))
                  for name in MEASURES}
        return dict(readings=count, **values)

    return dict(days=[dict(day=key, **summary(days[key])) for key in sorted(days)],
                total_readings=sum(sources.values()),
                sources=[dict(source=name, readings=sources[name]) for name in sorted(sources)],
                devices=sorted(devices),
                latest_observed_at=_iso(max((row['latest'] for row in rows), default=None)),
                leaf_wetness=None)


def _alerts(config, user_id, plot_id, start, end):
    if config.get('STORAGE_BACKEND') != 'mysql':
        return None  # the alerts table exists in MySQL only
    where = _OWNED + ' AND f.external_id=%s AND a.generated_at>=%s AND a.generated_at<%s'
    params = (user_id, plot_id, start.replace(tzinfo=None), end.replace(tzinfo=None))
    with repository(config) as repo:
        counts = repo.one("SELECT COUNT(*) total, COALESCE(SUM(a.status='open'),0) unread" + where, params)
        rows = repo.all(_SELECT + where + ' ORDER BY a.generated_at DESC,a.alert_id DESC LIMIT %s',
                        (*params, MAX_ALERTS))
    keys = ('id', 'alert_type', 'severity', 'title', 'status', 'generated_at')
    return dict(total=int(counts['total']), unread=int(counts['unread']),
                items=[{key: item[key] for key in keys} for item in map(_item, rows)])


def _diagnoses(config, user_id, start, end):
    with repository(config) as db:
        rows = db.analysis_summary(user_id, start.isoformat(timespec='seconds'), end.isoformat(timespec='seconds'))
    counts = dict(suspected=0, uncertain=0, no_sign=0)
    models = {}
    for row in rows:
        # Results saved before migration 008 have no diagnosis_status; their detector status is used.
        status = row['diagnosis_status']
        if status == 'disease_detected' or status is None and row['status'] == 'detection_found':
            counts['suspected'] += row['analyses']
        elif status == 'uncertain_lesion':
            counts['uncertain'] += row['analyses']
        else:
            counts['no_sign'] += row['analyses']
        # SQLite rows saved before the trace migration have no model SHA-256.
        model = (row['model_version'], row['model_sha256'] or '')
        models[model] = models.get(model, 0) + row['analyses']
    return dict(scope='account', total=sum(counts.values()), **counts,
                models=[dict(model_version=version, model_sha256=sha, analyses=models[version, sha])
                        for version, sha in sorted(models)])


def build_report(config, user_id, farm, plot, first, last):
    start, end = period_bounds(first, last)
    return dict(
        farm=dict(id=farm['id'], name=farm['name']),
        plot=dict(id=plot['id'], name=plot['name'], area_ha=plot['area_ha']),
        period={'from': first.isoformat(), 'to': last.isoformat(), 'utc_offset': '+07:00'},
        generated_at=datetime.now(timezone.utc).isoformat(timespec='seconds'),
        environment=_environment(config, plot['id'], start, end),
        alerts=_alerts(config, user_id, plot['id'], start, end),
        diagnoses=_diagnoses(config, user_id, start, end),
        forecast=None)
