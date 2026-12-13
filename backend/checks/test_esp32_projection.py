"""Tests for the 72-hour projection from ESP32 history: method, honesty of the data it uses, API and back-test."""
import math
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import create_app  # noqa: E402
from app.esp32_projection import (  # noqa: E402
    ANOMALY_DECAY_HOURS, MIN_HISTORY_HOURS, backtest_projection, evaluate_projection_record,
    hourly_means_from_readings, project_esp32_readings, projection_record, summarize_evaluations,
)
from app.iot_mqtt import query_projection_history, save_esp32_reading  # noqa: E402

ORIGIN = datetime(2026, 12, 10, 0, 0, tzinfo=timezone.utc)


def daily_cycle(hour, temp_base=26.0, temp_amp=4.0, rh_base=80.0, rh_amp=12.0):
    angle = 2 * math.pi * (hour - 14) / 24
    return temp_base + temp_amp * math.cos(angle), rh_base - rh_amp * math.cos(angle)


def readings(start, hours, *, shift=lambda moment: (0.0, 0.0), per_hour=2, skip=lambda moment: False, cycle=daily_cycle):
    rows = []
    for index in range(hours):
        moment = start + timedelta(hours=index)
        if skip(moment):
            continue
        temp, rh = cycle(moment.hour)
        d_temp, d_rh = shift(moment)
        for minute in (10, 40)[:per_hour]:
            rows.append({'temperature': temp + d_temp, 'humidity': rh + d_rh,
                         'observed_at': (moment + timedelta(minutes=minute)).isoformat()})
    return rows


class ProjectionMethodTests(unittest.TestCase):
    def test_pure_daily_cycle_is_reproduced_for_72_hours(self):
        history = readings(ORIGIN - timedelta(hours=96), 96)
        result = project_esp32_readings(history, end_at=ORIGIN)
        self.assertEqual(result['status'], 'forecast_ready')
        self.assertEqual(len(result['projected_series']), 72)
        for item in result['projected_series']:
            start = datetime.fromisoformat(item['start_at'])
            temp, rh = daily_cycle(start.hour)
            self.assertAlmostEqual(item['temperature_c'], temp, delta=0.02)
            self.assertAlmostEqual(item['humidity_pct'], rh, delta=0.02)

    def test_result_is_labelled_as_unvalidated_projection(self):
        result = project_esp32_readings(readings(ORIGIN - timedelta(hours=96), 96), end_at=ORIGIN)
        self.assertEqual((result['source'], result['is_forecast'], result['is_mock'], result['field_validated']),
                         ('esp32_projection', True, False, False))
        self.assertEqual(result['forecast_window']['hours'], 72)
        self.assertEqual(result['forecast_window']['start'], ORIGIN.isoformat())
        self.assertTrue(result['limitations'])
        self.assertEqual(set(result['diseases']), {'rice_blast', 'sheath_blight', 'brown_spot'})

    def test_projection_uses_nothing_after_the_origin(self):
        before = readings(ORIGIN - timedelta(hours=96), 96)
        with_future = before + readings(ORIGIN, 72, shift=lambda moment: (9.0, 30.0))
        self.assertEqual(project_esp32_readings(before, end_at=ORIGIN),
                         project_esp32_readings(with_future, end_at=ORIGIN))

    def test_recent_deviation_fades_back_to_the_daily_cycle(self):
        warm = lambda moment: (5.0, 0.0) if moment >= ORIGIN - timedelta(hours=6) else (0.0, 0.0)  # noqa: E731
        result = project_esp32_readings(readings(ORIGIN - timedelta(hours=96), 96, shift=warm), end_at=ORIGIN)
        series = result['projected_series']
        first, last = series[0], series[-1]
        profile_first = daily_cycle(datetime.fromisoformat(first['start_at']).hour)[0]
        profile_last = daily_cycle(datetime.fromisoformat(last['start_at']).hour)[0]
        self.assertAlmostEqual(first['temperature_c'] - profile_first, 5.0 * math.exp(-1 / ANOMALY_DECAY_HOURS), delta=0.15)
        self.assertAlmostEqual(last['temperature_c'] - profile_last, 5.0 * math.exp(-72 / ANOMALY_DECAY_HOURS), delta=0.15)
        self.assertEqual(result['basis']['anomaly_temperature_c'], 5.0)

    def test_projected_humidity_stays_within_physical_range(self):
        humid = lambda moment: (0.0, 40.0) if moment >= ORIGIN - timedelta(hours=6) else (0.0, 0.0)  # noqa: E731
        result = project_esp32_readings(readings(ORIGIN - timedelta(hours=96), 96, shift=humid), end_at=ORIGIN)
        self.assertTrue(all(0.0 <= item['humidity_pct'] <= 100.0 for item in result['projected_series']))

    def test_not_enough_history_gives_insufficient_data_never_low_risk(self):
        result = project_esp32_readings(readings(ORIGIN - timedelta(hours=20), 20), end_at=ORIGIN)
        self.assertEqual((result['status'], result['reason'], result['diseases'], result['projected_series']),
                         ('insufficient_data', 'history_too_short', {}, []))
        self.assertIn(str(MIN_HISTORY_HOURS), result['message'])

    def test_missing_hours_of_the_day_are_not_filled_in(self):
        no_night = lambda moment: moment.hour in (0, 1, 2, 3)  # noqa: E731
        result = project_esp32_readings(readings(ORIGIN - timedelta(hours=96), 96, skip=no_night), end_at=ORIGIN)
        self.assertEqual((result['status'], result['reason']), ('insufficient_data', 'daily_cycle_incomplete'))

    def test_old_readings_do_not_produce_a_projection(self):
        result = project_esp32_readings(readings(ORIGIN - timedelta(hours=106), 96), end_at=ORIGIN)
        self.assertEqual((result['status'], result['reason']), ('insufficient_data', 'stale_data'))

    def test_history_window_is_bounded(self):
        for bad in (MIN_HISTORY_HOURS - 1, 169):
            with self.assertRaises(ValueError):
                project_esp32_readings([], end_at=ORIGIN, history_hours=bad)
        with self.assertRaises(ValueError):
            project_esp32_readings([], end_at=ORIGIN, horizon_hours=73)

    def test_cool_humid_plot_projects_a_high_blast_risk(self):
        wet_cycle = lambda hour: (24.5, 93.0)  # noqa: E731
        result = project_esp32_readings(readings(ORIGIN - timedelta(hours=96), 96, cycle=wet_cycle), end_at=ORIGIN)
        blast = result['diseases']['rice_blast']
        self.assertIn(blast['risk_level'], ('high', 'critical'))
        self.assertEqual(blast['max_consecutive_hours'], 72)

    def test_dry_plot_projects_a_low_risk(self):
        dry_cycle = lambda hour: (33.0, 55.0)  # noqa: E731
        result = project_esp32_readings(readings(ORIGIN - timedelta(hours=96), 96, cycle=dry_cycle), end_at=ORIGIN)
        self.assertTrue(all(item['risk_level'] == 'low' for item in result['diseases'].values()))


class BacktestTests(unittest.TestCase):
    def setUp(self):
        self.start = ORIGIN - timedelta(hours=24 * 14)
        # A repeating daily cycle, plus a weather change on day 9 that the history cannot know about.
        change = lambda moment: (-6.0, 15.0) if timedelta(days=9) <= moment - self.start < timedelta(days=11) else (0.0, 0.0)  # noqa: E731
        self.series = readings(self.start, 24 * 14, shift=change)

    def test_empty_history_reports_no_data(self):
        self.assertEqual(backtest_projection([])['status'], 'no_data')

    def test_hourly_means_drop_invalid_values(self):
        means = hourly_means_from_readings([
            {'temperature': 25, 'humidity': 80, 'observed_at': '2026-12-01T01:10:00Z'},
            {'temperature': 27, 'humidity': 90, 'observed_at': '2026-12-01T01:50:00Z'},
            {'temperature': 999, 'humidity': 80, 'observed_at': '2026-12-01T02:10:00Z'},
            {'temperature': 'x', 'humidity': 80, 'observed_at': '2026-12-01T03:10:00Z'},
        ])
        self.assertEqual(means, {datetime(2026, 12, 1, 1, tzinfo=timezone.utc): (26.0, 85.0)})

    def test_backtest_beats_keeping_the_last_value_on_a_daily_cycle(self):
        steady = readings(self.start, 24 * 14)
        result = backtest_projection(steady)
        self.assertEqual(result['status'], 'ok')
        self.assertGreater(result['origins'], 20)
        self.assertEqual(set(result['weather_error']), {'1-6h', '7-24h', '25-48h', '49-72h'})
        for bucket, values in result['weather_error'].items():
            self.assertLess(values['temperature_mae_c']['projection'], 0.05, bucket)
        far = result['weather_error']['25-48h']['temperature_mae_c']
        self.assertLess(far['projection'], far['last_value_stays'])

    def test_a_weather_change_the_history_cannot_know_raises_the_error(self):
        steady = backtest_projection(readings(self.start, 24 * 14))
        changed = backtest_projection(self.series)
        self.assertGreater(changed['weather_error']['25-48h']['temperature_mae_c']['projection'],
                           steady['weather_error']['25-48h']['temperature_mae_c']['projection'])

    def test_backtest_never_peeks_at_later_readings(self):
        # Every projection the back-test issues may see only hours that end before its origin.
        from app import esp32_projection
        seen = []
        original = esp32_projection._project_from_means

        def spy(means, origin, horizon_hours):
            seen.append((max(means), origin))
            return original(means, origin, horizon_hours)

        esp32_projection._project_from_means = spy
        try:
            result = backtest_projection(self.series, step_hours=12)
        finally:
            esp32_projection._project_from_means = original
        self.assertGreater(len(seen), 5)
        self.assertEqual(result['origins'] + result['origins_skipped'], len(seen))
        for newest, origin in seen:
            self.assertLess(newest, origin)

    def test_risk_agreement_counts_are_consistent(self):
        result = backtest_projection(self.series, step_hours=12)
        for disease, tally in result['risk_agreement'].items():
            for name in ('projection', 'past_repeat'):
                cell = tally[name]
                self.assertEqual(cell['tp'] + cell['fp'] + cell['fn'] + cell['tn'], tally['origins'], (disease, name))
                self.assertLessEqual(cell['exact'], cell['within_one'])
                self.assertLessEqual(cell['within_one'], tally['origins'])
        self.assertIn('không phải với bệnh', result['notes'])


class KeptProjectionTests(unittest.TestCase):
    def setUp(self):
        self.record = projection_record(project_esp32_readings(readings(ORIGIN - timedelta(hours=96), 96), end_at=ORIGIN))

    def later(self, hours, *, shift=lambda moment: (0.0, 0.0), skip=lambda moment: False):
        return hourly_means_from_readings(readings(ORIGIN, hours, shift=shift, skip=skip))

    def test_only_a_ready_projection_is_kept(self):
        self.assertIsNone(projection_record(project_esp32_readings([], end_at=ORIGIN)))
        self.assertEqual(self.record['issued_at'], ORIGIN.isoformat())
        self.assertEqual(len(self.record['series']), 72)
        self.assertEqual(set(self.record['risk']), {'rice_blast', 'sheath_blight', 'brown_spot'})

    def test_nothing_is_checked_before_an_hour_has_passed(self):
        result = evaluate_projection_record(self.record, self.later(72), now=ORIGIN + timedelta(minutes=30))
        self.assertEqual((result['status'], result['hours_passed'], result['hours_observed'], result['weather_error']),
                         ('pending', 0, 0, {}))

    def test_partial_check_counts_only_hours_that_have_passed(self):
        result = evaluate_projection_record(self.record, self.later(72), now=ORIGIN + timedelta(hours=10, minutes=30))
        self.assertEqual((result['status'], result['hours_passed'], result['hours_observed']), ('partial', 10, 10))
        self.assertEqual(sum(item['pairs'] for item in result['weather_error'].values()), 10)
        self.assertIsNone(result['risk_check'])

    def test_complete_check_with_matching_weather_has_no_error_and_matching_risk(self):
        result = evaluate_projection_record(self.record, self.later(72), now=ORIGIN + timedelta(hours=73))
        self.assertEqual((result['status'], result['hours_passed'], result['hours_observed']), ('complete', 72, 72))
        for item in result['weather_error'].values():
            self.assertLess(item['temperature_mae_c']['projection'], 0.02)
            self.assertGreater(item['temperature_mae_c']['last_value_stays'],
                               item['temperature_mae_c']['projection'] + 0.5)
        self.assertTrue(all(item['exact'] for item in result['risk_check'].values()))

    def test_missing_hours_are_not_filled_in(self):
        gaps = lambda moment: moment.hour < 12  # noqa: E731
        result = evaluate_projection_record(self.record, self.later(72, skip=gaps), now=ORIGIN + timedelta(hours=80))
        self.assertEqual(result['hours_observed'], 36)
        self.assertEqual(sum(item['pairs'] for item in result['weather_error'].values()), 36)

    def test_too_few_readings_give_no_risk_check(self):
        sparse = lambda moment: moment.hour % 2 == 0  # noqa: E731
        result = evaluate_projection_record(self.record, self.later(72, skip=sparse), now=ORIGIN + timedelta(hours=80))
        self.assertEqual(result['status'], 'complete')
        self.assertIsNone(result['risk_check'])
        self.assertIn('Quá ít', result['risk_check_note'])

    def test_a_different_real_weather_shows_as_error(self):
        drier = lambda moment: (-3.0, -25.0)  # noqa: E731
        result = evaluate_projection_record(self.record, self.later(72, shift=drier), now=ORIGIN + timedelta(hours=80))
        self.assertGreater(result['weather_error']['1-6h']['humidity_mae_pct']['projection'], 10.0)

    def test_summary_pools_checks_by_pairs(self):
        first = evaluate_projection_record(self.record, self.later(72), now=ORIGIN + timedelta(hours=80))
        second = evaluate_projection_record(self.record, self.later(72), now=ORIGIN + timedelta(hours=10))
        summary = summarize_evaluations([first, second])
        self.assertEqual(summary['records'], 2)
        self.assertEqual(summary['by_status'], {'pending': 0, 'partial': 1, 'complete': 1})
        self.assertEqual(summary['weather_error']['1-6h']['pairs'], 12)
        self.assertEqual(summary['risk_agreement']['rice_blast'], {'projections_checked': 1, 'exact': 1})
        self.assertEqual(summarize_evaluations([])['records'], 0)


class ProjectionApiTests(unittest.TestCase):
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

    def _headers(self, email):
        self.client.post('/api/auth/register', json={'email': email, 'password': 'Password-123456!'})
        token = self.client.post('/api/auth/login', json={'email': email, 'password': 'Password-123456!'})
        return {'Authorization': 'Bearer ' + token.get_json()['access_token']}

    def _plot(self, headers):
        farm = self.client.post('/api/farm/farms', headers=headers, json={'name': 'Farm', 'address': 'Đà Nẵng'}).get_json()['item']
        return self.client.post(f"/api/farm/farms/{farm['id']}/plots", headers=headers, json={'name': 'Ruộng'}).get_json()['item']

    def test_projection_route_needs_login_and_owner(self):
        owner, other = self._headers('owner@example.test'), self._headers('other@example.test')
        plot = self._plot(owner)
        self.assertEqual(self.client.get('/api/iot/hourly-projection').status_code, 401)
        self.assertEqual(self.client.get(f"/api/iot/hourly-projection?plot_id={plot['id']}", headers=other).status_code, 404)
        self.assertEqual(self.client.get('/api/iot/hourly-projection?plot_id=not-a-uuid', headers=owner).status_code, 400)
        for bad in ('abc', '10', '500'):
            response = self.client.get(f"/api/iot/hourly-projection?plot_id={plot['id']}&history_hours={bad}", headers=owner)
            self.assertEqual(response.status_code, 400, bad)

    def test_plot_without_readings_reports_insufficient_data(self):
        owner = self._headers('owner@example.test')
        plot = self._plot(owner)
        data = self.client.get(f"/api/iot/hourly-projection?plot_id={plot['id']}", headers=owner).get_json()
        self.assertEqual((data['status'], data['diseases'], data['is_forecast']), ('insufficient_data', {}, True))

    def test_projection_from_stored_readings(self):
        owner = self._headers('owner@example.test')
        plot = self._plot(owner)
        end = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        for row in readings(end - timedelta(hours=96), 96, per_hour=1):
            saved = save_esp32_reading(self.app.config, dict(row, plot_id=plot['id'], device_uid='ESP32-PROJ'),
                                       trust_plot_id=True)
            self.assertIn('alert', saved)
        data = self.client.get(f"/api/iot/hourly-projection?plot_id={plot['id']}", headers=owner).get_json()
        self.assertEqual(data['status'], 'forecast_ready')
        self.assertEqual(len(data['projected_series']), 72)
        self.assertEqual(data['source'], 'esp32_projection')
        # The past-hours assessment keeps working beside it.
        past = self.client.get(f"/api/iot/hourly-forecast?plot_id={plot['id']}", headers=owner).get_json()
        self.assertEqual(past['source'], 'esp32_hourly')

    def test_projection_is_kept_once_per_plot_and_hour_and_checked_later(self):
        owner = self._headers('owner@example.test')
        plot = self._plot(owner)
        end = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        for row in readings(end - timedelta(hours=96), 96, per_hour=1):
            save_esp32_reading(self.app.config, dict(row, plot_id=plot['id'], device_uid='ESP32-KEEP'),
                               trust_plot_id=True)
        url = f"/api/iot/hourly-projection?plot_id={plot['id']}"
        self.assertEqual(self.client.get(url, headers=owner).status_code, 200)
        self.assertEqual(self.client.get(url, headers=owner).status_code, 200)
        history = self.client.get(f"/api/iot/projection-history?plot_id={plot['id']}", headers=owner).get_json()
        self.assertEqual(history['summary']['records'], 1)
        self.assertEqual(history['items'][0]['status'], 'pending')
        self.assertFalse(history['field_validated'])
        # Not asking for one plot keeps nothing.
        self.client.get('/api/iot/hourly-projection', headers=owner)
        again = self.client.get(f"/api/iot/projection-history?plot_id={plot['id']}", headers=owner).get_json()
        self.assertEqual(again['summary']['records'], 1)

    def test_history_checks_a_kept_projection_against_later_readings_and_stores_the_result(self):
        owner = self._headers('owner@example.test')
        plot = self._plot(owner)
        issued = (datetime.now(timezone.utc) - timedelta(hours=80)).replace(minute=0, second=0, microsecond=0)
        for row in readings(issued - timedelta(hours=96), 96 + 80, per_hour=1):
            save_esp32_reading(self.app.config, dict(row, plot_id=plot['id'], device_uid='ESP32-LATER'),
                               trust_plot_id=True)
        record = projection_record(project_esp32_readings(
            [row for row in readings(issued - timedelta(hours=96), 96, per_hour=1)], end_at=issued))
        from app.iot_mqtt import save_projection_record
        self.assertTrue(save_projection_record(self.app.config, plot['id'], record))
        self.assertFalse(save_projection_record(self.app.config, plot['id'], record))
        history = self.client.get(f"/api/iot/projection-history?plot_id={plot['id']}", headers=owner).get_json()
        self.assertEqual(history['items'][0]['status'], 'complete')
        self.assertEqual(history['summary']['by_status']['complete'], 1)
        self.assertLess(history['summary']['weather_error']['1-6h']['temperature_mae_c']['projection'], 0.05)
        stored = query_projection_history(self.app.config, plot_id=plot['id'])
        self.assertEqual(stored['summary'], history['summary'])

    def test_hourly_tool_keeps_each_recent_plot_once(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools'))
        from issue_esp32_projections import run
        owner = self._headers('owner@example.test')
        full, thin = self._plot(owner), self._plot(owner)
        end = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        for plot, hours in ((full, 96), (thin, 10)):
            for row in readings(end - timedelta(hours=hours), hours, per_hour=1):
                save_esp32_reading(self.app.config, dict(row, plot_id=plot['id'], device_uid='ESP32-' + plot['id'][:6]),
                                   trust_plot_id=True)
        first, second = run(self.app.config), run(self.app.config)
        self.assertEqual((first['plots_seen'], first['kept'], second['kept']), (2, [full['id']], [full['id']]))
        self.assertEqual(first['skipped'], [{'plot_id': thin['id'], 'reason': 'history_too_short'}])
        history = self.client.get(f"/api/iot/projection-history?plot_id={full['id']}", headers=owner).get_json()
        self.assertEqual(history['summary']['records'], 1)
        empty = self.client.get(f"/api/iot/projection-history?plot_id={thin['id']}", headers=owner).get_json()
        self.assertEqual(empty['summary']['records'], 0)

    def test_history_route_needs_login_owner_and_valid_arguments(self):
        owner, other = self._headers('owner@example.test'), self._headers('other@example.test')
        plot = self._plot(owner)
        self.assertEqual(self.client.get(f"/api/iot/projection-history?plot_id={plot['id']}").status_code, 401)
        self.assertEqual(self.client.get(f"/api/iot/projection-history?plot_id={plot['id']}", headers=other).status_code, 404)
        self.assertEqual(self.client.get('/api/iot/projection-history', headers=owner).status_code, 400)
        for bad in ('x', '0', '201'):
            response = self.client.get(f"/api/iot/projection-history?plot_id={plot['id']}&limit={bad}", headers=owner)
            self.assertEqual(response.status_code, 400, bad)


if __name__ == '__main__':
    unittest.main()
