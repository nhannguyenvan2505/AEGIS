"""Unit and API tests for combined simulated rainfall + air humidity alerts and hourly/72h risk scoring."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import os
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import create_app  # noqa: E402
from app.esp32_hourly_forecast import (  # noqa: E402
    aggregate_esp32_hourly,
    assess_hourly_disease_risk,
    attach_simulated_rainfall,
)
from app.iot_alerts import raise_rainfall_humidity_alerts, raise_reading_alerts  # noqa: E402
from app.iot_mqtt import evaluate_microclimate, save_esp32_reading  # noqa: E402
from app.simulated_rainfall import (  # noqa: E402
    RAINFALL_MAX_MM,
    SOIL_PH_MAX,
    SOIL_PH_MIN,
    evaluate_rainfall_humidity_alert,
    query_plot_sensor_devices,
    simulate_rainfall_mm,
    simulate_soil_ph,
    sync_simulated_plot_sensors,
)


class _FakeAlertCursor:
    """Minimal in-memory MySQL cursor stub for testing iot_alerts transactions."""

    def __init__(self, plot_id='plot-uuid-1'):
        self.plot_id = plot_id
        self.alerts = []
        self.pushes = []
        self.lastrowid = 0
        self._result = []

    def execute(self, sql, params=()):
        norm = ' '.join(sql.split())
        if 'FROM alert_thresholds' in norm:
            self._result = []
        elif 'SELECT field_id, user_id FROM farm_fields' in norm:
            self._result = [{'field_id': 10, 'user_id': 99}]
        elif 'SELECT alert_id FROM alerts WHERE field_id=%s AND source_key=%s' in norm:
            field_id, source_key, _ = params
            found = [a for a in self.alerts if a['field_id'] == field_id and a['source_key'] == source_key]
            self._result = [{'alert_id': found[0]['alert_id']}] if found else []
        elif 'INSERT INTO alerts' in norm:
            self.lastrowid += 1
            field_id, device_id, severity, title, message, source_key = params
            self.alerts.append({
                'alert_id': self.lastrowid,
                'field_id': field_id,
                'device_id': device_id,
                'severity': severity,
                'title': title,
                'message': message,
                'source_key': source_key,
            })
            self._result = []
        elif 'INSERT INTO notifications' in norm or 'push' in norm.lower():
            self.pushes.append(params)
            self._result = []
        else:
            self._result = []

    def fetchone(self):
        return self._result[0] if self._result else None

    def fetchall(self):
        return list(self._result)


class SimulatedRainfallHumidityTests(unittest.TestCase):
    def test_dry_air_never_simulates_rain_and_humid_hours_are_deterministic(self):
        self.assertEqual(simulate_rainfall_mm('plot-1', '2026-12-14T08:15:00Z', 65.0), 0.0)
        self.assertEqual(simulate_rainfall_mm('plot-1', '2026-12-14T08:15:00Z', 77.9), 0.0)

        samples = [
            simulate_rainfall_mm('plot-1', f'2026-12-14T{hour:02d}:10:00Z', 94.0)
            for hour in range(24)
        ]
        self.assertTrue(any(mm >= 2.5 for mm in samples))
        self.assertTrue(all(0.0 <= mm <= RAINFALL_MAX_MM for mm in samples))
        # Same plot + same hour bucket must return identical simulated rainfall
        self.assertEqual(
            simulate_rainfall_mm('plot-1', '2026-12-14T05:05:00Z', 92.0),
            simulate_rainfall_mm('plot-1', '2026-12-14T05:55:00Z', 92.0),
        )

    def test_agronomic_rain_humidity_alert_rules(self):
        blast = evaluate_rainfall_humidity_alert(24.0, 90.0, 4.2, is_simulated=True)
        self.assertIsNotNone(blast)
        self.assertEqual((blast['disease'], blast['severity'], blast['source_key']),
                         ('rice_blast', 'high', 'esp32_rain:rice_blast'))
        self.assertIn('Lượng mưa mô phỏng 4.2 mm', blast['message'])

        sheath = evaluate_rainfall_humidity_alert(30.5, 92.0, 6.0, is_simulated=True)
        self.assertIsNotNone(sheath)
        self.assertEqual((sheath['disease'], sheath['severity'], sheath['source_key']),
                         ('sheath_blight', 'warning', 'esp32_rain:sheath_blight'))

        brown = evaluate_rainfall_humidity_alert(28.5, 82.0, 3.5, is_simulated=False)
        self.assertIsNotNone(brown)
        self.assertEqual((brown['disease'], brown['severity']), ('brown_spot', 'warning'))
        self.assertIn('Lượng mưa đo được 3.5 mm', brown['message'])

        # Negligible rain or low humidity returns None
        self.assertIsNone(evaluate_rainfall_humidity_alert(24.0, 90.0, 1.2))
        self.assertIsNone(evaluate_rainfall_humidity_alert(24.0, 70.0, 8.0))

    def test_hourly_risk_adds_rain_humidity_bonus_and_respects_sensor_override(self):
        end = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)
        readings = [
            {'temperature': 25.0, 'humidity': 89.0, 'observed_at': (end - timedelta(hours=8 - i, minutes=-10)).isoformat()}
            for i in range(8)
        ]
        base_hourly = aggregate_esp32_hourly(readings, end_at=end, window_hours=24)
        base_risk = assess_hourly_disease_risk(base_hourly)
        self.assertNotIn('rainfall_summary', base_risk)

        sensor_override = {(end - timedelta(hours=8 - i)).isoformat(): 5.0 for i in range(4)}
        enriched = attach_simulated_rainfall(base_hourly, plot_id='plot-rain', sensor_rainfall=sensor_override)
        rain_risk = assess_hourly_disease_risk(enriched)
        self.assertIn('rainfall_summary', rain_risk)
        self.assertGreaterEqual(
            rain_risk['diseases']['rice_blast']['risk_score'],
            base_risk['diseases']['rice_blast']['risk_score'],
        )
        self.assertGreaterEqual(rain_risk['diseases']['rice_blast']['rain_humid_hours'], 4)
        self.assertTrue(any('ẩm cao' in r for r in rain_risk['diseases']['rice_blast']['reasons']))

    def test_reading_and_sensor_rainfall_alerts_preserve_single_row_and_cooldown(self):
        cur = _FakeAlertCursor()
        now = datetime.now(timezone.utc)
        obs = now.isoformat(timespec='seconds')
        micro = evaluate_microclimate(24.0, 91.0)
        ids = raise_reading_alerts(
            cur,
            plot_id='plot-uuid-1',
            device_id=1,
            alert=micro,
            reading={'temperature': 24.0, 'humidity': 91.0, 'rainfall': 5.5, 'rainfall_simulated': True, 'observed_at': obs},
            now=now,
        )
        self.assertEqual(len(ids), 1)
        self.assertEqual(cur.alerts[0]['source_key'], 'esp32:rice_blast')
        self.assertIn('Lượng mưa mô phỏng 5.5 mm', cur.alerts[0]['message'])

        # Standalone rainfall sensor alert + 24h cooldown deduplication
        cur2 = _FakeAlertCursor()
        first = raise_rainfall_humidity_alerts(
            cur2, plot_id='plot-uuid-1', device_id=2, temperature=30.0, humidity=91.0,
            rainfall_mm=6.5, observed_at=obs, is_simulated=False, now=now,
        )
        second = raise_rainfall_humidity_alerts(
            cur2, plot_id='plot-uuid-1', device_id=2, temperature=30.0, humidity=92.0,
            rainfall_mm=7.0, observed_at=obs, is_simulated=False, now=now,
        )
        self.assertEqual(len(first), 1)
        self.assertEqual(second, [])
        self.assertEqual(cur2.alerts[0]['source_key'], 'esp32_rain:sheath_blight')


class SimulatedRainfallApiTests(unittest.TestCase):
    def setUp(self):
        self._prev_mqtt = os.environ.get('AEGIS_MQTT_ENABLED')
        os.environ['AEGIS_MQTT_ENABLED'] = '0'
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.app = create_app({'TESTING': True, 'DATABASE_PATH': root / 'test.db', 'UPLOAD_DIR': root / 'uploads'})
        self.client = self.app.test_client()

    def tearDown(self):
        self.temp.cleanup()
        if self._prev_mqtt is None:
            os.environ.pop('AEGIS_MQTT_ENABLED', None)
        else:
            os.environ['AEGIS_MQTT_ENABLED'] = self._prev_mqtt

    def test_hourly_forecast_and_72h_projection_include_simulated_rainfall(self):
        self.client.post('/api/auth/register', json={'email': 'rain@example.test', 'password': 'Password-123456!'})
        token = self.client.post('/api/auth/login', json={'email': 'rain@example.test', 'password': 'Password-123456!'}).get_json()['access_token']
        headers = {'Authorization': 'Bearer ' + token}
        farm = self.client.post('/api/farm/farms', headers=headers, json={'name': 'Farm Rain', 'address': 'Đà Nẵng'}).get_json()['item']
        plot = self.client.post(f"/api/farm/farms/{farm['id']}/plots", headers=headers, json={'name': 'Ruộng Mưa'}).get_json()['item']

        end = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        for i in range(96):
            ts = (end - timedelta(hours=96 - i, minutes=-15)).isoformat()
            save_esp32_reading(
                self.app.config,
                {'device_uid': 'ESP32-RAIN-01', 'plot_id': plot['id'], 'temperature': 25.0, 'humidity': 92.0, 'observed_at': ts},
                trust_plot_id=True,
            )

        hourly = self.client.get(f"/api/iot/hourly-forecast?plot_id={plot['id']}&hours=24", headers=headers).get_json()
        self.assertEqual(hourly['status'], 'forecast_ready')
        self.assertIn('rainfall_summary', hourly)
        self.assertEqual(hourly['rainfall_summary']['source'], 'simulated_from_humidity')

        proj = self.client.get(f"/api/iot/hourly-projection?plot_id={plot['id']}", headers=headers).get_json()
        self.assertEqual(proj['status'], 'forecast_ready')
        self.assertIn('simulated_rainfall_mm', proj['projected_series'][0])
        self.assertIn('rainfall_summary', proj)


class _FakeSensorSyncCursor:
    """In-memory MySQL cursor stub for testing companion soil_ph and rainfall device sync."""

    def __init__(self, plot_id='plot-demo-1'):
        self.plot_id = plot_id
        self.devices = [
            {
                'device_id': 1,
                'external_id': 'dev-ph-1',
                'device_uid': 'PH-SE21',
                'device_code': 'ES-21',
                'device_name': 'cảm biến ph',
                'sensor_type': 'soil_ph',
                'status': 'offline',
                'source': 'synthetic',
                'last_seen_at': None,
                'plot_id': plot_id,
            },
            {
                'device_id': 2,
                'external_id': 'dev-rain-1',
                'device_uid': 'LM-21',
                'device_code': 'LM-21',
                'device_name': 'cảm biến lượng mưa',
                'sensor_type': 'rainfall',
                'status': 'offline',
                'source': 'field',
                'last_seen_at': None,
                'plot_id': plot_id,
            },
        ]
        self.sensor_readings = {}
        self._rows = []

    def execute(self, sql, params=()):
        norm = ' '.join(sql.split())
        if "FROM iot_devices d JOIN farm_fields f" in norm and "d.sensor_type IN ('soil_ph', 'rainfall')" in norm:
            scoped = set(params) if params else None
            self._rows = [dict(d) for d in self.devices if scoped is None or d['plot_id'] in scoped]
        elif 'AND source NOT IN' in norm:
            self._rows = []
        elif 'SELECT humidity FROM esp32_telemetry_readings' in norm:
            self._rows = [{'humidity': 88.0}]
        elif 'SELECT 1 x FROM iot_sensor_readings WHERE device_uid=%s AND plot_id=%s AND metric=%s LIMIT 1' in norm:
            uid, plot_id, metric = params
            has = any(
                k[0] == uid and k[1] == metric and v['plot_id'] == plot_id
                for k, v in self.sensor_readings.items()
            )
            self._rows = [{'x': 1}] if has else []
        elif 'INSERT INTO iot_sensor_readings' in norm:
            if "'soil_ph'" in norm:
                uid, plot_id, val, slot = params
                metric = 'soil_ph'
            elif "'rainfall'" in norm:
                uid, plot_id, val, slot = params
                metric = 'rainfall'
            else:
                uid, plot_id, metric, val, slot = params
            self.sensor_readings[(uid, metric, slot)] = {
                'device_uid': uid,
                'plot_id': plot_id,
                'metric': metric,
                'value': float(val),
                'observed_at': slot,
                'source': 'simulated_from_rh',
            }
            self._rows = []
        elif "UPDATE iot_devices SET status = 'online'" in norm:
            (dev_id,) = params
            now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
            for d in self.devices:
                if d['device_id'] == dev_id:
                    d['status'] = 'online'
                    d['last_seen_at'] = now_utc
            self._rows = []
        elif 'TIMESTAMPDIFF(SECOND, d.last_seen_at, UTC_TIMESTAMP()) age_seconds' in norm:
            scoped = set(params) if params else None
            out = []
            for d in self.devices:
                if scoped is not None and d['plot_id'] not in scoped:
                    continue
                row = dict(d, id=d['external_id'])
                row['age_seconds'] = 0 if d['last_seen_at'] is not None else None
                out.append(row)
            self._rows = out
        elif 'SELECT value, observed_at, source FROM iot_sensor_readings' in norm:
            uid, plot_id, metric = params
            matching = [
                v for (u, m, _), v in self.sensor_readings.items()
                if u == uid and m == metric and v['plot_id'] == plot_id
            ]
            matching.sort(key=lambda r: r['observed_at'], reverse=True)
            self._rows = [matching[0]] if matching else []
        elif 'SELECT SUM(value) total FROM iot_sensor_readings' in norm:
            uid, plot_id = params
            total = sum(
                v['value'] for (u, m, _), v in self.sensor_readings.items()
                if u == uid and m == 'rainfall' and v['plot_id'] == plot_id
            )
            self._rows = [{'total': total}]
        else:
            self._rows = []

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)


class CompanionSimulatedDevicesTests(unittest.TestCase):
    def test_simulate_soil_ph_stays_within_agronomic_range(self):
        for i in range(48):
            ts = datetime(2026, 12, 14, i % 24, (i * 5) % 60, tzinfo=timezone.utc)
            ph = simulate_soil_ph(f'plot-{i % 5}', ts)
            self.assertGreaterEqual(ph, SOIL_PH_MIN)
            self.assertLessEqual(ph, SOIL_PH_MAX)

    def test_sync_populates_readings_and_marks_registered_soil_ph_and_rainfall_online(self):
        cur = _FakeSensorSyncCursor('plot-aegis-demo-1')
        synced = sync_simulated_plot_sensors(
            cur,
            plot_ids=['plot-aegis-demo-1'],
            humidity_pct=90.0,
            observed_at='2026-12-14T18:30:00Z',
        )
        self.assertIn(('plot-aegis-demo-1', 'soil_ph'), synced)
        self.assertIn(('plot-aegis-demo-1', 'rainfall'), synced)

        devices = query_plot_sensor_devices(cur, plot_ids=['plot-aegis-demo-1'])
        by_type = {d['sensor_type']: d for d in devices}
        self.assertTrue(by_type['soil_ph']['online'])
        self.assertTrue(by_type['soil_ph']['is_simulated'])
        self.assertIsNotNone(by_type['soil_ph']['last_value'])

        self.assertTrue(by_type['rainfall']['online'])
        self.assertTrue(by_type['rainfall']['is_simulated'])
        self.assertIsNotNone(by_type['rainfall']['last_value'])

        # Plot without configured soil_ph / rainfall devices must not receive another plot's devices
        other_synced = sync_simulated_plot_sensors(
            cur,
            plot_ids=['plot-unconfigured-2'],
            humidity_pct=90.0,
            observed_at='2026-12-14T18:30:00Z',
        )
        self.assertEqual(other_synced, {})
        self.assertEqual(query_plot_sensor_devices(cur, plot_ids=['plot-unconfigured-2']), [])


if __name__ == '__main__':
    unittest.main()

