"""Turn ESP32 readings into alerts and queue the owner's push notification.

Two sources: the built-in microclimate rules, and the temperature/humidity
thresholds administrators keep in alert_thresholds. A device going silent and
coming back is listed too; the push worker sweeps for silent devices so an
outage is pushed while the owner is away. MySQL only: SQLite fixtures have no
alerts tables.
Runs on the caller's cursor so the reading, its alerts and the queued
notifications commit together.
"""
from datetime import datetime, timedelta, timezone
import hashlib
import threading

from .push import enqueue
from .simulated_rainfall import evaluate_rainfall_humidity_alert

OFFLINE_AFTER_SECONDS = 30  # same window as the mobile home screen and the Web Admin default
_LOCAL_TZ = timezone(timedelta(hours=7))
# The devices on one owner's plots. A binding wins over the admin registry, as at ingest.
_PLOT_DEVICES = '''SELECT b.device_uid, b.device_name, f.field_id, f.field_name, f.external_id plot_id, f.user_id owner
    FROM esp32_device_bindings b JOIN farm_fields f ON f.external_id=b.plot_id
    JOIN users u ON u.user_id=f.user_id WHERE u.external_id=%s
    UNION ALL
    SELECT d.device_uid, d.device_name, f.field_id, f.field_name, f.external_id plot_id, f.user_id owner
    FROM iot_devices d JOIN farm_fields f ON f.field_id=d.field_id
    JOIN users u ON u.user_id=f.user_id
    WHERE u.external_id=%s AND d.source<>'mock' AND d.status NOT IN ('inactive','maintenance')
      AND NOT EXISTS (SELECT 1 FROM esp32_device_bindings b WHERE b.device_uid=d.device_uid)'''

# Every level the mobile home screen warns about is listed (decided 02/12/2026).
# 'high' (rice blast) and 'medium' (sheath blight) are pushed; 'warning' (brown
# spot, or high humidity without a disease rule) is 'info', so it is only listed.
ALERT_SEVERITY = {'high': 'high', 'medium': 'warning', 'warning': 'info'}
_INSERT_OFFLINE = '''INSERT INTO alerts(field_id,alert_type,severity,title,message,generated_at,source_key)
    VALUES (%s,'device_offline','warning','Thiết bị IoT mất kết nối',%s,UTC_TIMESTAMP(),%s)'''
_ALERT_SINCE = '''SELECT alert_id FROM alerts WHERE field_id=%s AND source_key=%s
    AND generated_at>=%s LIMIT 1 FOR UPDATE'''
# Plots that heard from a device recently but are no longer bound to it (the device was moved away).
FORMER_WINDOW_HOURS = 24
_FORMER_PLOT_DEVICES = f'''SELECT r.device_uid, f.field_id, f.field_name, f.external_id plot_id, f.user_id owner,
        MAX(r.created_at) last_seen
    FROM esp32_telemetry_readings r JOIN farm_fields f ON f.external_id=r.plot_id
    JOIN users u ON u.user_id=f.user_id
    WHERE u.external_id=%s AND r.created_at>=UTC_TIMESTAMP()-INTERVAL {FORMER_WINDOW_HOURS} HOUR
    GROUP BY r.device_uid, f.field_id, f.field_name, f.external_id, f.user_id'''
COOLDOWN_SECONDS = 6 * 3600
# The built-in microclimate rules match on most days, so they repeat once a day at most (decided 04/12/2026).
MICROCLIMATE_COOLDOWN_SECONDS = 24 * 3600
# An outage older than this when first noticed is listed but not pushed: it is history, not news.
OFFLINE_PUSH_WITHIN_SECONDS = 24 * 3600
# Owners with at least one device that can report readings, as in _PLOT_DEVICES, or with a plot heard from
# recently, so an owner whose devices were all moved away is still swept.
_DEVICE_OWNERS = f'''SELECT DISTINCT u.external_id id FROM users u JOIN farm_fields f ON f.user_id=u.user_id
    WHERE EXISTS (SELECT 1 FROM esp32_device_bindings b WHERE b.plot_id=f.external_id)
       OR EXISTS (SELECT 1 FROM iot_devices d WHERE d.field_id=f.field_id AND d.source<>'mock'
                  AND d.status NOT IN ('inactive','maintenance'))
       OR EXISTS (SELECT 1 FROM esp32_telemetry_readings r WHERE r.plot_id=f.external_id
                  AND r.created_at>=UTC_TIMESTAMP()-INTERVAL {FORMER_WINDOW_HOURS} HOUR)'''
CLOCK_SKEW_SECONDS = 300
THRESHOLD_METRICS = {'temperature': ('Nhiệt độ', '°C'), 'humidity': ('Độ ẩm không khí', '%')}
THRESHOLD_TEXT = {'gt': '> {a}', 'gte': '>= {a}', 'lt': '< {a}', 'lte': '<= {a}', 'between': 'trong {a} đến {b}'}
SILENT_SEVERITY = 'info'  # listed as an alert, never pushed
MAX_THRESHOLDS_PER_READING = 50
_STATE_LOCK = threading.Lock()
_LAST_MICROCLIMATE_KEY = {}


def _set_microclimate_key(plot_id, key):
    with _STATE_LOCK:
        _LAST_MICROCLIMATE_KEY[plot_id] = key


def _esp32_transition_allowed(cur, field_id, plot_id, source_key):
    """Allow immediate alert when a plot's microclimate disease state changes."""
    with _STATE_LOCK:
        has_seen = plot_id in _LAST_MICROCLIMATE_KEY
        prev_key = _LAST_MICROCLIMATE_KEY.get(plot_id)
    if has_seen:
        return prev_key != source_key
    cur.execute('''SELECT source_key FROM alerts WHERE field_id=%s AND source_key LIKE 'esp32:%%'
                   ORDER BY alert_id DESC LIMIT 1 FOR UPDATE''', (field_id,))
    row = cur.fetchone()
    return row is not None and row.get('source_key') != source_key


def _is_current(observed_at, now):
    """A backlog replayed hours later must not announce an old risk as a new one."""
    age = (now - datetime.fromisoformat(observed_at)).total_seconds()
    return -CLOCK_SKEW_SECONDS <= age <= COOLDOWN_SECONDS


def threshold_matches(operator, value, first, second=None):
    if operator == 'between':
        return first <= value <= second
    return {'gt': value > first, 'gte': value >= first, 'lt': value < first, 'lte': value <= first}[operator]


def _threshold_candidates(cur, plot_id, reading):
    """Active rows for this field, its farm, or everywhere, that the reading matches."""
    cur.execute('''SELECT t.threshold_id, t.metric, t.operator, t.threshold_value, t.threshold_value_2, t.severity
                   FROM farm_fields f JOIN alert_thresholds t
                     ON t.field_id=f.field_id OR (t.field_id IS NULL AND t.farm_id=f.farm_id)
                     OR (t.field_id IS NULL AND t.farm_id IS NULL)
                   WHERE f.external_id=%s AND t.is_active AND t.metric IN ('temperature','humidity')
                   ORDER BY t.threshold_id LIMIT %s''', (plot_id, MAX_THRESHOLDS_PER_READING))
    found = []
    for row in cur.fetchall():
        label, unit = THRESHOLD_METRICS[row['metric']]
        first = float(row['threshold_value'])
        second = None if row['threshold_value_2'] is None else float(row['threshold_value_2'])
        value = reading[row['metric']]
        if threshold_matches(row['operator'], value, first, second):
            limit = THRESHOLD_TEXT[row['operator']].format(a=f'{first:g}', b=f'{second or 0:g}')
            found.append(dict(source_key=f"threshold:{row['threshold_id']}", severity=row['severity'],
                              title=f'Cảnh báo ngưỡng · {label}',
                              message=f'{label} {value:g}{unit} chạm ngưỡng đã đặt ({limit}).'))
    return found


def _source_key(kind, device_uid):
    return kind + ':' + hashlib.sha1(device_uid.upper().encode()).hexdigest()


def _local_time(value):
    return f'{value.astimezone(_LOCAL_TZ):%H:%M %d/%m/%Y}'


def _offline_message(name, field_name, seen):
    return (f"{name} tại ruộng {field_name} không gửi số đo từ {_local_time(seen)}. "
            'Kiểm tra nguồn điện và mạng của thiết bị.')


def _moved_message(name, field_name, seen):
    return (f"{name} không còn gửi số đo cho ruộng {field_name} từ {_local_time(seen)}. "
            'Thiết bị có thể đã được chuyển sang ruộng khác hoặc mất kết nối.')


def raise_reconnect_alerts(cur, *, plot_id, device_id, device_uid, reading_id, received_at):
    """List that a device is connected, per account rather than per plot.

    An alert is raised when this reading (a) is the first this account ever received from the device,
    including a first run, or (b) ends a silent period of the device on any plot, so moving a device
    between plots does not hide its return. Server receipt times are compared, because a device clock
    cannot be trusted. When the silent period was on this same plot and nobody opened the alert list
    during it, the outage is added too. No push is queued.
    """
    if not plot_id:
        return
    # The field row lock serializes concurrent readings of one plot.
    cur.execute('SELECT field_id, field_name, user_id FROM farm_fields WHERE external_id=%s FOR UPDATE', (plot_id,))
    field = cur.fetchone()
    if field is None:
        return
    cur.execute('''SELECT created_at, plot_id FROM esp32_telemetry_readings
                   WHERE device_uid=%s AND reading_id<%s ORDER BY reading_id DESC LIMIT 1''',
                (device_uid, reading_id))
    previous = cur.fetchone()
    back = datetime.fromisoformat(received_at)
    seen, silent = None, False
    if previous is not None:
        seen = previous['created_at'].replace(tzinfo=timezone.utc)  # DATETIME(6), stored as naive UTC
        silent = (back - seen).total_seconds() > OFFLINE_AFTER_SECONDS
    # Readings stamped to none of this owner's plots (sent before binding) do not count as seen by the account.
    cur.execute('''SELECT 1 x FROM esp32_telemetry_readings r JOIN farm_fields p ON p.external_id=r.plot_id
                   WHERE r.device_uid=%s AND r.reading_id<%s AND p.user_id=%s LIMIT 1''',
                (device_uid, reading_id, field['user_id']))
    first_for_account = cur.fetchone() is None
    # A device moved between plots keeps sending, so the move itself is what the new plot is told about.
    moved = previous is not None and previous['plot_id'] != plot_id
    if not (silent or first_for_account or moved):
        return
    # First contact looks back to the beginning so any earlier report of it blocks a duplicate.
    # A notice of this return can only date from after the silence limit; an older one, such as the
    # first-connection notice, is about something else.
    # After a move, anything listed since the last reading elsewhere already reports this arrival.
    since = (datetime(1970, 1, 2) if first_for_account
             else seen.replace(tzinfo=None) if moved
             else (seen + timedelta(seconds=OFFLINE_AFTER_SECONDS)).replace(tzinfo=None))
    online_key = _source_key('online', device_uid)
    # A redelivered packet must not report the same return twice.
    cur.execute(_ALERT_SINCE, (field['field_id'], online_key, since))
    if cur.fetchone():
        return
    cur.execute('''SELECT COALESCE(
                       (SELECT device_name FROM esp32_device_bindings WHERE device_uid=%s),
                       (SELECT device_name FROM iot_devices WHERE device_id=%s)) name''',
                (device_uid, device_id))
    name = cur.fetchone()['name'] or device_uid
    if silent and previous['plot_id'] == plot_id:
        offline_key = _source_key('offline', device_uid)
        cur.execute(_ALERT_SINCE, (field['field_id'], offline_key, seen.replace(tzinfo=None)))
        if not cur.fetchone():
            cur.execute(_INSERT_OFFLINE,
                        (field['field_id'], _offline_message(name, field['field_name'], seen), offline_key))
    if first_for_account:
        title = 'Thiết bị IoT đã kết nối'
        message = f"{name} đã kết nối và gửi số đo đầu tiên cho ruộng {field['field_name']} lúc {_local_time(back)}."
    elif moved:
        title = 'Thiết bị IoT đã kết nối'
        message = f"{name} đã chuyển sang và gửi số đo cho ruộng {field['field_name']} lúc {_local_time(back)}."
    else:
        title = 'Thiết bị IoT đã kết nối lại'
        message = f"{name} tại ruộng {field['field_name']} đã gửi số đo trở lại lúc {_local_time(back)}."
    cur.execute('''INSERT INTO alerts(field_id,device_id,alert_type,severity,title,message,generated_at,source_key)
                   VALUES (%s,%s,'device_online','info',%s,%s,UTC_TIMESTAMP(),%s)''',
                (field['field_id'], device_id, title, message, online_key))


def raise_reading_alerts(cur, *, plot_id, device_id, alert, reading, now=None):
    """Return the ids of the alerts created for one normalized reading."""
    if not plot_id or not _is_current(reading['observed_at'], now or datetime.now(timezone.utc)):
        return []
    candidates = []
    severity = ALERT_SEVERITY.get(alert['level'])
    current_esp32_key = 'esp32:' + (alert['disease'] or 'high_humidity') if severity is not None else None
    rain_val = reading.get('rainfall')
    rain_alert = (
        evaluate_rainfall_humidity_alert(
            reading['temperature'],
            reading['humidity'],
            rain_val,
            is_simulated=bool(reading.get('rainfall_simulated', True)),
        )
        if rain_val is not None
        else None
    )
    if severity is not None:
        msg = f"{alert['message']} {rain_alert['message']}" if rain_alert is not None else alert['message']
        candidates.append(dict(source_key=current_esp32_key, severity=severity,
                               title=alert['title'], message=msg))
    elif rain_alert is not None:
        candidates.append(dict(source_key=rain_alert['source_key'], severity=rain_alert['severity'],
                               title=rain_alert['title'], message=rain_alert['message']))
    candidates += _threshold_candidates(cur, plot_id, reading)
    if not candidates:
        _set_microclimate_key(plot_id, current_esp32_key)
        return []
    # The field row lock serializes concurrent readings of one plot.
    cur.execute('SELECT field_id, user_id FROM farm_fields WHERE external_id=%s FOR UPDATE', (plot_id,))
    field = cur.fetchone()
    if field is None:
        return []
    created = []
    for item in candidates:
        # A locking read sees alerts committed while this transaction waited for the lock.
        source_key = item['source_key']
        is_esp32 = source_key.startswith('esp32:')
        is_builtin = source_key.startswith(('esp32:', 'esp32_rain:'))
        if not (is_esp32 and _esp32_transition_allowed(cur, field['field_id'], plot_id, source_key)):
            cur.execute('''SELECT alert_id FROM alerts WHERE field_id=%s AND source_key=%s
                           AND generated_at > UTC_TIMESTAMP() - INTERVAL %s SECOND LIMIT 1 FOR UPDATE''',
                        (field['field_id'], source_key,
                         MICROCLIMATE_COOLDOWN_SECONDS if is_builtin else COOLDOWN_SECONDS))
            if cur.fetchone():
                continue
        cur.execute('''INSERT INTO alerts(field_id,device_id,alert_type,severity,title,message,generated_at,source_key)
                       VALUES (%s,%s,'environment_anomaly',%s,%s,%s,UTC_TIMESTAMP(),%s)''',
                    (field['field_id'], device_id, item['severity'], item['title'][:200], item['message'],
                     source_key))
        created.append(cur.lastrowid)
        if item['severity'] != SILENT_SEVERITY:
            enqueue(cur, field['user_id'], created[-1], item['title'], item['message'])
    _set_microclimate_key(plot_id, current_esp32_key)
    return created


def raise_rainfall_humidity_alerts(cur, *, plot_id, device_id, temperature, humidity, rainfall_mm,
                                   observed_at, is_simulated=True, now=None):
    """Evaluate and persist a combined rainfall + humidity disease alert on `cur`."""
    if not plot_id or not _is_current(observed_at, now or datetime.now(timezone.utc)):
        return []
    rain_alert = evaluate_rainfall_humidity_alert(temperature, humidity, rainfall_mm, is_simulated=is_simulated)
    if rain_alert is None:
        return []
    cur.execute('SELECT field_id, user_id FROM farm_fields WHERE external_id=%s FOR UPDATE', (plot_id,))
    field = cur.fetchone()
    if field is None:
        return []
    cur.execute('''SELECT alert_id FROM alerts WHERE field_id=%s AND source_key=%s
                   AND generated_at > UTC_TIMESTAMP() - INTERVAL %s SECOND LIMIT 1 FOR UPDATE''',
                (field['field_id'], rain_alert['source_key'], MICROCLIMATE_COOLDOWN_SECONDS))
    if cur.fetchone():
        return []
    cur.execute('''INSERT INTO alerts(field_id,device_id,alert_type,severity,title,message,generated_at,source_key)
                   VALUES (%s,%s,'environment_anomaly',%s,%s,%s,UTC_TIMESTAMP(),%s)''',
                (field['field_id'], device_id, rain_alert['severity'], rain_alert['title'][:200],
                 rain_alert['message'], rain_alert['source_key']))
    alert_id = cur.lastrowid
    if rain_alert['severity'] != SILENT_SEVERITY:
        enqueue(cur, field['user_id'], alert_id, rain_alert['title'], rain_alert['message'])
    return [alert_id]


class _RepositoryCursor:
    """push.enqueue takes a cursor; a repository statement closes its own."""
    def __init__(self, repo):
        self.repo = repo

    def execute(self, sql, params=()):
        self.repo.execute(sql, params).close()


def raise_offline_alerts(repo, user_id, now=None, push=False):
    """Create one alert per outage for each silent device on the owner's plots; return their ids.

    A device counts as connected to a plot once it has sent a reading there. The
    server receipt time is used, because a device clock cannot be trusted. The
    alert list calls this without push (the owner is already reading it); the
    push worker's sweep calls it with push for outages younger than a day.
    """
    now = now or datetime.now(timezone.utc)
    created = []
    devices = repo.all(_PLOT_DEVICES, (user_id, user_id))
    for device in devices:
        last = repo.one('''SELECT created_at FROM esp32_telemetry_readings
                           WHERE device_uid=%s AND plot_id=%s ORDER BY reading_id DESC LIMIT 1''',
                        (device['device_uid'], device['plot_id']))
        if last is None:
            continue
        seen = last['created_at'].replace(tzinfo=timezone.utc)  # DATETIME(6), stored as naive UTC
        if (now - seen).total_seconds() <= OFFLINE_AFTER_SECONDS:
            continue
        source_key = _source_key('offline', device['device_uid'])
        # The field row lock serializes two requests that notice the same outage.
        repo.one('SELECT field_id FROM farm_fields WHERE field_id=%s FOR UPDATE', (device['field_id'],))
        # An alert raised after the last reading already reports this outage.
        if repo.one(_ALERT_SINCE, (device['field_id'], source_key, seen.replace(tzinfo=None))):
            continue
        name = device['device_name'] or device['device_uid']
        message = _offline_message(name, device['field_name'], seen)
        created.append(_add_offline_alert(repo, device['field_id'], device['owner'], message, source_key,
                                          push and (now - seen).total_seconds() <= OFFLINE_PUSH_WITHIN_SECONDS))
    current = {(d['device_uid'].upper(), d['plot_id']) for d in devices}
    return created + _raise_former_plot_alerts(repo, user_id, current, now, push)


def _add_offline_alert(repo, field_id, owner, message, source_key, push):
    cursor = repo.execute(_INSERT_OFFLINE, (field_id, message, source_key))
    alert_id = cursor.lastrowid
    cursor.close()
    if push:
        enqueue(_RepositoryCursor(repo), owner, alert_id, 'Thiết bị IoT mất kết nối', message)
    return alert_id


def _raise_former_plot_alerts(repo, user_id, current, now, push):
    """A plot a device was moved away from stops hearing from it, so it gets the same outage alert.

    The device is no longer bound to that plot, so the loop over bound devices never sees it. Only plots
    that heard from the device within FORMER_WINDOW_HOURS are checked, once per outage (one alert per last reading).
    """
    created = []
    for former in repo.all(_FORMER_PLOT_DEVICES, (user_id,)):
        if (former['device_uid'].upper(), former['plot_id']) in current:
            continue
        seen = former['last_seen'].replace(tzinfo=timezone.utc)  # DATETIME(6), stored as naive UTC
        if (now - seen).total_seconds() <= OFFLINE_AFTER_SECONDS:
            continue
        source_key = _source_key('offline', former['device_uid'])
        repo.one('SELECT field_id FROM farm_fields WHERE field_id=%s FOR UPDATE', (former['field_id'],))
        if repo.one(_ALERT_SINCE, (former['field_id'], source_key, seen.replace(tzinfo=None))):
            continue
        row = repo.one('''SELECT COALESCE((SELECT device_name FROM esp32_device_bindings WHERE device_uid=%s),
                                           (SELECT device_name FROM iot_devices WHERE device_uid=%s LIMIT 1)) name''',
                       (former['device_uid'], former['device_uid']))
        name = (row and row['name']) or former['device_uid']
        # The query only returns plots heard from within the last day, so every one of these is still news.
        created.append(_add_offline_alert(repo, former['field_id'], former['owner'],
                                          _moved_message(name, former['field_name'], seen), source_key, push))
    return created


def sweep_offline_alerts(config, now=None):
    """Raise and push outage alerts for every owner; the push worker runs it each pass."""
    from .repositories.mysql import mysql_repository
    with mysql_repository(config) as repo:
        owners = [row['id'] for row in repo.all(_DEVICE_OWNERS)]
        return [alert for owner in owners for alert in raise_offline_alerts(repo, owner, now, push=True)]
