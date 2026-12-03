"""GET /api/farm/plots/<id>/report: server data for the field report (FAR-14, TC-RPT-01 and 02)."""
import io
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app

LOCAL = timezone(timedelta(hours=7))


class PlotReportTests(unittest.TestCase):
    def setUp(self):
        environment = patch.dict(os.environ, {'AEGIS_MQTT_ENABLED': '0'})
        environment.start()
        self.addCleanup(environment.stop)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.app = create_app(dict(TESTING=True, DATABASE_PATH=root / 't.db', UPLOAD_DIR=root / 'u',
                                   FARM_WRITE_LIMIT=500, DETECT_USER_LIMIT=100))
        self.client = self.app.test_client()
        self.headers = []
        for email in ('owner@example.test', 'other@example.test'):
            credentials = dict(email=email, password='test-password-123')
            self.assertEqual(self.client.post('/api/auth/register', json=credentials).status_code, 201)
            token = self.client.post('/api/auth/login', json=credentials).json['access_token']
            self.headers.append({'Authorization': 'Bearer ' + token})
        self.plot = self.new_plot('Ruộng báo cáo')

    def new_plot(self, name, owner=0):
        response = self.client.post('/api/farm/plots', json={'name': name}, headers=self.headers[owner])
        self.assertEqual(response.status_code, 201, response.json)
        return response.json['item']

    def reading(self, plot, observed_at, temperature, humidity, owner=0):
        response = self.client.post('/api/iot/ingest', headers=self.headers[owner], json=dict(
            plot_id=plot['id'], observed_at=observed_at, temperature=temperature, humidity=humidity))
        self.assertEqual(response.status_code, 201, response.json)

    def report(self, plot=None, period='from=2026-12-01&to=2026-12-02', owner=0):
        plot = plot or self.plot
        return self.client.get(f'/api/farm/plots/{plot["id"]}/report?{period}', headers=self.headers[owner])

    def ok(self, **kwargs):
        response = self.report(**kwargs)
        self.assertEqual(response.status_code, 200, response.json)
        self.assertEqual(response.headers['Cache-Control'], 'private, no-store')
        return response.json['report']

    def diagnose(self, owner, status, confidence, sha):
        boxes = [] if status == 'healthy' else [
            dict(class_id=0, class_name='rice_blast', confidence=confidence, bbox_xyxy=[1, 2, 10, 12])]
        body = dict(status=status, is_rice=True, message='m', model_sha256=sha * 64, model_version='model-' + sha,
                    processing_ms=1, image=dict(width=32, height=32),
                    detections=boxes if status == 'disease_detected' else [],
                    uncertain_regions=boxes if status == 'uncertain_lesion' else [],
                    gatekeeper=dict(method='yolo_cls', version='best.pt', sha256='e' * 64,
                                    rice_probability=0.97, normalized_entropy=0.1))

        def answer(*args, **kwargs):
            return Mock(status_code=200, json=lambda: {**body, 'request_id': kwargs['headers']['X-Request-ID']})
        with patch('app.ai_service.requests.post', side_effect=answer):
            response = self.client.post('/api/disease/detect', headers=self.headers[owner],
                                        data={'image': (io.BytesIO(b'synthetic'), 'x.png')})
        self.assertEqual(response.status_code, 200, response.json)

    def test_empty_plot_says_what_is_missing(self):
        report = self.ok()
        self.assertEqual((report['plot']['id'], report['plot']['name']), (self.plot['id'], 'Ruộng báo cáo'))
        self.assertEqual(report['farm']['id'], self.plot['farm_id'])
        self.assertEqual(report['period'], {'from': '2026-12-01', 'to': '2026-12-02', 'utc_offset': '+07:00'})
        environment = report['environment']
        self.assertEqual((environment['total_readings'], environment['days'], environment['sources'],
                          environment['devices'], environment['latest_observed_at']), (0, [], [], [], None))
        # Nothing measures leaf wetness and nothing stores a forecast: the report must not invent them.
        self.assertIsNone(environment['leaf_wetness'])
        self.assertIsNone(report['forecast'])
        self.assertIsNone(report['alerts'])  # SQLite fixtures have no alerts table
        self.assertEqual(report['diagnoses'], dict(scope='account', total=0, suspected=0, uncertain=0,
                                                   no_sign=0, models=[]))

    def test_readings_are_summarised_per_local_day(self):
        self.reading(self.plot, '2026-11-30T16:59:59+00:00', 10, 10)  # 30/11 local: before the period
        self.reading(self.plot, '2026-11-30T17:00:00+00:00', 20, 80)  # 01/12 00:00 local
        self.reading(self.plot, '2026-12-01T03:30:00+00:00', 30, 90)  # 01/12
        self.reading(self.plot, '2026-12-02T16:59:59+00:00', 25, 70)  # 02/12 23:59 local
        self.reading(self.plot, '2026-12-02T17:00:00+00:00', 40, 99)  # 03/12 local: after the period
        other = self.new_plot('Ruộng khác')
        self.reading(other, '2026-12-01T03:30:00+00:00', 15, 15)
        environment = self.ok()['environment']
        self.assertEqual(environment['days'], [
            {'day': '2026-12-01', 'readings': 2,
             'temperature': {'average': 25.0, 'minimum': 20.0, 'maximum': 30.0},
             'humidity': {'average': 85.0, 'minimum': 80.0, 'maximum': 90.0}},
            {'day': '2026-12-02', 'readings': 1,
             'temperature': {'average': 25.0, 'minimum': 25.0, 'maximum': 25.0},
             'humidity': {'average': 70.0, 'minimum': 70.0, 'maximum': 70.0}}])
        self.assertEqual(environment['total_readings'], 3)
        self.assertEqual(environment['sources'], [{'source': 'esp32_http', 'readings': 3}])
        self.assertEqual(environment['latest_observed_at'], '2026-12-02T16:59:59+00:00')

    def test_diagnoses_are_counted_for_the_account_with_their_model_versions(self):
        today = datetime.now(LOCAL).date()
        self.diagnose(0, 'disease_detected', 0.9, 'a')
        self.diagnose(0, 'uncertain_lesion', 0.2, 'a')
        self.diagnose(0, 'healthy', 0.0, 'b')
        self.diagnose(1, 'disease_detected', 0.9, 'c')  # another account
        period = f'from={today - timedelta(days=1)}&to={today}'
        self.assertEqual(self.ok(period=period)['diagnoses'], dict(
            scope='account', total=3, suspected=1, uncertain=1, no_sign=1,
            models=[{'model_version': 'model-a', 'model_sha256': 'a' * 64, 'analyses': 2},
                    {'model_version': 'model-b', 'model_sha256': 'b' * 64, 'analyses': 1}]))
        earlier = f'from={today - timedelta(days=10)}&to={today - timedelta(days=2)}'
        self.assertEqual(self.ok(period=earlier)['diagnoses']['total'], 0)

    def test_a_result_saved_without_a_model_sha_is_still_counted(self):
        today = datetime.now(LOCAL).date()
        self.diagnose(0, 'disease_detected', 0.9, 'a')
        self.diagnose(0, 'disease_detected', 0.9, 'a')
        db = sqlite3.connect(self.app.config['DATABASE_PATH'])
        with db:
            db.execute('UPDATE analyses SET model_sha256=NULL WHERE id=(SELECT id FROM analyses LIMIT 1)')
        db.close()
        models = self.ok(period=f'from={today - timedelta(days=1)}&to={today}')['diagnoses']['models']
        self.assertEqual([(item['model_sha256'], item['analyses']) for item in models],
                         [('', 1), ('a' * 64, 1)])

    def test_only_the_plot_owner_can_read(self):
        self.assertEqual(self.client.get(f'/api/farm/plots/{self.plot["id"]}/report?from=2026-12-01&to=2026-12-02')
                         .status_code, 401)
        stranger = self.report(owner=1)
        self.assertEqual((stranger.status_code, stranger.json['error']['code']), (404, 'resource_not_found'))

    def test_period_must_be_two_valid_days_of_at_most_ninety(self):
        self.assertEqual(self.report(period='from=2026-09-04&to=2026-12-02').status_code, 200)  # 90 days
        for period in ('', 'from=2026-12-01', 'to=2026-12-01', 'from=01/12/2026&to=2026-12-02',
                       'from=2026-12-02&to=2026-12-01', 'from=2026-09-03&to=2026-12-02',
                       'from=2026-12-01&to=2026-12-02&from=2026-12-01', 'from=2026-12-01&to=2026-12-02&page=1',
                       'from=0001-01-01&to=0001-01-02', 'from=9999-12-30&to=9999-12-31'):
            with self.subTest(period=period):
                response = self.report(period=period)
                self.assertEqual(response.status_code, 400, response.json)
                self.assertIn(response.json['error']['code'], ('invalid_period', 'invalid_dates'))


if __name__ == '__main__':
    unittest.main()
