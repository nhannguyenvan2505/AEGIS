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
from datetime import datetime, timedelta, timezone
import hashlib
import math

RAINFALL_MIN_MM = 0.0
RAINFALL_MAX_MM = 15.0
RAIN_ELIGIBLE_RH_PCT = 78.0
SOIL_PH_MIN = 5.5
SOIL_PH_MAX = 7.0
_SIMULATED_SOURCES = ('simulated_from_rh', 'synthetic', 'mock')


def _to_utc_datetime(observed_at):
    if observed_at is None:
        return datetime.now(timezone.utc)
    if isinstance(observed_at, datetime):
        dt = observed_at if observed_at.tzinfo else observed_at.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    dt = datetime.fromisoformat(str(observed_at).strip().replace('Z', '+00:00'))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _hour_key(observed_at):
    return _to_utc_datetime(observed_at).strftime('%Y-%m-%dT%H')


def simulate_soil_ph(plot_id, observed_at=None):
    """Return a deterministic simulated soil pH (5.5..7.0) for a rice plot and timestamp."""
    dt = _to_utc_datetime(observed_at)
    plot_key = str(plot_id or 'default').lower()
    base_digest = hashlib.sha256(f'{plot_key}|soil_ph_base'.encode('utf-8')).digest()
    base_unit = int.from_bytes(base_digest[:2], 'big') / 65535.0
    phase = (int.from_bytes(base_digest[2:4], 'big') / 65535.0) * 2.0 * math.pi
    # Base pH sits around 5.85..6.55 with a gentle diurnal wave (+-0.18) and tiny 5-min jitter (+-0.05).
    base_ph = 5.85 + 0.70 * base_unit
    day_fraction = (dt.hour * 3600 + dt.minute * 60 + dt.second) / 86400.0
    diurnal = 0.18 * math.sin(2.0 * math.pi * day_fraction + phase)
    slot_key = f"{plot_key}|{dt.strftime('%Y-%m-%dT%H')}:{dt.minute // 5}"
    jitter_digest = hashlib.sha256(slot_key.encode('utf-8')).digest()
    jitter = ((int.from_bytes(jitter_digest[:2], 'big') / 65535.0) - 0.5) * 0.10
    return round(min(SOIL_PH_MAX, max(SOIL_PH_MIN, base_ph + diurnal + jitter)), 1)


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


def _iso_utc(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        dt = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).isoformat(timespec='seconds')
    return str(value)


def sync_simulated_plot_sensors(cur, *, plot_ids=None, humidity_pct=None, observed_at=None):
    """Keep registered `soil_ph` and `rainfall` devices populated and online on MySQL.

    AEGIS physical ESP32 nodes only carry an SHT30 (temperature + humidity). When an admin
    registers `soil_ph` or `rainfall` sensor slots on a plot, this helper generates deterministic
    simulated readings in `iot_sensor_readings` under each device's `device_uid` (unless real
    non-simulated hardware packets exist) and refreshes `iot_devices.last_seen_at` / `status`.
    """
    where = ["d.sensor_type IN ('soil_ph', 'rainfall')", "d.status IN ('online', 'offline')"]
    params = []
    if plot_ids is not None:
        scoped = [p for p in plot_ids if p]
        if not scoped:
            return {}
        marks = ','.join(['%s'] * len(scoped))
        where.append(f'f.external_id IN ({marks})')
        params.extend(scoped)

    cur.execute(
        f'''SELECT d.device_id, d.device_uid, d.sensor_type, d.status, d.source,
                   f.external_id plot_id
            FROM iot_devices d
            JOIN farm_fields f ON f.field_id = d.field_id
            WHERE {' AND '.join(where)}''',
        tuple(params),
    )
    devices = cur.fetchall()
    if not devices:
        return {}

    obs_utc = _to_utc_datetime(observed_at)
    obs_naive = obs_utc.replace(tzinfo=None)
    rh_cache = {}
    if humidity_pct is not None and plot_ids and len(plot_ids) == 1:
        rh_cache[plot_ids[0]] = float(humidity_pct)

    synced = {}
    for dev in devices:
        uid = dev['device_uid']
        metric = dev['sensor_type']
        plot_id = dev['plot_id']

        cur.execute(
            '''SELECT value FROM iot_sensor_readings
               WHERE device_uid=%s AND plot_id=%s AND metric=%s
                 AND source NOT IN ('simulated_from_rh', 'synthetic', 'mock')
                 AND observed_at >= %s - INTERVAL 1 HOUR
               ORDER BY observed_at DESC LIMIT 1''',
            (uid, plot_id, metric, obs_naive),
        )
        real_row = cur.fetchone()
        if real_row is not None:
            synced[(plot_id, metric)] = {'value': round(float(real_row['value']), 1), 'is_simulated': False}
            continue

        if plot_id not in rh_cache:
            cur.execute(
                '''SELECT humidity FROM esp32_telemetry_readings
                   WHERE plot_id=%s ORDER BY reading_id DESC LIMIT 1''',
                (plot_id,),
            )
            env_row = cur.fetchone()
            rh_cache[plot_id] = float(env_row['humidity']) if env_row and env_row.get('humidity') is not None else 82.0
        rh = rh_cache[plot_id]

        cur.execute(
            'SELECT 1 x FROM iot_sensor_readings WHERE device_uid=%s AND plot_id=%s AND metric=%s LIMIT 1',
            (uid, plot_id, metric),
        )
        has_history = cur.fetchone() is not None
        if not has_history:
            if metric == 'soil_ph':
                for step in range(12, 0, -1):
                    past_utc = obs_utc - timedelta(minutes=30 * step)
                    past_slot = past_utc.replace(
                        minute=(past_utc.minute // 5) * 5, second=0, microsecond=0, tzinfo=None
                    )
                    past_val = simulate_soil_ph(plot_id, past_utc)
                    cur.execute(
                        '''INSERT INTO iot_sensor_readings
                           (device_uid, plot_id, metric, value, topic, source, observed_at, created_at)
                           VALUES (%s,%s,'soil_ph',%s,'simulated','simulated_from_rh',%s,UTC_TIMESTAMP(6))
                           ON DUPLICATE KEY UPDATE value=VALUES(value)''',
                        (uid, plot_id, past_val, past_slot),
                    )
            else:
                seed_rh = max(rh, 82.0)
                for step in range(4, 0, -1):
                    past_utc = obs_utc - timedelta(hours=step)
                    past_hour = past_utc.replace(minute=0, second=0, microsecond=0, tzinfo=None)
                    past_val = simulate_rainfall_mm(plot_id, past_utc, seed_rh)
                    cur.execute(
                        '''INSERT INTO iot_sensor_readings
                           (device_uid, plot_id, metric, value, topic, source, observed_at, created_at)
                           VALUES (%s,%s,'rainfall',%s,'simulated','simulated_from_rh',%s,UTC_TIMESTAMP(6))
                           ON DUPLICATE KEY UPDATE value=VALUES(value)''',
                        (uid, plot_id, past_val, past_hour),
                    )

        if metric == 'soil_ph':
            slot_dt = obs_naive.replace(minute=(obs_naive.minute // 5) * 5, second=0, microsecond=0)
            val = simulate_soil_ph(plot_id, obs_utc)
        else:
            slot_dt = obs_naive.replace(minute=0, second=0, microsecond=0)
            val = simulate_rainfall_mm(plot_id, obs_utc, rh)

        cur.execute(
            '''INSERT INTO iot_sensor_readings
               (device_uid, plot_id, metric, value, topic, source, observed_at, created_at)
               VALUES (%s,%s,%s,%s,'simulated','simulated_from_rh',%s,UTC_TIMESTAMP(6))
               ON DUPLICATE KEY UPDATE value=VALUES(value)''',
            (uid, plot_id, metric, val, slot_dt),
        )
        cur.execute(
            """UPDATE iot_devices
               SET status = 'online', last_seen_at = UTC_TIMESTAMP()
               WHERE device_id=%s AND status IN ('online', 'offline')""",
            (dev['device_id'],),
        )
        synced[(plot_id, metric)] = {'value': val, 'is_simulated': True, 'device_uid': uid}

    return synced


def query_plot_sensor_devices(cur, *, plot_ids, online_seconds=60):
    """Return registered sensor devices on `plot_ids` with connection state and latest values."""
    scoped = [p for p in (plot_ids or ()) if p]
    if not scoped:
        return []
    marks = ','.join(['%s'] * len(scoped))
    cur.execute(
        f'''SELECT d.external_id id, d.device_uid, d.device_code, d.device_name,
                   d.sensor_type, d.status, d.source, d.last_seen_at,
                   f.external_id plot_id,
                   TIMESTAMPDIFF(SECOND, d.last_seen_at, UTC_TIMESTAMP()) age_seconds
            FROM iot_devices d
            JOIN farm_fields f ON f.field_id = d.field_id
            WHERE f.external_id IN ({marks})
              AND d.sensor_type IS NOT NULL
              AND d.status <> 'inactive'
            ORDER BY d.device_id ASC''',
        tuple(scoped),
    )
    rows = cur.fetchall()
    result = []
    threshold = max(15, int(online_seconds))
    for row in rows:
        metric = row['sensor_type']
        uid = row['device_uid']
        age = row.get('age_seconds')
        online = (
            row['status'] == 'online'
            and age is not None
            and int(age) <= threshold
        )
        is_simulated = row['source'] in ('mock', 'synthetic') or metric in ('soil_ph', 'rainfall')
        last_value = None
        observed_at = None
        if metric in ('soil_ph', 'rainfall'):
            cur.execute(
                '''SELECT value, observed_at, source FROM iot_sensor_readings
                   WHERE device_uid=%s AND plot_id=%s AND metric=%s
                   ORDER BY observed_at DESC LIMIT 1''',
                (uid, row['plot_id'], metric),
            )
            last = cur.fetchone()
            if last is not None:
                observed_at = _iso_utc(last['observed_at'])
                is_simulated = is_simulated or (last.get('source') in _SIMULATED_SOURCES)
                if metric == 'rainfall':
                    cur.execute(
                        '''SELECT SUM(value) total FROM iot_sensor_readings
                           WHERE device_uid=%s AND plot_id=%s AND metric='rainfall'
                             AND observed_at >= UTC_TIMESTAMP() - INTERVAL 24 HOUR''',
                        (uid, row['plot_id']),
                    )
                    sum_row = cur.fetchone()
                    total = sum_row['total'] if sum_row else None
                    last_value = round(float(total if total is not None else last['value']), 1)
                else:
                    last_value = round(float(last['value']), 1)
        result.append({
            'id': row['id'],
            'device_uid': uid,
            'device_code': row['device_code'],
            'device_name': row['device_name'],
            'plot_id': row['plot_id'],
            'sensor_type': metric,
            'status': row['status'],
            'source': row['source'],
            'is_simulated': bool(is_simulated),
            'online': bool(online),
            'last_value': last_value,
            'observed_at': observed_at or _iso_utc(row['last_seen_at']),
        })
    return result


