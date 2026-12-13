"""Tests for infection episodes, symptom windows, decay, dry-spell reset and seasonal limits."""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.esp32_hourly_forecast import aggregate_esp32_hourly  # noqa: E402
from app.esp32_infection_risk import (  # noqa: E402
    LOCAL_TZ, PARAMS, assess_infection_risk, find_episodes, level_for, season_for, _slots,
)
from app.esp32_projection import assess_projected_disease_risk, last_hours  # noqa: E402

END = datetime(2026, 12, 13, 0, 0, tzinfo=timezone.utc)   # 07:00 local, Dong Xuan
NEUTRAL = (31.0, 75.0)                                     # favourable to none of the three diseases
FAVOURABLE = (25.0, 93.0)                                  # favourable to blast, sheath blight, brown spot (Dong Xuan)


def build(hours, spans=(), neutral=NEUTRAL, skip=()):
    """Hourly aggregate of `hours` hours ending at END; spans = (hours_before_end_start, length, (t, rh))."""
    rows = []
    for index in range(hours):
        start = END - timedelta(hours=hours - index)
        if index in skip:
            continue
        value = neutral
        for begin, length, reading in spans:
            if begin <= index < begin + length:
                value = reading
        rows.append({'temperature': value[0], 'humidity': value[1],
                     'observed_at': (start + timedelta(minutes=20)).isoformat()})
    return aggregate_esp32_hourly(rows, end_at=END, window_hours=hours)


class InfectionRiskTests(unittest.TestCase):
    def test_too_little_history_says_so_instead_of_low(self):
        result = assess_infection_risk(build(12))
        self.assertEqual((result['status'], result['reason'], result['diseases']), ('insufficient_data', 'history_too_short', {}))

    def test_a_long_enough_wet_spell_is_an_episode_with_a_symptom_window(self):
        # 14 favourable hours ending 24 hours before END (hours 58..71 of 96 -> ends 24 h before)
        hourly = build(96, spans=[(58, 14, FAVOURABLE)])
        result = assess_infection_risk(hourly)
        blast = result['diseases']['rice_blast']
        self.assertEqual((result['status'], result['season']), ('forecast_ready', 'dong_xuan'))
        self.assertEqual(blast['episodes'], 1)
        self.assertIn(blast['risk_level'], ('medium', 'high'))
        episode = blast['top_episodes'][0]
        self.assertEqual(episode['hours'], 14)
        end_day = (END - timedelta(hours=24) - timedelta(seconds=1)).astimezone(LOCAL_TZ).date()
        self.assertEqual(blast['symptom_window'],
                         {'from': (end_day + timedelta(days=4)).isoformat(), 'to': (end_day + timedelta(days=7)).isoformat()})
        self.assertTrue(blast['reasons'][0].startswith('Độ ẩm ≥ 90%'))

    def test_a_spell_shorter_than_the_minimum_does_not_count(self):
        result = assess_infection_risk(build(96, spans=[(58, 9, FAVOURABLE)]))
        blast = result['diseases']['rice_blast']
        self.assertEqual((blast['episodes'], blast['risk_level'], blast['symptom_window']), (0, 'low', None))
        self.assertEqual(blast['reasons'], ['Chưa có đợt đủ điều kiện xâm nhiễm.'])

    def test_a_missing_hour_breaks_the_run(self):
        # 6 + gap + 6 favourable hours never makes the 10 hours blast needs
        hourly = build(96, spans=[(58, 13, FAVOURABLE)], skip=(64,))
        self.assertEqual(assess_infection_risk(hourly)['diseases']['rice_blast']['episodes'], 0)

    def test_the_same_hours_count_in_he_thu_but_not_in_dong_xuan(self):
        # 26 C, 89 % for 9 hours: He Thu blast needs 22-30 C, 88 %, 8 h; Dong Xuan needs 90 %, 10 h
        hourly = build(96, spans=[(58, 9, (26.0, 89.0))])
        self.assertEqual(assess_infection_risk(hourly, season='he_thu')['diseases']['rice_blast']['episodes'], 1)
        self.assertEqual(assess_infection_risk(hourly, season='dong_xuan')['diseases']['rice_blast']['episodes'], 0)

    def test_season_follows_the_local_month(self):
        for month, expected in ((12, 'dong_xuan'), (1, 'dong_xuan'), (4, 'dong_xuan'), (5, 'he_thu'),
                                (9, 'he_thu'), (10, 'dong_xuan'), (11, 'dong_xuan')):
            self.assertEqual(season_for(datetime(2026, month, 15, 5, tzinfo=timezone.utc)), expected, month)
        # 17:30 UTC on 30 April is already 1 May locally
        self.assertEqual(season_for(datetime(2026, 4, 30, 17, 30, tzinfo=timezone.utc)), 'he_thu')

    def test_a_projected_episode_counts_less_than_an_observed_one(self):
        observed = assess_infection_risk(build(96, spans=[(84, 12, FAVOURABLE)]))
        projected_series = [{'start_at': (END + timedelta(hours=k)).isoformat(), 'temperature_c': 25.0,
                             'humidity_pct': 93.0 if k < 12 else 75.0} for k in range(72)]
        projection = {'status': 'forecast_ready', 'projected_series': projected_series}
        from_projection = assess_infection_risk(build(96), projection)
        a, b = observed['diseases']['rice_blast'], from_projection['diseases']['rice_blast']
        self.assertEqual((b['episodes'], b['projected_only_episodes']), (1, 1))
        self.assertGreater(b['score'], 0)
        self.assertLess(b['score'], a['score'] + 0.001)
        self.assertEqual(b['top_episodes'][0]['projected_hours'], 12)

    def test_an_older_episode_weighs_less(self):
        recent = assess_infection_risk(build(168, spans=[(150, 12, FAVOURABLE)]))['diseases']['rice_blast']['score']
        older = assess_infection_risk(build(168, spans=[(40, 12, FAVOURABLE)]))['diseases']['rice_blast']['score']
        self.assertGreater(recent, older)
        self.assertGreater(older, 0)

    def test_three_dry_days_wipe_out_earlier_episodes(self):
        # episode in the first hours, then 72 dry hours (RH 55)
        dry = (31.0, 55.0)
        hourly = build(120, spans=[(0, 14, FAVOURABLE), (30, 90, dry)])
        result = assess_infection_risk(hourly)
        self.assertEqual(result['diseases']['rice_blast']['episodes'], 0)
        self.assertIsNotNone(result['dry_spell_reset'])

    def test_more_episodes_never_lower_the_level(self):
        one = assess_infection_risk(build(168, spans=[(100, 14, FAVOURABLE)]))['diseases']['rice_blast']['score']
        two = assess_infection_risk(build(168, spans=[(100, 14, FAVOURABLE), (60, 14, FAVOURABLE)]))['diseases']['rice_blast']['score']
        self.assertGreater(two, one)
        self.assertEqual([level_for(x) for x in (0, 0.24, 0.25, 0.49, 0.5, 0.74, 0.75, 1)],
                         ['low', 'low', 'medium', 'medium', 'high', 'high', 'critical', 'critical'])

    def test_result_is_labelled_unvalidated(self):
        result = assess_infection_risk(build(96, spans=[(58, 14, FAVOURABLE)]))
        self.assertEqual((result['is_forecast'], result['is_mock'], result['field_validated']), (True, False, False))
        self.assertTrue(any('lá' in text for text in result['limitations']))
        self.assertEqual(set(result['diseases']), set(PARAMS))

    def test_it_works_on_the_projection_of_real_history(self):
        hourly = build(168, spans=[(60, 14, FAVOURABLE)])
        projection = assess_projected_disease_risk(last_hours(hourly, 96))
        result = assess_infection_risk(hourly, projection)
        self.assertEqual(result['status'], 'forecast_ready')
        self.assertEqual(last_hours(hourly, 96)['window_hours'], 96)

    def test_slots_skip_missing_hours(self):
        self.assertEqual(len(_slots(build(30, skip=(3, 4)), None)), 28)
        self.assertEqual(len(find_episodes(_slots(build(30, skip=(3, 4)), None), 'rice_blast')), 0)


if __name__ == '__main__':
    unittest.main()


class CompareTests(unittest.TestCase):
    def forecast(self, issued, level, window):
        return {'issued_at': issued, 'diseases': {'rice_blast': {'risk_level': level,
                                                                 'symptom_window': {'from': window[0], 'to': window[1]}}}}

    def test_observation_inside_a_warned_window_is_counted_as_seen_coming(self):
        from app.esp32_infection_risk import compare_with_observations
        forecasts = [self.forecast('2026-12-10T00:00:00+00:00', 'high', ('2026-12-14', '2026-12-17'))]
        result = compare_with_observations(
            forecasts, [{'disease': 'rice_blast', 'observed_on': '2026-12-15'}], today='2026-12-20')
        self.assertEqual(result['summary'], {'warned_windows': 1, 'observed': 1, 'window_open': 0, 'no_observation': 0,
                                             'observations': 1, 'observations_covered': 1, 'observations_not_forecast': 0})

    def test_window_without_observation_is_open_until_it_ends_then_unobserved(self):
        from app.esp32_infection_risk import compare_with_observations
        forecasts = [self.forecast('2026-12-10T00:00:00+00:00', 'critical', ('2026-12-14', '2026-12-17'))]
        self.assertEqual(compare_with_observations(forecasts, [], today='2026-12-16')['summary']['window_open'], 1)
        later = compare_with_observations(forecasts, [], today='2026-12-18')
        self.assertEqual((later['summary']['no_observation'], later['summary']['window_open']), (1, 0))

    def test_observation_nobody_forecast_is_reported_and_other_diseases_do_not_cover(self):
        from app.esp32_infection_risk import compare_with_observations
        forecasts = [self.forecast('2026-12-10T00:00:00+00:00', 'high', ('2026-12-14', '2026-12-17'))]
        observations = [{'disease': 'brown_spot', 'observed_on': '2026-12-15'},
                        {'disease': 'rice_blast', 'observed_on': '2026-12-30'}]
        result = compare_with_observations(forecasts, observations, today='2026-12-31')
        self.assertEqual(result['summary']['observations_not_forecast'], 2)
        self.assertEqual(len(result['missed_observations']), 2)

    def test_a_forecast_issued_after_the_observation_does_not_cover_it_and_low_levels_make_no_window(self):
        from app.esp32_infection_risk import compare_with_observations
        late = self.forecast('2026-12-16T00:00:00+00:00', 'high', ('2026-12-14', '2026-12-17'))
        low = self.forecast('2026-12-10T00:00:00+00:00', 'low', ('2026-12-14', '2026-12-17'))
        result = compare_with_observations([late, low], [{'disease': 'rice_blast', 'observed_on': '2026-12-15'}],
                                           today='2026-12-20')
        self.assertEqual(result['summary']['observations_not_forecast'], 1)
        self.assertEqual(result['summary']['warned_windows'], 1)
        self.assertEqual(result['summary']['observed'], 0)


class FakeRepo:
    """Stands in for the MySQL repository: remembers alerts and which keys count as recent."""
    def __init__(self, recent=()):
        self.recent, self.alerts, self.queued = set(recent), [], []

    def one(self, sql, params=()):
        if 'FROM alerts' in sql:
            return {'alert_id': 1} if params[1] in self.recent else None
        return {'field_id': params[0]}

    def execute(self, sql, params=()):
        repo = self

        class Cursor:
            lastrowid = len(repo.alerts) + 100

            def close(self):
                pass

        if 'INSERT INTO alerts' in sql:
            repo.alerts.append(params)
        elif 'INSERT INTO notifications' in sql:
            repo.queued.append(params)
        return Cursor()


def result_with(levels):
    diseases = {name: {'label': name, 'risk_level': level, 'score': 0.6, 'reasons': ['Độ ẩm ≥ 90% ...'],
                       'symptom_window': {'from': '2026-12-17', 'to': '2026-12-20'} if level != 'low' else None}
                for name, level in levels.items()}
    return {'status': 'forecast_ready', 'diseases': diseases}


class InfectionAlertTests(unittest.TestCase):
    def raise_for(self, repo, levels):
        from app.infection_alerts import raise_infection_alerts
        return raise_infection_alerts(repo, field_id=7, owner=3, field_name='Ruộng A', result=result_with(levels))

    def test_high_and_critical_are_pushed_but_medium_and_low_are_not(self):
        repo = FakeRepo()
        created = self.raise_for(repo, {'rice_blast': 'high', 'sheath_blight': 'critical',
                                        'brown_spot': 'medium'})
        self.assertEqual(len(created), 2)
        self.assertEqual({item[0] for item in repo.alerts}, {7})
        self.assertEqual({item[1] for item in repo.alerts}, {'high', 'critical'})
        self.assertEqual(len(repo.queued), 2)
        message = repo.alerts[0][3]
        self.assertIn('17/12 đến 20/12', message)
        self.assertIn('không phải chẩn đoán', message)

    def test_high_waits_48_hours_per_plot_and_disease(self):
        repo = FakeRepo(recent={'infection:rice_blast:high'})
        self.assertEqual(len(self.raise_for(repo, {'rice_blast': 'high', 'sheath_blight': 'high'})), 1)
        self.assertEqual([item[4] for item in repo.alerts], ['infection:sheath_blight:high'])

    def test_critical_goes_through_even_after_a_high_alert_but_not_twice_in_a_day(self):
        self.assertEqual(len(self.raise_for(FakeRepo(recent={'infection:rice_blast:high'}), {'rice_blast': 'critical'})), 1)
        self.assertEqual(self.raise_for(FakeRepo(recent={'infection:rice_blast:critical'}), {'rice_blast': 'critical'}), [])

    def test_high_is_held_back_while_a_critical_alert_is_recent(self):
        repo = FakeRepo(recent={'infection:rice_blast:critical'})
        self.assertEqual(self.raise_for(repo, {'rice_blast': 'high'}), [])

    def test_an_assessment_without_enough_data_raises_nothing(self):
        from app.infection_alerts import raise_infection_alerts
        repo = FakeRepo()
        self.assertEqual(raise_infection_alerts(repo, field_id=7, owner=3, field_name='x',
                                                result={'status': 'insufficient_data', 'diseases': {}}), [])
        self.assertEqual((repo.alerts, repo.queued), ([], []))


class InfectionApiTests(unittest.TestCase):
    def setUp(self):
        import os
        import tempfile
        self._prev = os.environ.get('AEGIS_MQTT_ENABLED')
        os.environ['AEGIS_MQTT_ENABLED'] = '0'
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        from app import create_app
        self.app = create_app({'TESTING': True, 'DATABASE_PATH': root / 'test.db', 'UPLOAD_DIR': root / 'uploads'})
        self.client = self.app.test_client()

    def tearDown(self):
        import os
        self.temp.cleanup()
        if self._prev is None:
            os.environ.pop('AEGIS_MQTT_ENABLED', None)
        else:
            os.environ['AEGIS_MQTT_ENABLED'] = self._prev

    def headers(self, email):
        self.client.post('/api/auth/register', json={'email': email, 'password': 'Password-123456!'})
        login = self.client.post('/api/auth/login', json={'email': email, 'password': 'Password-123456!'})
        return {'Authorization': 'Bearer ' + login.get_json()['access_token']}

    def plot(self, headers):
        farm = self.client.post('/api/farm/farms', headers=headers, json={'name': 'F', 'address': 'Đà Nẵng'}).get_json()['item']
        return self.client.post(f"/api/farm/farms/{farm['id']}/plots", headers=headers, json={'name': 'R'}).get_json()['item']

    def feed(self, plot, *, favourable_from=30, favourable_len=14):
        from app.iot_mqtt import save_esp32_reading
        end = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        for index in range(168):
            start = end - timedelta(hours=168 - index)
            wet = (168 - favourable_from - favourable_len) <= index < (168 - favourable_from)
            temp, rh = FAVOURABLE if wet else NEUTRAL
            save_esp32_reading(self.app.config, {'device_uid': 'ESP32-INF', 'plot_id': plot['id'], 'temperature': temp,
                                                 'humidity': rh, 'observed_at': (start + timedelta(minutes=20)).isoformat()},
                               trust_plot_id=True)

    def test_risk_is_assessed_kept_once_and_listed_in_history(self):
        owner = self.headers('owner@example.test')
        plot = self.plot(owner)
        self.feed(plot)
        url = f"/api/iot/infection-risk?plot_id={plot['id']}"
        data = self.client.get(url, headers=owner).get_json()
        self.assertEqual((data['status'], data['is_forecast'], data['field_validated']), ('forecast_ready', True, False))
        self.assertEqual(data['diseases']['rice_blast']['episodes'], 1)
        self.assertIn(data['diseases']['rice_blast']['risk_level'], ('medium', 'high', 'critical'))
        self.client.get(url, headers=owner)
        history = self.client.get(f"/api/iot/infection-history?plot_id={plot['id']}", headers=owner).get_json()
        self.assertEqual(len(history['items']), 1)
        self.assertEqual(history['items'][0]['diseases']['rice_blast']['symptom_window'],
                         data['diseases']['rice_blast']['symptom_window'])
        # The 72-hour projection behind it was kept too.
        kept = self.client.get(f"/api/iot/projection-history?plot_id={plot['id']}", headers=owner).get_json()
        self.assertEqual(kept['summary']['records'], 1)

    def test_a_disease_recorded_inside_the_window_is_matched_to_the_forecast(self):
        from app.esp32_infection_risk import LOCAL_TZ
        owner = self.headers('owner@example.test')
        plot = self.plot(owner)
        self.feed(plot, favourable_from=96, favourable_len=14)    # ended 4 days ago -> blast window opens today
        data = self.client.get(f"/api/iot/infection-risk?plot_id={plot['id']}", headers=owner).get_json()
        window = data['diseases']['rice_blast']['symptom_window']
        self.assertIsNotNone(window)
        day = max(date.fromisoformat(window['from']),
                  (datetime.now(timezone.utc) + timedelta(hours=7)).date() - timedelta(days=1))
        if day > (datetime.now(timezone.utc) + timedelta(hours=7)).date() or day > date.fromisoformat(window['to']):
            self.skipTest('window is entirely in the future for this clock')
        created = self.client.post('/api/iot/observations', headers=owner,
                                   json={'plot_id': plot['id'], 'disease': 'rice_blast', 'observed_on': day.isoformat()})
        self.assertEqual((created.status_code, created.get_json()['created']), (201, True))
        again = self.client.post('/api/iot/observations', headers=owner,
                                 json={'plot_id': plot['id'], 'disease': 'rice_blast', 'observed_on': day.isoformat()})
        self.assertEqual((again.status_code, again.get_json()['created']), (200, False))
        history = self.client.get(f"/api/iot/infection-history?plot_id={plot['id']}", headers=owner).get_json()
        self.assertEqual(len(history['observations']), 1)
        self.assertEqual(history['comparison']['summary']['observations'], 1)

    def test_routes_need_login_and_the_owner_and_valid_input(self):
        owner, other = self.headers('owner@example.test'), self.headers('other@example.test')
        plot = self.plot(owner)
        for path in ('infection-risk', 'infection-history'):
            self.assertEqual(self.client.get(f"/api/iot/{path}?plot_id={plot['id']}").status_code, 401, path)
            self.assertEqual(self.client.get(f"/api/iot/{path}?plot_id={plot['id']}", headers=other).status_code, 404, path)
            self.assertEqual(self.client.get(f'/api/iot/{path}', headers=owner).status_code, 400, path)
        self.assertEqual(self.client.get(f"/api/iot/infection-history?plot_id={plot['id']}&limit=0", headers=owner).status_code, 400)
        data = self.client.get(f"/api/iot/infection-risk?plot_id={plot['id']}", headers=owner).get_json()
        self.assertEqual((data['status'], data['diseases']), ('insufficient_data', {}))
        base = {'plot_id': plot['id'], 'disease': 'rice_blast', 'observed_on': '2026-12-01'}
        self.assertEqual(self.client.post('/api/iot/observations', headers=other, json=base).status_code, 404)
        for bad in ({'disease': 'sheath'}, {'observed_on': '2999-01-01'}, {'observed_on': '01/12/2026'},
                    {'source': 'x'}, {'note': 'x' * 201}, {'analysis_id': 'abc'}):
            response = self.client.post('/api/iot/observations', headers=owner, json=dict(base, **bad))
            self.assertEqual(response.status_code, 400, bad)
