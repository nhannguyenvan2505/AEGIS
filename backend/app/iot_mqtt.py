"""Live ESP32 MQTT telemetry listener, persistence and API endpoints."""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import json
import logging
import math
import os
import sqlite3
import threading
import uuid

from flask import Blueprint, current_app, g, jsonify, request

from .auth import require_auth
from .esp32_hourly_forecast import (
    DEFAULT_WINDOW_HOURS,
    MAX_WINDOW_HOURS,
    _floor_hour,
    _parse_utc,
    aggregate_esp32_hourly,
    assess_hourly_disease_risk,
    attach_simulated_rainfall,
)
from .simulated_rainfall import (
    query_plot_sensor_devices,
    simulate_rainfall_mm,
    sync_simulated_plot_sensors,
)
from .esp32_infection_risk import DISEASES as INFECTION_DISEASES, assess_infection_risk, compare_with_observations
from .esp32_projection import (
    DEFAULT_HISTORY_HOURS,
    HORIZON_HOURS,
    last_hours,
    MIN_HISTORY_HOURS,
    assess_projected_disease_risk,
    evaluate_projection_record,
    hourly_means_from_readings,
    projection_record,
    summarize_evaluations,
)
from .farm import FarmError, LimitResponse, body, limit_response, owned
from .iot_alerts import CLOCK_SKEW_SECONDS, raise_reading_alerts, raise_reconnect_alerts
from .iot_sensor_readings import is_sensor_payload, save_sensor_reading
from .mqtt_settings import identify_device, load_mqtt_settings, secure_client
from .mqtt_status import read_status
from .repositories import repository
from .storage import connect


_SCHEMA_LOCK = threading.Lock()
_INITIALIZED_TARGETS = set()
_LOGGER = logging.getLogger(__name__)

_SQLITE_DDL = (
    '''CREATE TABLE IF NOT EXISTS esp32_telemetry_readings (
        reading_id INTEGER PRIMARY KEY AUTOINCREMENT,
        device_uid TEXT NOT NULL,
        plot_id TEXT,
        temperature REAL NOT NULL,
        humidity REAL NOT NULL,
        alert_level TEXT NOT NULL DEFAULT 'safe',
        alert_disease TEXT,
        alert_message TEXT,
        topic TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL DEFAULT 'esp32_mqtt',
        observed_at TEXT NOT NULL,
        created_at TEXT NOT NULL
    )''',
    'CREATE INDEX IF NOT EXISTS idx_esp32_device_time ON esp32_telemetry_readings(device_uid, observed_at)',
    'CREATE INDEX IF NOT EXISTS idx_esp32_plot_time ON esp32_telemetry_readings(plot_id, observed_at)',
    'CREATE INDEX IF NOT EXISTS idx_esp32_observed ON esp32_telemetry_readings(observed_at)',
    '''CREATE TABLE IF NOT EXISTS esp32_device_bindings (
        device_uid TEXT PRIMARY KEY,
        plot_id TEXT,
        device_name TEXT,
        updated_at TEXT NOT NULL
    )''',
    '''CREATE TABLE IF NOT EXISTS esp32_projection_records (
        projection_id INTEGER PRIMARY KEY AUTOINCREMENT,
        plot_id TEXT NOT NULL,
        issued_at TEXT NOT NULL,
        horizon_hours INTEGER NOT NULL,
        method TEXT NOT NULL,
        payload TEXT NOT NULL,
        evaluation TEXT,
        evaluated_at TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(plot_id, issued_at)
    )''',
    '''CREATE TABLE IF NOT EXISTS esp32_infection_forecasts (
        forecast_id INTEGER PRIMARY KEY AUTOINCREMENT,
        plot_id TEXT NOT NULL,
        issued_at TEXT NOT NULL,
        season TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(plot_id, issued_at)
    )''',
    '''CREATE TABLE IF NOT EXISTS plot_disease_observations (
        observation_id INTEGER PRIMARY KEY AUTOINCREMENT,
        plot_id TEXT NOT NULL,
        disease TEXT NOT NULL,
        observed_on TEXT NOT NULL,
        source TEXT NOT NULL,
        analysis_id TEXT,
        note TEXT,
        created_at TEXT NOT NULL,
        UNIQUE(plot_id, disease, observed_on, source)
    )''',
    '''CREATE TABLE IF NOT EXISTS esp32_device_configs (
        device_uid TEXT PRIMARY KEY,
        interval_ms INTEGER,
        desired_ssid TEXT,
        last_ack_status TEXT,
        last_ack_ssid TEXT,
        last_ack_interval_ms INTEGER,
        updated_at TEXT NOT NULL,
        acked_at TEXT
    )''',
)


# An administrator's release renames the registry entry to this prefix plus its own id.
RELEASED_PREFIX = 'released:'


class DeviceBoundError(Exception):
    """The device is assigned to a plot the caller does not own."""


class DeviceNotRegisteredError(Exception):
    """No administrator has registered the device to any plot."""


def _is_reserved_uid(device_uid):
    # 'Unknown' stands for every packet without an id, and released placeholders are
    # not hardware, so nobody may own or feed either.
    lowered = device_uid.lower()
    return lowered == 'unknown' or lowered.startswith(RELEASED_PREFIX)


def _is_plain_uid(device_uid):
    # MySQL compares bindings accent-insensitively, so non-ASCII look-alikes would alias real ids.
    return device_uid.isascii() and device_uid.isprintable()


def _utc_now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def _iso(value):
    """MySQL DATETIME columns hold naive UTC; SQLite already stores the ISO text."""
    if isinstance(value, datetime):
        return value.replace(tzinfo=timezone.utc).isoformat(timespec='seconds')
    return value


def _dedup_token(reading, plot_id):
    """Identity of a redelivered packet. Anonymous packets are never merged."""
    if _is_reserved_uid(reading['device_uid']):
        return None
    identity = [reading['device_uid'].upper(), plot_id, reading['observed_at'],
                reading['temperature'], reading['humidity']]
    return hashlib.sha256(json.dumps(identity).encode()).hexdigest()


def _is_mysql(config):
    return config.get('STORAGE_BACKEND', 'sqlite') == 'mysql'


def _target_key(config):
    if _is_mysql(config):
        mysql_cfg = config.get('MYSQL', {})
        return ('mysql', mysql_cfg.get('host'), mysql_cfg.get('port'), mysql_cfg.get('database'))
    return ('sqlite', str(config.get('DATABASE_PATH')))


def _param(sql, is_mysql):
    return sql if is_mysql else sql.replace('%s', '?')


@contextmanager
def _db_cursor(config):
    """Open an isolated DB connection/cursor for MQTT background writes and queries."""
    ensure_iot_schema(config)
    if _is_mysql(config):
        from .repositories.mysql import pooled_connection
        conn = pooled_connection(config)
        try:
            with conn.cursor() as cur:
                yield cur, True
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
        return

    conn = sqlite3.connect(str(config['DATABASE_PATH']), timeout=5)
    conn.row_factory = sqlite3.Row
    try:
        cur = conn.cursor()
        yield cur, False
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def ensure_iot_schema(config):
    """Create the ESP32 tables of a SQLite fixture once per file.

    MySQL tables come from database/mysql/007 and 009; check_schema() enforces them.
    """
    if _is_mysql(config):
        return
    key = _target_key(config)
    with _SCHEMA_LOCK:
        if key in _INITIALIZED_TARGETS:
            return
        conn = sqlite3.connect(str(config['DATABASE_PATH']), timeout=5)
        try:
            for stmt in _SQLITE_DDL:
                conn.execute(stmt)
            columns = {row[1] for row in conn.execute('PRAGMA table_info(esp32_telemetry_readings)')}
            if 'dedup_token' not in columns:
                conn.execute('ALTER TABLE esp32_telemetry_readings ADD COLUMN dedup_token TEXT')
            conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS uq_esp32_dedup '
                         'ON esp32_telemetry_readings(dedup_token)')
            conn.execute('CREATE INDEX IF NOT EXISTS idx_esp32_created ON esp32_telemetry_readings(created_at)')
            conn.commit()
        finally:
            conn.close()
        _INITIALIZED_TARGETS.add(key)


def evaluate_microclimate(temperature, humidity):
    """Evaluate SHT30 temperature/humidity against the ESP32 rice disease rules."""
    if 18.0 <= temperature <= 26.5 and humidity >= 85.0:
        return {
            'level': 'high',
            'disease': 'rice_blast',
            'title': 'Nguy cơ cao · Bệnh đạo ôn',
            'message': 'Nguy cơ bùng phát BỆNH ĐẠO ÔN (Rice Blast)! Thời tiết mát ẩm thuận lợi cho bào tử nấm nảy mầm.',
        }
    if 28.0 <= temperature <= 34.0 and humidity >= 85.0:
        return {
            'level': 'medium',
            'disease': 'sheath_blight',
            'title': 'Cảnh báo · Bệnh khô vằn',
            'message': 'Điều kiện nóng ẩm cao, nguy cơ phát sinh BỆNH KHÔ VẰN (Sheath Blight)!',
        }
    if 25.0 <= temperature <= 32.0 and 78.0 <= humidity < 88.0:
        return {
            'level': 'warning',
            'disease': 'brown_spot',
            'title': 'Cảnh báo sớm · Bệnh đốm nâu',
            'message': 'Điều kiện thuận lợi cho nấm BỆNH ĐỐM NÂU (Brown Spot) phát triển.',
        }
    if 26.5 < temperature < 28.0 and humidity >= 85.0:
        # No disease rule covers this band; do not call it safe and do not guess one (decided 25/11/2026).
        return {
            'level': 'warning',
            'disease': None,
            'title': 'Theo dõi · Độ ẩm cao',
            'message': 'Độ ẩm không khí cao, cần theo dõi đồng ruộng. Chưa có luật xác định nguy cơ bệnh cụ thể ở mức nhiệt này.',
        }
    return {
        'level': 'safe',
        'disease': None,
        'title': 'Vi khí hậu an toàn',
        'message': 'Trạng thái vi khí hậu an toàn, cây lúa sinh trưởng bình thường.',
    }


def _finite_number(value, name, minimum, maximum):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f'{name} must be numeric')
    number = float(value)
    if not math.isfinite(number) or not minimum <= number <= maximum:
        raise ValueError(f'{name} out of range [{minimum}, {maximum}]')
    return round(number, 2)


def validate_esp32_payload(payload):
    """Validate and normalize an incoming ESP32 JSON telemetry payload."""
    if not isinstance(payload, dict):
        raise ValueError('Payload must be a JSON object')
    raw_uid = payload.get('device_uid')
    if raw_uid is None or raw_uid == '':
        device_uid = 'Unknown'
    elif isinstance(raw_uid, str) and 1 <= len(raw_uid.strip()) <= 100 and _is_plain_uid(raw_uid.strip()):
        device_uid = raw_uid.strip()
    else:
        raise ValueError('device_uid must be a non-empty ASCII string (<= 100 chars)')

    temperature = _finite_number(payload.get('temperature'), 'temperature', -50.0, 60.0)
    humidity = _finite_number(payload.get('humidity'), 'humidity', 0.0, 100.0)

    plot_id = payload.get('plot_id')
    if plot_id is not None:
        if not isinstance(plot_id, str):
            raise ValueError('plot_id must be a UUID string')
        plot_id = str(uuid.UUID(plot_id))

    observed_raw = payload.get('observed_at')
    if observed_raw is None:
        observed_at = _utc_now()
    else:
        if not isinstance(observed_raw, str):
            raise ValueError('observed_at must be an ISO8601 string')
        parsed = datetime.fromisoformat(observed_raw.replace('Z', '+00:00'))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        if not 2000 <= parsed.year <= 9998:
            raise ValueError('observed_at year is out of range')
        if parsed > datetime.now(timezone.utc) + timedelta(seconds=CLOCK_SKEW_SECONDS):
            raise ValueError('observed_at is in the future')
        observed_at = parsed.astimezone(timezone.utc).isoformat(timespec='seconds')

    return {
        'device_uid': device_uid,
        'plot_id': plot_id,
        'temperature': temperature,
        'humidity': humidity,
        'observed_at': observed_at,
    }


def _registry_device(cur, device_uid):
    """The iot_devices row for a hardware id (MySQL). Letter case does not matter, as for
    bindings; an exact match wins, and only then is the column scanned."""
    if _is_reserved_uid(device_uid):
        return None
    query = '''SELECT d.device_id, d.status, f.external_id plot_id FROM iot_devices d
               LEFT JOIN farm_fields f ON f.field_id=d.field_id WHERE {} ORDER BY d.device_id LIMIT 1'''
    cur.execute(query.format('d.device_uid=%s'), (device_uid,))
    row = cur.fetchone()
    if row is None:
        cur.execute(query.format('UPPER(d.device_uid)=UPPER(%s)'), (device_uid,))
        row = cur.fetchone()
    return row


def _resolve_plot_for_device(cur, is_mysql, device_uid):
    if _is_reserved_uid(device_uid):
        return None
    cur.execute(_param('SELECT plot_id FROM esp32_device_bindings WHERE device_uid=%s', is_mysql), (device_uid,))
    bound = cur.fetchone()
    if bound and bound['plot_id']:
        return bound['plot_id']
    if is_mysql:
        device = _registry_device(cur, device_uid)
        if device and device['plot_id']:
            return device['plot_id']
    return None


def save_esp32_reading(config, payload, *, topic='', source='esp32_mqtt',
                       trust_plot_id=False):
    """Validate, evaluate and persist a single ESP32 temperature/humidity reading.

    A payload's `plot_id` is honoured only with `trust_plot_id=True`, i.e. after the
    caller authorized it. Otherwise (MQTT) the plot comes from the device assignment.
    """
    normalized = validate_esp32_payload(payload)
    alert = evaluate_microclimate(normalized['temperature'], normalized['humidity'])
    created_at = _utc_now()

    with _db_cursor(config) as (cur, is_mysql):
        device = _registry_device(cur, normalized['device_uid']) if is_mysql else None
        if device is not None and device['status'] == 'inactive':
            if source == 'esp32_mqtt':
                return {
                    'ignored': True,
                    'reason': 'device_inactive',
                    'device_uid': normalized['device_uid'],
                    'observed_at': normalized['observed_at'],
                }
            raise ValueError('Thiết bị đang ở trạng thái Ngừng hoạt động.')
        plot_id = ((normalized['plot_id'] if trust_plot_id else None)
                   or _resolve_plot_for_device(cur, is_mysql, normalized['device_uid']))
        token = _dedup_token(normalized, plot_id)
        on_duplicate = ('ON DUPLICATE KEY UPDATE reading_id=reading_id' if is_mysql
                        else 'ON CONFLICT(dedup_token) DO NOTHING')
        cur.execute(
            _param(
                f'''INSERT INTO esp32_telemetry_readings
                   (device_uid, plot_id, temperature, humidity, alert_level, alert_disease,
                    alert_message, topic, source, observed_at, created_at, dedup_token)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) {on_duplicate}''',
                is_mysql,
            ),
            (
                normalized['device_uid'],
                plot_id,
                normalized['temperature'],
                normalized['humidity'],
                alert['level'],
                alert['disease'],
                alert['message'],
                topic,
                source,
                normalized['observed_at'],
                created_at,
                token,
            ),
        )
        reading_id = cur.lastrowid
        if token is not None:
            # A redelivery answers with the row stored the first time.
            lock = ' FOR UPDATE' if is_mysql else ''
            cur.execute(_param('SELECT reading_id, created_at FROM esp32_telemetry_readings '
                               'WHERE dedup_token=%s' + lock, is_mysql), (token,))
            stored = cur.fetchone()
            reading_id, created_at = stored['reading_id'], _iso(stored['created_at'])
        if is_mysql:
            device_id = device['device_id'] if device else None
            if plot_id:
                obs_dt = _parse_utc(normalized['observed_at'])
                hour_dt = _floor_hour(obs_dt).replace(tzinfo=None)
                synced_sensors = sync_simulated_plot_sensors(
                    cur,
                    plot_ids=[plot_id],
                    humidity_pct=normalized['humidity'],
                    observed_at=obs_dt,
                )
                cur.execute('''SELECT value, source FROM iot_sensor_readings
                               WHERE plot_id=%s AND metric='rainfall' AND source<>'simulated_from_rh'
                                 AND observed_at >= %s - INTERVAL 1 HOUR
                               ORDER BY observed_at DESC LIMIT 1''', (plot_id, obs_dt.replace(tzinfo=None)))
                real_rain = cur.fetchone()
                if real_rain is not None:
                    normalized['rainfall'] = round(float(real_rain['value']), 1)
                    normalized['rainfall_simulated'] = False
                elif (plot_id, 'rainfall') in synced_sensors:
                    rain_info = synced_sensors[(plot_id, 'rainfall')]
                    normalized['rainfall'] = rain_info['value']
                    normalized['rainfall_simulated'] = rain_info['is_simulated']
                else:
                    sim_rain = simulate_rainfall_mm(plot_id, normalized['observed_at'], normalized['humidity'])
                    normalized['rainfall'] = sim_rain
                    normalized['rainfall_simulated'] = True
                    cur.execute('''INSERT INTO iot_sensor_readings
                                   (device_uid, plot_id, metric, value, topic, source, observed_at, created_at)
                                   VALUES (%s,%s,'rainfall',%s,%s,'simulated_from_rh',%s,UTC_TIMESTAMP(6))
                                   ON DUPLICATE KEY UPDATE value=VALUES(value)''',
                                (normalized['device_uid'], plot_id, sim_rain, topic[:200], hour_dt))
            if device is None or device['status'] != 'maintenance':
                # Listed before the reading's own warnings, so those stay on top.
                raise_reconnect_alerts(cur, plot_id=plot_id, device_id=device_id,
                                       device_uid=normalized['device_uid'], reading_id=reading_id,
                                       received_at=created_at)
                raise_reading_alerts(cur, plot_id=plot_id, device_id=device_id, alert=alert, reading=normalized)
            if device_id is not None:
                cur.execute(
                    """UPDATE iot_devices
                       SET status = CASE WHEN status IN ('online', 'offline') THEN 'online' ELSE status END,
                           last_seen_at = UTC_TIMESTAMP()
                       WHERE device_id=%s""",
                    (device_id,),
                )

    return {
        'id': reading_id,
        'device_uid': normalized['device_uid'],
        'plot_id': plot_id,
        'temperature': normalized['temperature'],
        'humidity': normalized['humidity'],
        'alert': alert,
        'topic': topic,
        'source': source,
        'observed_at': normalized['observed_at'],
        'created_at': created_at,
    }


def _row_to_item(row):
    item = dict(row)
    alert = evaluate_microclimate(float(item['temperature']), float(item['humidity']))
    return {
        'id': item['reading_id'],
        'device_uid': item['device_uid'],
        'plot_id': item['plot_id'],
        'temperature': float(item['temperature']),
        'humidity': float(item['humidity']),
        'alert': {
            'level': item['alert_level'],
            'disease': item['alert_disease'],
            'title': alert['title'],
            'message': item['alert_message'] or alert['message'],
        },
        'topic': item['topic'],
        'source': item['source'],
        'observed_at': _iso(item['observed_at']),
        'created_at': _iso(item['created_at']),
    }


def _assigned_plots(cur, is_mysql, device_uid):
    """Every plot the device is assigned to: its binding and, on MySQL, the iot_devices registry.

    A registry row without a plot yields None, which no user owns.
    """
    cur.execute(_param('SELECT plot_id FROM esp32_device_bindings WHERE device_uid=%s', is_mysql), (device_uid,))
    row = cur.fetchone()
    plots = [row['plot_id']] if row and row['plot_id'] else []
    if is_mysql:
        # iot_devices.device_uid is case-sensitive but bindings are not; match like bindings do.
        cur.execute(
            '''SELECT f.external_id plot_id
               FROM iot_devices d
               LEFT JOIN farm_fields f ON f.field_id=d.field_id
               WHERE UPPER(d.device_uid)=UPPER(%s)''',
            (device_uid,),
        )
        plots.extend(device['plot_id'] for device in cur.fetchall())
    return plots


def bind_device_to_plot(config, device_uid, plot_id, device_name=None, *, allowed_plot_ids=None):
    """Bind an ESP32 device_uid to a plot UUID.

    With `allowed_plot_ids` (the caller's plots) the device must already be assigned by
    an administrator, and only to those plots; an unknown id cannot be claimed. Check
    and write share one transaction. `None` is for administrators, who register devices.
    """
    uid = (device_uid or '').strip()
    if not uid or len(uid) > 100 or not _is_plain_uid(uid) or _is_reserved_uid(uid):
        raise ValueError('device_uid must be 1..100 ASCII characters, not "Unknown" or a released placeholder')
    plot_uuid = str(uuid.UUID(plot_id)) if plot_id else None
    updated_at = _utc_now()
    with _db_cursor(config) as (cur, is_mysql):
        # Serialize concurrent claims before reading who holds the device.
        if is_mysql:
            cur.execute(
                '''INSERT INTO esp32_device_bindings(device_uid, plot_id, updated_at)
                   VALUES (%s,NULL,%s) ON DUPLICATE KEY UPDATE device_uid=device_uid''',
                (uid, updated_at),
            )
            cur.execute('SELECT plot_id FROM esp32_device_bindings WHERE device_uid=%s FOR UPDATE', (uid,))
            cur.fetchone()
        else:
            cur.execute('BEGIN IMMEDIATE')
        if allowed_plot_ids is not None:
            allowed = set(allowed_plot_ids)
            assigned = _assigned_plots(cur, is_mysql, uid)
            if not assigned:
                raise DeviceNotRegisteredError(uid)
            if any(plot not in allowed for plot in assigned):
                raise DeviceBoundError(uid)
        if is_mysql:
            cur.execute(
                '''UPDATE esp32_device_bindings SET plot_id=%s,
                   device_name=COALESCE(%s, device_name), updated_at=%s WHERE device_uid=%s''',
                (plot_uuid, device_name, updated_at, uid),
            )
        else:
            cur.execute(
                '''INSERT INTO esp32_device_bindings(device_uid, plot_id, device_name, updated_at)
                   VALUES (?,?,?,?)
                   ON CONFLICT(device_uid) DO UPDATE SET
                   plot_id=excluded.plot_id,
                   device_name=COALESCE(excluded.device_name, esp32_device_bindings.device_name),
                   updated_at=excluded.updated_at''',
                (uid, plot_uuid, device_name, updated_at),
            )
    return {'device_uid': uid, 'plot_id': plot_uuid, 'device_name': device_name, 'updated_at': updated_at}


def _in_clause(values):
    return ','.join(['%s'] * len(values))


_READING_COLUMNS = ('r.reading_id, r.device_uid, r.plot_id, r.temperature, r.humidity, r.alert_level, '
                    'r.alert_disease, r.alert_message, r.topic, r.source, r.observed_at, r.created_at')
_PER_PLOT_LIMIT = 20


def _latest_readings_sql(plot_ids, scope, where, values, limit):
    """(sql, values) for the newest readings the caller may see.

    Asking for several plots at once makes MySQL walk the time index over everyone's
    readings. Taking the newest `limit` of each plot from (plot_id, observed_at) and
    merging them returns the same rows.
    """
    select = f'SELECT {_READING_COLUMNS} FROM esp32_telemetry_readings r WHERE '
    newest = ' ORDER BY r.observed_at DESC, r.reading_id DESC LIMIT %s'
    if scope != 'user' or plot_ids is None or not 1 < len(plot_ids) <= _PER_PLOT_LIMIT:
        return select + where + newest, (*values, limit)
    parts = [f'SELECT * FROM ({select}r.plot_id=%s{newest}) AS p{index}' for index in range(len(plot_ids))]
    sql = ' UNION ALL '.join(parts) + ' ORDER BY observed_at DESC, reading_id DESC LIMIT %s'
    return sql, (*[value for plot in plot_ids for value in (plot, limit)], limit)


def query_esp32_telemetry(config, *, plot_ids, plot_id=None, device_uid=None, limit=24):
    """Return the latest ESP32 readings visible to the caller.

    `plot_ids` are the plots the caller owns. A reading is visible only when the plot
    stamped on it at ingest time is in that set. The device's current binding grants
    nothing, so claiming or receiving a device never exposes earlier readings. Pass
    `plot_ids=None` explicitly only for administrators, who may see every reading.
    """
    safe_limit = max(1, min(int(limit), 200))
    if plot_ids is None:
        visible, scope_params = '1=1', ()
        name_scope, name_params = '', ()
    else:
        plot_ids = list(plot_ids)
        if not plot_ids:
            return {'item': None, 'items': [], 'devices': [], 'sensor_devices': [], 'binding_scope': None}
        marks = _in_clause(plot_ids)
        visible, scope_params = f'r.plot_id IN ({marks})', tuple(plot_ids)
        # A device name belongs to whoever holds the binding now.
        name_scope, name_params = f' AND b.plot_id IN ({marks})', tuple(plot_ids)
    scope, filters, params = 'user', '', []
    if device_uid:
        scope, filters = 'device', ' AND r.device_uid=%s'
        params.append(device_uid)
    elif plot_id:
        scope, filters = 'plot', ' AND r.plot_id=%s'
        params.append(plot_id)
    sensor_devices = []
    with _db_cursor(config) as (cur, is_mysql):
        if is_mysql:
            target_plots = [plot_id] if plot_id else (plot_ids if plot_ids and len(plot_ids) <= _PER_PLOT_LIMIT else None)
            if target_plots is not None:
                sync_simulated_plot_sensors(cur, plot_ids=target_plots)
                sensor_devices = query_plot_sensor_devices(cur, plot_ids=target_plots)
        sql, values = _latest_readings_sql(plot_ids, scope, visible + filters,
                                           (*scope_params, *params), safe_limit)
        cur.execute(_param(sql, is_mysql), values)
        rows = cur.fetchall()

        # An owner's rows are grouped per (device, plot) first, so MySQL can jump to the
        # newest reading of each pair (migration 022) instead of reading their whole history.
        grouping = 'r.device_uid' if plot_ids is None else 'r.device_uid, r.plot_id'
        cur.execute(
            _param(
                f'''SELECT r.device_uid, r.plot_id, b.device_name,
                          r.temperature, r.humidity, r.alert_level, r.alert_disease,
                          r.alert_message, r.observed_at
                   FROM esp32_telemetry_readings r
                   INNER JOIN (
                       SELECT MAX(newest.max_id) AS max_id
                       FROM (
                           SELECT r.device_uid, MAX(r.reading_id) AS max_id
                           FROM esp32_telemetry_readings r
                           WHERE {visible}
                           GROUP BY {grouping}
                       ) newest
                       GROUP BY newest.device_uid
                   ) latest ON latest.max_id = r.reading_id
                   LEFT JOIN esp32_device_bindings b ON b.device_uid = r.device_uid{name_scope}
                   ORDER BY r.observed_at DESC, r.reading_id DESC''',
                is_mysql,
            ),
            (*scope_params, *name_params),
        )
        device_rows = cur.fetchall()

    items = [_row_to_item(r) for r in rows]
    devices = []
    for row in device_rows:
        d = dict(row)
        eval_alert = evaluate_microclimate(float(d['temperature']), float(d['humidity']))
        devices.append({
            'device_uid': d['device_uid'],
            'plot_id': d['plot_id'],
            'device_name': d['device_name'],
            'temperature': float(d['temperature']),
            'humidity': float(d['humidity']),
            'alert': {
                'level': d['alert_level'],
                'disease': d['alert_disease'],
                'title': eval_alert['title'],
                'message': d['alert_message'] or eval_alert['message'],
            },
            'observed_at': _iso(d['observed_at']),
        })
    return {
        'item': items[0] if items else None,
        'items': items,
        'devices': devices,
        'sensor_devices': sensor_devices,
        'binding_scope': scope if items else None,
    }


def _sensor_rainfall_by_hour(config, *, plot_id, hours):
    """Return {hour_iso: avg_mm} of non-simulated rainfall rows in `iot_sensor_readings` on MySQL."""
    if not plot_id or not _is_mysql(config):
        return {}
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=int(hours) + 1)).replace(tzinfo=None)
    with _db_cursor(config) as (cur, _):
        cur.execute('''SELECT value, observed_at FROM iot_sensor_readings
                       WHERE plot_id=%s AND metric='rainfall' AND source<>'simulated_from_rh'
                         AND observed_at >= %s ORDER BY observed_at ASC''', (plot_id, cutoff))
        rows = cur.fetchall()
    buckets = {}
    for r in rows:
        dt = r['observed_at'].replace(tzinfo=timezone.utc)
        key = _floor_hour(dt).isoformat()
        buckets.setdefault(key, []).append(float(r['value']))
    return {k: round(sum(vals) / len(vals), 2) for k, vals in buckets.items()}


def query_esp32_hourly_forecast(config, *, plot_ids, plot_id=None, hours=DEFAULT_WINDOW_HOURS):
    """Aggregate real ESP32 readings into hourly buckets and score the disease risk of the hours just past."""
    safe_hours = max(1, min(int(hours), MAX_WINDOW_HOURS))
    hourly = _esp32_hourly_window(config, plot_ids=plot_ids, plot_id=plot_id, safe_hours=safe_hours)
    sensor_rain = _sensor_rainfall_by_hour(config, plot_id=plot_id, hours=safe_hours)
    return assess_hourly_disease_risk(
        attach_simulated_rainfall(hourly, plot_id=plot_id, sensor_rainfall=sensor_rain))


def query_esp32_projection(config, *, plot_ids, plot_id=None, history_hours=DEFAULT_HISTORY_HOURS):
    """Project the next HORIZON_HOURS hours from the plot's own recent history and score that projection.

    For a single plot the projection is also kept (once per plot and issue hour) so it can be checked
    against the readings that follow.
    """
    safe_hours = max(MIN_HISTORY_HOURS, min(int(history_hours), MAX_WINDOW_HOURS))
    hourly = _esp32_hourly_window(config, plot_ids=plot_ids, plot_id=plot_id, safe_hours=safe_hours)
    result = assess_projected_disease_risk(hourly)
    result['observed_hours_72h'] = last_hours(hourly, HORIZON_HOURS)['complete_hours']
    record = projection_record(result) if plot_id else None
    if record is not None:
        save_projection_record(config, plot_id, record)
    if result.get('status') == 'forecast_ready' and result.get('projected_series'):
        enriched_proj = []
        proj_slots = []
        for item in result['projected_series']:
            sim_mm = simulate_rainfall_mm(plot_id, item['start_at'], item['humidity_pct'])
            enriched_proj.append(dict(item, simulated_rainfall_mm=sim_mm, rainfall_simulated=True))
            proj_slots.append({
                'start_at': item['start_at'],
                'status': 'complete',
                'sample_count': 1,
                'avg_temperature_c': item['temperature_c'],
                'min_temperature_c': item['temperature_c'],
                'max_temperature_c': item['temperature_c'],
                'avg_humidity_pct': item['humidity_pct'],
                'avg_rainfall_mm': sim_mm,
                'rainfall_simulated': True,
            })
        win = result['forecast_window']
        scored = assess_hourly_disease_risk({
            'window_start': win['start'],
            'window_end': win['end'],
            'window_hours': win['hours'],
            'complete_hours': len(proj_slots),
            'missing_hours': 0,
            'coverage_ratio': 1.0,
            'hourly_series': proj_slots,
        })
        result = dict(
            result,
            projected_series=enriched_proj,
            diseases=scored['diseases'],
            rainfall_summary=scored.get('rainfall_summary'),
        )
    return result


INFECTION_HISTORY_HOURS = 168


def query_esp32_infection_risk(config, *, plot_ids, plot_id=None):
    """Infection episodes, symptom windows and levels from seven days of readings plus the 72-hour projection.

    For a single plot the projection and the assessment are both kept (once per plot and issue hour).
    """
    hourly = _esp32_hourly_window(config, plot_ids=plot_ids, plot_id=plot_id, safe_hours=INFECTION_HISTORY_HOURS)
    projection = assess_projected_disease_risk(last_hours(hourly, DEFAULT_HISTORY_HOURS))
    result = assess_infection_risk(hourly, projection)
    result['horizon_hours'] = HORIZON_HOURS
    result['observed_hours_72h'] = last_hours(hourly, HORIZON_HOURS)['complete_hours']
    result['forecast_window'] = projection.get('forecast_window')
    result['projection_status'] = projection['status']
    result['projection_reason'] = projection.get('reason')
    result['projection_message'] = projection.get('message')
    if plot_id:
        record = projection_record(projection)
        if record is not None:
            save_projection_record(config, plot_id, record)
        if result['status'] == 'forecast_ready':
            save_infection_forecast(config, plot_id, result)
    return result


def save_infection_forecast(config, plot_id, result):
    """Keep one assessment per plot and issue hour; a repeat call in the same hour changes nothing."""
    with _db_cursor(config) as (cur, is_mysql):
        on_duplicate = ('ON DUPLICATE KEY UPDATE forecast_id=forecast_id' if is_mysql
                        else 'ON CONFLICT(plot_id, issued_at) DO NOTHING')
        cur.execute(_param(
            f'''INSERT INTO esp32_infection_forecasts (plot_id, issued_at, season, payload, created_at)
               VALUES (%s,%s,%s,%s,%s) {on_duplicate}''', is_mysql),
            (plot_id, result['issued_at'], result['season'], json.dumps(result, ensure_ascii=False), _utc_now()))
        return cur.rowcount > 0


def record_disease_observation(config, plot_id, *, disease, observed_on, source='manual', analysis_id=None, note=None):
    """Record that a disease was seen on a plot on a day. Returns False when the same record already exists."""
    if disease not in INFECTION_DISEASES:
        raise ValueError('disease phải là rice_blast, sheath_blight hoặc brown_spot.')
    try:
        day = datetime.strptime(str(observed_on), '%Y-%m-%d').date()
    except ValueError:
        raise ValueError('observed_on phải có dạng YYYY-MM-DD.')
    if day > (datetime.now(timezone.utc) + timedelta(hours=7)).date():
        raise ValueError('observed_on không được ở tương lai.')
    if source not in ('manual', 'scan'):
        raise ValueError('source phải là manual hoặc scan.')
    if analysis_id is not None:
        try:
            analysis_id = str(uuid.UUID(str(analysis_id)))
        except ValueError:
            raise ValueError('analysis_id phải là UUID hợp lệ.')
    if note is not None and (not isinstance(note, str) or len(note) > 200):
        raise ValueError('note tối đa 200 ký tự.')
    with _db_cursor(config) as (cur, is_mysql):
        on_duplicate = ('ON DUPLICATE KEY UPDATE observation_id=observation_id' if is_mysql
                        else 'ON CONFLICT(plot_id, disease, observed_on, source) DO NOTHING')
        cur.execute(_param(
            f'''INSERT INTO plot_disease_observations
               (plot_id, disease, observed_on, source, analysis_id, note, created_at)
               VALUES (%s,%s,%s,%s,%s,%s,%s) {on_duplicate}''', is_mysql),
            (plot_id, disease, day.isoformat(), source, analysis_id, note, _utc_now()))
        return cur.rowcount > 0


def query_infection_history(config, *, plot_id, limit=48):
    """Kept assessments of one plot (newest first) lined up with the diseases recorded on that plot."""
    safe_limit = max(1, min(int(limit), 500))
    with _db_cursor(config) as (cur, is_mysql):
        cur.execute(_param('SELECT payload FROM esp32_infection_forecasts WHERE plot_id=%s '
                           'ORDER BY issued_at DESC LIMIT %s', is_mysql), (plot_id, safe_limit))
        forecasts = [json.loads(row['payload']) for row in cur.fetchall()]
        cur.execute(_param('SELECT disease, observed_on, source, note FROM plot_disease_observations '
                           'WHERE plot_id=%s ORDER BY observed_on DESC LIMIT 500', is_mysql), (plot_id,))
        observations = [dict(row) for row in cur.fetchall()]
    today = (datetime.now(timezone.utc) + timedelta(hours=7)).date()
    comparison = compare_with_observations(forecasts, observations, today=today)
    items = [{'issued_at': item['issued_at'], 'season': item['season'],
              'diseases': {name: {'risk_level': info['risk_level'], 'score': info['score'],
                                  'symptom_window': info['symptom_window']}
                           for name, info in item['diseases'].items()}} for item in forecasts]
    return {'plot_id': plot_id, 'items': items, 'observations': observations, 'comparison': comparison,
            'field_validated': False}


def save_projection_record(config, plot_id, record):
    """Keep one projection per plot and issue hour; a repeat call in the same hour changes nothing."""
    with _db_cursor(config) as (cur, is_mysql):
        on_duplicate = ('ON DUPLICATE KEY UPDATE projection_id=projection_id' if is_mysql
                        else 'ON CONFLICT(plot_id, issued_at) DO NOTHING')
        cur.execute(_param(
            f'''INSERT INTO esp32_projection_records
               (plot_id, issued_at, horizon_hours, method, payload, created_at)
               VALUES (%s,%s,%s,%s,%s,%s) {on_duplicate}''', is_mysql),
            (plot_id, record['issued_at'], record['horizon_hours'], record['method'],
             json.dumps(record, ensure_ascii=False), _utc_now()))
        return cur.rowcount > 0


def query_projection_history(config, *, plot_id, limit=30):
    """Kept projections of one plot, newest first, each checked against the readings measured since."""
    safe_limit = max(1, min(int(limit), 200))
    with _db_cursor(config) as (cur, is_mysql):
        cur.execute(_param('SELECT projection_id, issued_at, payload, evaluation FROM esp32_projection_records '
                           'WHERE plot_id=%s ORDER BY issued_at DESC LIMIT %s', is_mysql), (plot_id, safe_limit))
        rows = [dict(row) for row in cur.fetchall()]
        pending = [row for row in rows if not row['evaluation']]
        means = {}
        if pending:
            oldest = min(row['issued_at'] for row in pending)
            cur.execute(_param('SELECT temperature, humidity, observed_at FROM esp32_telemetry_readings '
                               'WHERE plot_id=%s AND observed_at >= %s ORDER BY observed_at ASC', is_mysql),
                        (plot_id, oldest))
            means = hourly_means_from_readings([dict(row) for row in cur.fetchall()])
        now = datetime.now(timezone.utc)
        items, evaluations = [], []
        for row in rows:
            if row['evaluation']:
                evaluation = json.loads(row['evaluation'])
            else:
                record = json.loads(row['payload'])
                evaluation = evaluate_projection_record(record, means, now=now)
                if evaluation['status'] == 'complete':
                    cur.execute(_param('UPDATE esp32_projection_records SET evaluation=%s, evaluated_at=%s '
                                       'WHERE projection_id=%s AND evaluation IS NULL', is_mysql),
                                (json.dumps(evaluation, ensure_ascii=False), _utc_now(), row['projection_id']))
            evaluations.append(evaluation)
            items.append({'issued_at': row['issued_at'], 'status': evaluation['status'],
                          'hours_passed': evaluation['hours_passed'], 'hours_observed': evaluation['hours_observed'],
                          'risk_check': evaluation['risk_check']})
    return {'plot_id': plot_id, 'summary': summarize_evaluations(evaluations), 'items': items,
            'field_validated': False,
            'note': 'Đối chiếu dự báo với số đo thật sau đó; không dùng nhãn bệnh nên không nói được bệnh có xảy ra hay không.'}


def _esp32_hourly_window(config, *, plot_ids, plot_id, safe_hours):
    """Hourly aggregate of the last `safe_hours` hours of readings the caller may see."""
    now_utc = datetime.now(timezone.utc)
    cutoff = (now_utc - timedelta(hours=safe_hours + 1)).isoformat()
    if plot_ids is not None:
        plot_ids = list(plot_ids)
        if not plot_ids or (plot_id and plot_id not in plot_ids):
            return aggregate_esp32_hourly([], end_at=now_utc, window_hours=safe_hours)
    if plot_id:
        where, values = 'r.plot_id=%s AND r.observed_at >= %s', (plot_id, cutoff)
    elif plot_ids is None:
        where, values = 'r.observed_at >= %s', (cutoff,)
    else:
        marks = _in_clause(plot_ids)
        where, values = f'r.plot_id IN ({marks}) AND r.observed_at >= %s', (*plot_ids, cutoff)

    sql = (f'SELECT r.temperature, r.humidity, r.observed_at FROM esp32_telemetry_readings r '
           f'WHERE {where} ORDER BY r.observed_at ASC, r.reading_id ASC')
    with _db_cursor(config) as (cur, is_mysql):
        cur.execute(_param(sql, is_mysql), values)
        rows = [dict(r) for r in cur.fetchall()]
    return aggregate_esp32_hourly(rows, end_at=now_utc, window_hours=safe_hours)


def config_topics(topic_filter, device_uid=None):
    """Derive (config_topic, ack_topic) from the configured telemetry topic filter."""
    parts = [p for p in str(topic_filter or '').strip().split('/') if p]
    target = device_uid or '+'
    if '+' in parts:
        idx = parts.index('+')
        base = parts[:idx] + [target]
    elif parts:
        base = [parts[0], 'devices', target]
    else:
        base = ['aegis', 'devices', target]
    cfg = '/'.join(base + ['config'])
    return cfg, f'{cfg}/ack'


def _save_esp32_config_intent(config, device_uid, interval_ms, desired_ssid, now_dt):
    stamp = now_dt.replace(tzinfo=None)
    with _db_cursor(config) as (cur, is_mysql):
        if is_mysql:
            cur.execute(
                '''INSERT INTO esp32_device_configs(device_uid, interval_ms, desired_ssid, updated_at)
                   VALUES (%s, %s, %s, %s)
                   ON DUPLICATE KEY UPDATE
                     interval_ms=COALESCE(VALUES(interval_ms), interval_ms),
                     desired_ssid=COALESCE(VALUES(desired_ssid), desired_ssid),
                     updated_at=VALUES(updated_at)''',
                (device_uid, interval_ms, desired_ssid, stamp),
            )
        else:
            cur.execute(
                '''INSERT INTO esp32_device_configs(device_uid, interval_ms, desired_ssid, updated_at)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT(device_uid) DO UPDATE SET
                     interval_ms=COALESCE(excluded.interval_ms, esp32_device_configs.interval_ms),
                     desired_ssid=COALESCE(excluded.desired_ssid, esp32_device_configs.desired_ssid),
                     updated_at=excluded.updated_at''',
                (device_uid, interval_ms, desired_ssid, now_dt.isoformat()),
            )


def get_esp32_config_status(config, device_uid):
    """Return latest remote config & device acknowledgement for one device_uid."""
    uid = str(device_uid or '').strip()
    if not uid:
        return None
    with _db_cursor(config) as (cur, is_mysql):
        cur.execute(
            _param(
                '''SELECT device_uid, interval_ms, desired_ssid, last_ack_status,
                          last_ack_ssid, last_ack_interval_ms, updated_at, acked_at
                   FROM esp32_device_configs WHERE UPPER(device_uid)=UPPER(%s) LIMIT 1''',
                is_mysql,
            ),
            (uid,),
        )
        row = cur.fetchone()
    if row is None:
        return {
            'device_uid': uid,
            'interval_ms': None,
            'desired_ssid': None,
            'last_ack_status': None,
            'last_ack_ssid': None,
            'last_ack_interval_ms': None,
            'updated_at': None,
            'acked_at': None,
        }
    d = dict(row)
    return {
        'device_uid': d['device_uid'],
        'interval_ms': d['interval_ms'],
        'desired_ssid': d['desired_ssid'],
        'last_ack_status': d['last_ack_status'],
        'last_ack_ssid': d['last_ack_ssid'],
        'last_ack_interval_ms': d['last_ack_interval_ms'],
        'updated_at': _iso(d['updated_at']),
        'acked_at': _iso(d['acked_at']),
    }


def record_esp32_config_ack(config, payload, *, topic=''):
    """Persist acknowledgement published by an ESP32 on .../config/ack."""
    if not isinstance(payload, dict):
        raise ValueError('Ack payload must be a JSON object')
    uid = str(payload.get('device_uid') or '').strip()
    if not uid or not _is_plain_uid(uid):
        raise ValueError('Ack device_uid invalid')
    status = str(payload.get('status') or 'applied').strip()[:40]
    ssid = str(payload.get('ssid') or '').strip()[:64] or None
    interval_raw = payload.get('interval_ms')
    interval_ms = int(interval_raw) if isinstance(interval_raw, (int, float)) and interval_raw >= 0 else None
    now_dt = datetime.now(timezone.utc)
    stamp = now_dt.replace(tzinfo=None)
    with _db_cursor(config) as (cur, is_mysql):
        if is_mysql:
            cur.execute(
                '''INSERT INTO esp32_device_configs
                       (device_uid, interval_ms, last_ack_status, last_ack_ssid, last_ack_interval_ms, updated_at, acked_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)
                   ON DUPLICATE KEY UPDATE
                     last_ack_status=VALUES(last_ack_status),
                     last_ack_ssid=VALUES(last_ack_ssid),
                     last_ack_interval_ms=VALUES(last_ack_interval_ms),
                     acked_at=VALUES(acked_at)''',
                (uid, interval_ms, status, ssid, interval_ms, stamp, stamp),
            )
        else:
            cur.execute(
                '''INSERT INTO esp32_device_configs
                       (device_uid, interval_ms, last_ack_status, last_ack_ssid, last_ack_interval_ms, updated_at, acked_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(device_uid) DO UPDATE SET
                     last_ack_status=excluded.last_ack_status,
                     last_ack_ssid=excluded.last_ack_ssid,
                     last_ack_interval_ms=excluded.last_ack_interval_ms,
                     acked_at=excluded.acked_at''',
                (uid, interval_ms, status, ssid, interval_ms, now_dt.isoformat(), now_dt.isoformat()),
            )
    return get_esp32_config_status(config, uid)


def publish_esp32_config(app_or_config, device_uid, *, interval_ms=None, wifi_ssid=None, wifi_pass=None, restart=False):
    """Validate, record intent (without password), and publish remote config JSON to MQTT."""
    uid = str(device_uid or '').strip()
    if not uid or not _is_plain_uid(uid) or _is_reserved_uid(uid):
        raise ValueError('device_uid không hợp lệ để gửi cấu hình.')
    message = {}
    clean_interval = None
    if interval_ms is not None and interval_ms != '':
        try:
            clean_interval = int(interval_ms)
        except (TypeError, ValueError):
            raise ValueError('interval_ms phải là số nguyên (ms).')
        if not 2000 <= clean_interval <= 86_400_000:
            raise ValueError('Chu kỳ gửi phải từ 2.000 ms (2 giây) đến 86.400.000 ms (24 giờ).')
        message['interval_ms'] = clean_interval
    clean_ssid = str(wifi_ssid or '').strip()
    if clean_ssid:
        if len(clean_ssid) > 64:
            raise ValueError('Tên Wi-Fi tối đa 64 ký tự.')
        clean_pass = str(wifi_pass or '')
        if not clean_pass:
            raise ValueError('Cần nhập mật khẩu Wi-Fi khi đổi sang mạng Wi-Fi mới.')
        if len(clean_pass) > 128:
            raise ValueError('Mật khẩu Wi-Fi tối đa 128 ký tự.')
        message['wifi_ssid'] = clean_ssid
        message['wifi_pass'] = clean_pass
    else:
        clean_ssid = None
    if restart:
        message['restart'] = True
    if not message:
        raise ValueError('Cần ít nhất một thay đổi cấu hình hoặc lệnh khởi động lại.')

    config = getattr(app_or_config, 'config', app_or_config)
    now_dt = datetime.now(timezone.utc)
    _save_esp32_config_intent(config, uid, clean_interval, clean_ssid, now_dt)

    settings = load_mqtt_settings(os.environ)
    cfg_topic, _ = config_topics(settings.topic, uid)
    published = False
    publish_error = None
    payload_bytes = json.dumps(message, ensure_ascii=False)

    extensions = getattr(app_or_config, 'extensions', None) or {}
    service = extensions.get('iot_mqtt')
    if service is not None and service.started:
        with service._lock:
            client = service._client
            connected = service._connected
        if client is not None and connected:
            info = client.publish(cfg_topic, payload_bytes, qos=1, retain=False)
            published = getattr(info, 'rc', 1) == 0
    if not published and settings.enabled and not settings.error:
        try:
            import ssl
            import paho.mqtt.publish as mqtt_publish
            auth = {'username': settings.username, 'password': settings.password} if settings.username else None
            tls = {'ca_certs': settings.ca_cert or None, 'cert_reqs': ssl.CERT_REQUIRED} if settings.tls else None
            mqtt_publish.single(
                cfg_topic,
                payload=payload_bytes,
                qos=1,
                retain=False,
                hostname=settings.broker,
                port=settings.port,
                auth=auth,
                tls=tls,
            )
            published = True
        except Exception as exc:
            publish_error = str(exc)

    return {
        'published': published,
        'topic': cfg_topic,
        'error': publish_error,
        'remote_config': get_esp32_config_status(config, uid),
    }


class MqttTelemetryService:
    """Background paho-mqtt subscriber bridging ESP32 payloads into AEGIS storage."""

    def __init__(self, config):
        self.config = dict(config)
        self.settings = load_mqtt_settings(os.environ)
        self._lock = threading.Lock()
        self._client = None
        self._connected = False
        self._received_count = 0
        self._last_message_at = None
        self._last_error = None

    def start(self):
        settings = self.settings
        if not settings.enabled:
            return
        with self._lock:
            if self._client is not None:
                return
            if settings.error:
                self._last_error = f'MQTT configuration refused: {settings.error}'
                _LOGGER.warning('MQTT listener disabled: %s', self._last_error)
                return
            try:
                import paho.mqtt.client as mqtt
            except ImportError as exc:
                self._last_error = f'paho-mqtt not installed: {exc}'
                _LOGGER.warning('MQTT listener disabled: %s', self._last_error)
                return

            ensure_iot_schema(self.config)
            # A fixed client id keeps the broker session, so QoS 1 readings sent while this listener
            # restarts are delivered afterwards. Only one process may use a given id.
            client_id = os.environ.get('AEGIS_MQTT_CLIENT_ID', '').strip()
            session = dict(client_id=client_id, clean_session=False) if client_id else {}
            if hasattr(mqtt, 'CallbackAPIVersion'):
                client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, **session)
            else:
                client = mqtt.Client(**session)
            client.reconnect_delay_set(min_delay=2, max_delay=30)
            client.on_connect = self._on_connect
            client.on_disconnect = self._on_disconnect
            client.on_message = self._on_message
            try:
                secure_client(client, settings)
                self._client = client
                client.connect_async(settings.broker, settings.port, 60)
                client.loop_start()
                _LOGGER.info('MQTT listener starting for %s:%s topic=%s', settings.broker, settings.port,
                             settings.topic)
            except Exception as exc:
                self._last_error = str(exc)
                _LOGGER.warning('MQTT listener failed to start: %s', exc)

    @property
    def started(self):
        return self._client is not None

    def stop(self):
        with self._lock:
            client, self._client, self._connected = self._client, None, False
        if client is not None:
            client.disconnect()
            client.loop_stop()

    def _on_connect(self, client, userdata, flags, reason_code, properties=None):
        code = getattr(reason_code, 'value', reason_code)
        ok = code == 0 or str(reason_code) == 'Success'
        with self._lock:
            self._connected = ok
            if ok:
                self._last_error = None
            else:
                self._last_error = f'MQTT connect failed ({reason_code})'
        if ok:
            client.subscribe(self.settings.topic, qos=1)
            _, ack_filter = config_topics(self.settings.topic)
            client.subscribe(ack_filter, qos=1)

    def _on_disconnect(self, client, userdata, *args):
        with self._lock:
            self._connected = False

    def _on_message(self, client, userdata, msg):
        try:
            raw = json.loads(msg.payload.decode('utf-8'))
            if msg.topic.endswith('/config/ack'):
                ack_payload = dict(raw) if isinstance(raw, dict) else {}
                parts = msg.topic.split('/')
                if 'devices' in parts and parts.index('devices') + 1 < len(parts):
                    ack_payload.setdefault('device_uid', parts[parts.index('devices') + 1])
                record_esp32_config_ack(self.config, ack_payload, topic=msg.topic)
                return
            payload = identify_device(self.settings.topic, msg.topic, raw)
            save = save_sensor_reading if is_sensor_payload(payload) else save_esp32_reading
            saved = save(self.config, payload, topic=msg.topic, source='esp32_mqtt')
            with self._lock:
                if not saved.get('ignored'):
                    self._received_count += 1
                    self._last_message_at = saved['observed_at']
                self._last_error = None
        except Exception as exc:
            with self._lock:
                self._last_error = str(exc)
            _LOGGER.warning('MQTT message ignored: %s', exc)

    def status(self):
        with self._lock:
            return {
                'enabled': self.settings.enabled,
                'connected': self._connected,
                'broker': self.settings.broker,
                'port': self.settings.port,
                'topic': self.settings.topic,
                'received_count': self._received_count,
                'last_message_at': self._last_message_at,
                'last_error': self._last_error,
            }


def get_mqtt_status(app):
    """Full status including broker details; for administrators and operators only."""
    service = app.extensions.get('iot_mqtt') or MqttTelemetryService(app.config)
    # When another process subscribes (database/run_mqtt.py), report what it wrote.
    status_file = os.environ.get('AEGIS_MQTT_STATUS_FILE')
    if status_file and not service.settings.enabled:
        return read_status(status_file)
    return service.status()


def _public_status(app):
    status = get_mqtt_status(app)
    return {key: status[key] for key in ('enabled', 'connected', 'received_count', 'last_message_at')}


def _public_reading(item):
    return None if item is None else {key: value for key, value in item.items() if key != 'topic'}


def _public_telemetry(data):
    return dict(data, item=_public_reading(data['item']), items=[_public_reading(i) for i in data['items']])


def _parse_limit():
    raw = request.args.get('limit', '24')
    if not raw.isascii() or not raw.isdigit():
        raise FarmError('invalid_limit', 'limit phải là số nguyên dương.')
    value = int(raw)
    if not 1 <= value <= 200:
        raise FarmError('invalid_limit', 'limit từ 1 đến 200.')
    return value


def _user_plot_ids(config):
    """Plot ids owned by the authenticated user (storage-backend agnostic)."""
    with repository(config) as db:
        db.begin()
        return list(db.user_plot_ids(g.user['id']))


def _require_device_access(config, device_uid, plot_ids):
    """The device must be assigned, by registration or binding, to the caller's plots only."""
    assigned = []
    if not _is_reserved_uid(device_uid):
        with _db_cursor(config) as (cur, is_mysql):
            assigned = _assigned_plots(cur, is_mysql, device_uid)
    if not assigned or any(plot not in plot_ids for plot in assigned):
        raise FarmError('device_not_found', 'Không tìm thấy thiết bị.', 404)


def enable_iot_mqtt(app):
    """Initialize ESP32 telemetry tables, routes and background MQTT subscriber."""
    ensure_iot_schema(app.config)
    if not app.testing:
        service = MqttTelemetryService(app.config)
        app.extensions['iot_mqtt'] = service
        service.start()

    bp = Blueprint('iot_mqtt', __name__, url_prefix='/api/iot')

    @bp.after_request
    def private(response):
        response.headers['Cache-Control'] = 'private, no-store'
        response.vary.add('Authorization')
        return response

    @bp.errorhandler(FarmError)
    def handle_farm_error(error):
        return jsonify(success=False, error={'code': error.code, 'message': error.message}), error.status

    # body() enforces the write limit; without this its 429 surfaced as a 500.
    bp.register_error_handler(LimitResponse, limit_response)

    @bp.get('/latest')
    @require_auth
    def latest():
        plot_id = request.args.get('plot_id') or None
        device_uid = request.args.get('device_uid') or None
        if plot_id is not None:
            try:
                plot_id = str(uuid.UUID(plot_id))
            except ValueError:
                raise FarmError('invalid_plot_id', 'plot_id phải là UUID hợp lệ.')
            with connect(current_app.config) as db:
                owned(db, 'plots', plot_id)
        data = query_esp32_telemetry(current_app.config, plot_ids=_user_plot_ids(current_app.config),
                                     plot_id=plot_id, device_uid=device_uid, limit=_parse_limit())
        return jsonify(success=True, mqtt=_public_status(current_app), **_public_telemetry(data))

    @bp.get('/readings')
    @require_auth
    def readings():
        plot_id = request.args.get('plot_id') or None
        device_uid = request.args.get('device_uid') or None
        if plot_id is not None:
            try:
                plot_id = str(uuid.UUID(plot_id))
            except ValueError:
                raise FarmError('invalid_plot_id', 'plot_id phải là UUID hợp lệ.')
            with connect(current_app.config) as db:
                owned(db, 'plots', plot_id)
        data = query_esp32_telemetry(current_app.config, plot_ids=_user_plot_ids(current_app.config),
                                     plot_id=plot_id, device_uid=device_uid, limit=_parse_limit())
        return jsonify(success=True, mqtt=_public_status(current_app), **_public_telemetry(data))

    @bp.get('/hourly-forecast')
    @require_auth
    def hourly_forecast():
        plot_id = request.args.get('plot_id') or None
        if plot_id is not None:
            try:
                plot_id = str(uuid.UUID(plot_id))
            except ValueError:
                raise FarmError('invalid_plot_id', 'plot_id phải là UUID hợp lệ.')
            with connect(current_app.config) as db:
                owned(db, 'plots', plot_id)
        raw_hours = request.args.get('hours')
        hours = DEFAULT_WINDOW_HOURS
        if raw_hours is not None:
            try:
                hours = int(raw_hours)
            except ValueError:
                raise FarmError('invalid_hours', 'hours phải là số nguyên từ 1 đến 168.')
            if not 1 <= hours <= MAX_WINDOW_HOURS:
                raise FarmError('invalid_hours', 'hours phải từ 1 đến 168.')
        forecast = query_esp32_hourly_forecast(
            current_app.config,
            plot_ids=_user_plot_ids(current_app.config),
            plot_id=plot_id,
            hours=hours,
        )
        return jsonify(success=True, plot_id=plot_id, **forecast)

    @bp.get('/hourly-projection')
    @require_auth
    def hourly_projection():
        plot_id = request.args.get('plot_id') or None
        if plot_id is not None:
            try:
                plot_id = str(uuid.UUID(plot_id))
            except ValueError:
                raise FarmError('invalid_plot_id', 'plot_id phải là UUID hợp lệ.')
            with connect(current_app.config) as db:
                owned(db, 'plots', plot_id)
        raw_hours = request.args.get('history_hours')
        history_hours = DEFAULT_HISTORY_HOURS
        if raw_hours is not None:
            try:
                history_hours = int(raw_hours)
            except ValueError:
                raise FarmError('invalid_history_hours',
                                f'history_hours phải là số nguyên từ {MIN_HISTORY_HOURS} đến {MAX_WINDOW_HOURS}.')
            if not MIN_HISTORY_HOURS <= history_hours <= MAX_WINDOW_HOURS:
                raise FarmError('invalid_history_hours',
                                f'history_hours phải từ {MIN_HISTORY_HOURS} đến {MAX_WINDOW_HOURS}.')
        projection = query_esp32_projection(
            current_app.config,
            plot_ids=_user_plot_ids(current_app.config),
            plot_id=plot_id,
            history_hours=history_hours,
        )
        return jsonify(success=True, plot_id=plot_id, **projection)

    @bp.get('/projection-history')
    @require_auth
    def projection_history():
        plot_id = request.args.get('plot_id')
        try:
            plot_id = str(uuid.UUID(plot_id or ''))
        except ValueError:
            raise FarmError('invalid_plot_id', 'plot_id phải là UUID hợp lệ.')
        with connect(current_app.config) as db:
            owned(db, 'plots', plot_id)
        try:
            limit = int(request.args.get('limit', 30))
        except ValueError:
            raise FarmError('invalid_limit', 'limit phải là số nguyên từ 1 đến 200.')
        if not 1 <= limit <= 200:
            raise FarmError('invalid_limit', 'limit phải từ 1 đến 200.')
        return jsonify(success=True, **query_projection_history(current_app.config, plot_id=plot_id, limit=limit))

    def _owned_plot_arg():
        raw = request.args.get('plot_id')
        try:
            plot_id = str(uuid.UUID(raw or ''))
        except ValueError:
            raise FarmError('invalid_plot_id', 'plot_id phải là UUID hợp lệ.')
        with connect(current_app.config) as db:
            owned(db, 'plots', plot_id)
        return plot_id

    @bp.get('/infection-risk')
    @require_auth
    def infection_risk():
        plot_id = _owned_plot_arg()
        result = query_esp32_infection_risk(current_app.config, plot_ids=_user_plot_ids(current_app.config),
                                            plot_id=plot_id)
        return jsonify(success=True, plot_id=plot_id, **result)

    @bp.get('/infection-history')
    @require_auth
    def infection_history():
        plot_id = _owned_plot_arg()
        try:
            limit = int(request.args.get('limit', 48))
        except ValueError:
            raise FarmError('invalid_limit', 'limit phải là số nguyên từ 1 đến 500.')
        if not 1 <= limit <= 500:
            raise FarmError('invalid_limit', 'limit phải từ 1 đến 500.')
        return jsonify(success=True, **query_infection_history(current_app.config, plot_id=plot_id, limit=limit))

    @bp.post('/observations')
    @require_auth
    def add_observation():
        data = body({'plot_id', 'disease', 'observed_on'}, {'source', 'note', 'analysis_id'})
        try:
            plot_id = str(uuid.UUID(str(data['plot_id'])))
        except ValueError:
            raise FarmError('invalid_plot_id', 'plot_id phải là UUID hợp lệ.')
        with connect(current_app.config) as db:
            owned(db, 'plots', plot_id)
        try:
            created = record_disease_observation(
                current_app.config, plot_id, disease=data['disease'], observed_on=data['observed_on'],
                source=data.get('source', 'manual'), note=data.get('note'), analysis_id=data.get('analysis_id'))
        except ValueError as exc:
            raise FarmError('invalid_observation', str(exc))
        return jsonify(success=True, created=created), 201 if created else 200

    @bp.post('/ingest')
    @require_auth
    def ingest():
        data = body({'temperature', 'humidity'}, {'device_uid', 'plot_id', 'observed_at'})
        plot_id = data.get('plot_id')
        if plot_id is not None:
            try:
                plot_id = str(uuid.UUID(str(plot_id)))
            except ValueError:
                raise FarmError('invalid_plot_id', 'plot_id phải là UUID hợp lệ.')
            with connect(current_app.config) as db:
                owned(db, 'plots', plot_id)
            data = dict(data, plot_id=plot_id)
        device_uid = data.get('device_uid')
        if device_uid not in (None, ''):
            # Only a device assigned to the caller's own plots may be fed over HTTP.
            _require_device_access(current_app.config, str(device_uid).strip(), _user_plot_ids(current_app.config))
        elif plot_id is None:
            raise FarmError('invalid_telemetry', 'Cần device_uid đã gán hoặc plot_id của bạn.')
        try:
            saved = save_esp32_reading(
                current_app.config,
                data,
                source='esp32_http',
                trust_plot_id=True,  # ownership of plot_id was checked above
            )
        except ValueError as exc:
            raise FarmError('invalid_telemetry', str(exc))
        return jsonify(success=True, item=_public_reading(saved)), 201

    @bp.put('/bindings')
    @require_auth
    def bind_plot():
        data = body({'device_uid', 'plot_id'}, {'device_name'})
        try:
            plot_id = str(uuid.UUID(str(data['plot_id'])))
        except ValueError:
            raise FarmError('invalid_plot_id', 'plot_id phải là UUID hợp lệ.')
        with connect(current_app.config) as db:
            owned(db, 'plots', plot_id)
        try:
            binding = bind_device_to_plot(
                current_app.config,
                str(data['device_uid']),
                plot_id,
                data.get('device_name'),
                allowed_plot_ids=_user_plot_ids(current_app.config),
            )
        except DeviceNotRegisteredError:
            raise FarmError('device_not_registered',
                            'Thiết bị chưa được quản trị viên đăng ký cho ruộng của bạn.', 404)
        except DeviceBoundError:
            # Do not let one user take over a device that belongs to another user's plot.
            raise FarmError('device_already_bound', 'Thiết bị đã được gán cho người dùng khác.', 409)
        except ValueError as exc:
            raise FarmError('invalid_binding', str(exc))
        return jsonify(success=True, item=binding)

    app.register_blueprint(bp)

