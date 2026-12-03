"""Backend handling of /v2/diagnose: domain rejections are answered, never stored; healthy/uncertain keep status."""
import ast
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app
from app.storage import connect


class V2Tests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); root = Path(self.tmp.name); self.root = root
        self.app = create_app(dict(TESTING=True, DATABASE_PATH=root / 't.db', UPLOAD_DIR=root / 'u', DETECT_USER_LIMIT=100))
        self.client = self.app.test_client(); cred = dict(email='v2@example.test', password='test-password-123')
        self.client.post('/api/auth/register', json=cred)
        self.token = self.client.post('/api/auth/login', json=cred).json['access_token']

    def tearDown(self):
        self.tmp.cleanup()

    def post(self, body, key=None):
        def response(*a, **k):
            self.url = a[0]
            return Mock(status_code=200, json=lambda: {**body, 'request_id': k['headers']['X-Request-ID']})
        headers = {'Authorization': 'Bearer ' + self.token, **({'Idempotency-Key': key} if key else {})}
        with patch('app.ai_service.requests.post', side_effect=response):
            return self.client.post('/api/disease/detect', headers=headers, data={'image': (io.BytesIO(b'synthetic'), 'x.png')})

    def count(self):
        with connect(self.app.config) as db:
            return db.execute('SELECT COUNT(*) FROM analyses').fetchone()[0]

    def test_non_rice_is_answered_not_stored_and_key_reusable(self):
        body = dict(status='rejected_non_rice', is_rice=False, confidence=.99, message='Ảnh không phải cây lúa.',
                    model_sha256='a' * 64, model_version='m', detections=[], quality={'ok': True}, gatekeeper={'rice_probability': 0.0})
        for _ in range(2):  # same key twice: rejection must not leave a blocking reservation
            r = self.post(body, key='k1')
            self.assertEqual(r.status_code, 200)
            self.assertEqual((r.json['status'], r.json['is_rice'], r.json['rejected']), ('rejected_non_rice', False, True))
        self.assertTrue(self.url.endswith('/v2/diagnose'))
        self.assertEqual(self.count(), 0); self.assertEqual(list((self.root / 'u').iterdir()), [])

    def test_poor_quality_and_uncertain_scope(self):
        for status, is_rice in [('rejected_poor_quality', None), ('rejected_uncertain_scope', None)]:
            r = self.post(dict(status=status, is_rice=is_rice, message='x', model_sha256='b' * 64, detections=[]))
            self.assertEqual((r.status_code, r.json['status']), (200, status))
        self.assertEqual(self.count(), 0)

    def test_inconsistent_rejection_is_bad_gateway(self):
        r = self.post(dict(status='rejected_non_rice', is_rice=True, message='x', model_sha256='c' * 64, detections=[]))
        self.assertEqual((r.status_code, r.json['error']['code']), (502, 'invalid_ai_response'))
        r = self.post(dict(status='rejected_non_rice', is_rice=False, message='x', model_sha256='c' * 64,
                           detections=[dict(class_id=0)]))
        self.assertEqual(r.status_code, 502)

    def test_healthy_keeps_diagnosis_status(self):
        body = dict(status='healthy', is_rice=True, message='Không phát hiện bệnh.', model_sha256='d' * 64, model_version='m',
                    processing_ms=1, image=dict(width=32, height=32), detections=[])
        r = self.post(body)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json['status'], 'no_detection'); self.assertEqual(r.json['diagnosis']['status'], 'healthy')
        self.assertEqual(self.count(), 1)

    def accepted(self, status, **extra):
        return dict(dict(status=status, is_rice=True, message='m', model_sha256='d' * 64, model_version='m',
                         processing_ms=1, image=dict(width=32, height=32), detections=[],
                         gatekeeper=dict(method='yolo_cls', version='best.pt', sha256='e' * 64,
                                         rice_probability=0.97, normalized_entropy=0.1)), **extra)

    def rows(self):
        with connect(self.app.config) as db:
            return [dict(row) for row in db.execute(
                'SELECT status,diagnosis_status,rice_probability,gatekeeper_method,gatekeeper_version,'
                'gatekeeper_sha256,uncertain_regions FROM analyses ORDER BY rowid')]

    def test_diagnosis_outcome_is_stored_without_changing_the_response(self):
        region = dict(class_id=1, class_name='brown_spot', confidence=0.2, bbox_xyxy=[1, 2, 10, 12])
        first = self.post(self.accepted('uncertain_lesion', uncertain_regions=[region]), key='u1')
        second = self.post(self.accepted('healthy', uncertain_regions=[]))
        self.assertEqual((first.status_code, second.status_code), (200, 200))
        for response in (first, second):
            self.assertEqual(response.json['status'], 'no_detection')
            self.assertNotIn('diagnosis_record', response.json)
            self.assertNotIn('uncertain_regions', response.json)
        uncertain, healthy = self.rows()
        self.assertEqual((uncertain['diagnosis_status'], healthy['diagnosis_status']), ('uncertain_lesion', 'healthy'))
        self.assertEqual((uncertain['rice_probability'], uncertain['gatekeeper_method'], uncertain['gatekeeper_version'],
                          uncertain['gatekeeper_sha256']), (0.97, 'yolo_cls', 'best.pt', 'e' * 64))
        self.assertEqual(json.loads(uncertain['uncertain_regions']), [dict(
            class_id=1, disease='brown_spot', confidence=0.2, bbox=dict(x1=1, y1=2, x2=10, y2=12))])
        self.assertEqual(json.loads(healthy['uncertain_regions']), [])

    def test_older_ai_without_gate_identity_is_still_accepted(self):
        body = self.accepted('healthy')
        del body['gatekeeper']
        self.assertEqual(self.post(body).status_code, 200)
        row = self.rows()[0]
        self.assertEqual((row['diagnosis_status'], row['rice_probability'], row['gatekeeper_sha256']),
                         ('healthy', None, None))

    def test_invalid_diagnosis_record_is_bad_gateway_and_stores_nothing(self):
        bad_region = dict(class_id=1, class_name='rice_blast', confidence=0.2, bbox_xyxy=[1, 2, 10, 12])
        for extra in (dict(gatekeeper=dict(rice_probability=1.5)), dict(gatekeeper=dict(sha256='xyz')),
                      dict(gatekeeper=dict(version='v' * 101)), dict(uncertain_regions=[bad_region])):
            response = self.post(self.accepted('uncertain_lesion', **extra))
            self.assertEqual((response.status_code, response.json['error']['code']),
                             (502, 'invalid_ai_response'), extra)
        self.assertEqual(self.count(), 0)

    def test_missing_gatekeeper_weights_is_service_unavailable(self):
        with patch('app.ai_service.requests.post', return_value=Mock(status_code=503, json=lambda: {'error': {'code': 'gatekeeper_unavailable'}})):
            r = self.client.post('/api/disease/detect', headers={'Authorization': 'Bearer ' + self.token},
                                 data={'image': (io.BytesIO(b'synthetic'), 'x.png')})
        self.assertEqual((r.status_code, r.json['error']['code']), (503, 'ai_gatekeeper_unavailable'))
        self.assertEqual(self.count(), 0)

    def test_every_box_carries_the_fr09_confidence_level(self):
        low = ('low', 'Low Confidence – Field Verification Required')
        likely = ('likely', 'Khả năng cao – vẫn khuyến nghị kiểm tra ruộng')
        # D-07: below 0.50 is low confidence, from 0.50 it is likely; boxes from 0.25 stay visible.
        expected = {0.25: low, 0.499999: low, 0.5: likely, 0.97: likely}
        boxes = [dict(class_id=0, class_name='rice_blast', confidence=value, bbox_xyxy=[1, 2, 10, 12])
                 for value in expected]

        def levels(response):
            self.assertEqual(response.status_code, 200, response.json)
            return {d['confidence']: (d.get('confidence_level'), d.get('confidence_label'))
                    for d in response.json['detections']}

        created = self.post(self.accepted('disease_detected', detections=boxes), key='fr09')
        self.assertEqual(levels(created), expected)
        replayed = self.post(self.accepted('disease_detected', detections=boxes), key='fr09')
        self.assertEqual(replayed.headers.get('Idempotency-Replayed'), 'true')
        self.assertEqual(levels(replayed), expected)
        detail = self.client.get('/api/disease/analyses/' + created.json['analysis_id'],
                                 headers={'Authorization': 'Bearer ' + self.token})
        self.assertEqual(levels(detail), expected)

    def test_low_confidence_threshold_comes_from_the_environment(self):
        boxes = [dict(class_id=0, class_name='rice_blast', confidence=value, bbox_xyxy=[1, 2, 10, 12])
                 for value in (0.6, 0.7)]

        def levels(response):
            self.assertEqual(response.status_code, 200, response.json)
            return {d['confidence']: d['confidence_level'] for d in response.json['detections']}

        created = self.post(self.accepted('disease_detected', detections=boxes), key='threshold')
        self.assertEqual(levels(created), {0.6: 'likely', 0.7: 'likely'})
        with patch.dict(os.environ, {'AEGIS_LOW_CONFIDENCE_THRESHOLD': '0.7'}):
            restarted = create_app(dict(TESTING=True, DATABASE_PATH=self.root / 't.db', UPLOAD_DIR=self.root / 'u'))
        # Nothing about the level is stored, so the new threshold also applies to the saved analysis.
        detail = restarted.test_client().get('/api/disease/analyses/' + created.json['analysis_id'],
                                             headers={'Authorization': 'Bearer ' + self.token})
        self.assertEqual(levels(detail), {0.6: 'low', 0.7: 'likely'})

    def test_unusable_low_confidence_threshold_stops_start_up(self):
        config = dict(TESTING=True, DATABASE_PATH=self.root / 't.db', UPLOAD_DIR=self.root / 'u')
        for value in ('abc', '', 'nan', 'inf', '0', '-0.1', '1.01', '50'):
            with self.subTest(value=value), patch.dict(os.environ, {'AEGIS_LOW_CONFIDENCE_THRESHOLD': value}):
                with self.assertRaises(ValueError):
                    create_app(config)
        for value in (True, None, '0.5'):
            with self.subTest(config=value), self.assertRaises(ValueError):
                create_app(dict(config, LOW_CONFIDENCE_THRESHOLD=value))

    @staticmethod
    def ai_messages():
        """MESSAGES as written in the AI service; parsed, because the backend venv cannot import it."""
        source = (Path(__file__).resolve().parents[2] / 'ai_service' / 'api' / 'diagnosis.py').read_text(encoding='utf-8')
        for node in ast.parse(source).body:
            if isinstance(node, ast.Assign) and node.targets[0].id == 'MESSAGES':
                return ast.literal_eval(node.value)
        raise AssertionError('MESSAGES not found in the AI service')

    def test_saved_diagnosis_reads_back_exactly_as_it_was_answered(self):
        messages = self.ai_messages()
        auth = {'Authorization': 'Bearer ' + self.token}
        for status in ('disease_detected', 'uncertain_lesion', 'healthy'):
            with self.subTest(status=status):
                body = self.accepted(status, message=messages[status])
                created = self.post(body, key='history-' + status)
                self.assertEqual(created.status_code, 200, created.json)
                expected = dict(status=status, is_rice=True, message=messages[status])
                self.assertEqual(created.json['diagnosis'], expected)
                replayed = self.post(body, key='history-' + status)
                self.assertEqual(replayed.headers.get('Idempotency-Replayed'), 'true')
                self.assertEqual(replayed.json.get('diagnosis'), expected)
                url = '/api/disease/analyses/' + created.json['analysis_id']
                self.assertEqual(self.client.get(url, headers=auth).json.get('diagnosis'), expected)
                listed = {item['analysis_id']: item for item in
                          self.client.get('/api/disease/analyses', headers=auth).json['items']}
                self.assertEqual(listed[created.json['analysis_id']].get('diagnosis'), expected)

    def test_analyses_without_a_saved_diagnosis_have_no_diagnosis_key(self):
        # /predict (v1) and rows older than migration 008 store NULL: never guess a conclusion.
        self.app.config['AI_API_VERSION'] = 'v1'
        created = self.post(dict(model_sha256='e' * 64, model_version='m', processing_ms=1,
                                 image=dict(width=32, height=32), detections=[]))
        self.assertEqual(created.status_code, 200)
        auth = {'Authorization': 'Bearer ' + self.token}
        detail = self.client.get('/api/disease/analyses/' + created.json['analysis_id'], headers=auth)
        self.assertNotIn('diagnosis', detail.json)
        self.assertNotIn('diagnosis', self.client.get('/api/disease/analyses', headers=auth).json['items'][0])

    def test_v1_flag_uses_predict(self):
        self.app.config['AI_API_VERSION'] = 'v1'
        self.post(dict(model_sha256='e' * 64, model_version='m', processing_ms=1, image=dict(width=32, height=32), detections=[]))
        self.assertTrue(self.url.endswith('/predict'))


if __name__ == '__main__':
    unittest.main()
