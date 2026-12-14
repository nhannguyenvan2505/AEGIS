"""Quét lại đúng ảnh đó: không chạy AI lần nữa và không thêm bản ghi, trừ khi model đã đổi."""
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app  # noqa: E402

MODEL, GATE = 'a' * 64, 'b' * 64


def accepted(payload, config, request_id):
    return dict(success=True, model_version='m', model_sha256=MODEL, status='detection_found', request_id=request_id,
                timings=dict(ai_processing_ms=900.0, ai_roundtrip_ms=950.0),
                image=dict(width=32, height=32, orientation='exif_corrected'),
                detections=[dict(class_id=0, disease='rice_blast', confidence=0.9, bbox=dict(x1=1, y1=2, x2=20, y2=25))])


def rejected(payload, config, request_id):
    return dict(success=True, rejected=True, status='rejected_non_rice', is_rice=False, message='Không phải lúa',
                model_sha256=MODEL, model_version='m', request_id=request_id, gatekeeper={'sha256': GATE},
                detections=[], timings=dict(ai_roundtrip_ms=300.0))


class Health:
    status_code = 200

    def __init__(self, model=MODEL, gate=GATE):
        self.body = {'model_sha256': model, 'gatekeeper': {'sha256': gate}}

    def json(self):
        return self.body


class RepeatScanTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.config = dict(TESTING=True, DATABASE_PATH=root / 'test.db', UPLOAD_DIR=root / 'uploads')
        self.client = create_app(self.config).test_client()
        self.headers = []
        for email in ('minh@example.test', 'lan@example.test'):
            credentials = dict(email=email, password='test-password-123')
            self.client.post('/api/auth/register', json=credentials)
            token = self.client.post('/api/auth/login', json=credentials).json['access_token']
            self.headers.append({'Authorization': 'Bearer ' + token})
        self.ai = patch('app.routes.predict_image', side_effect=accepted).start()
        self.health = patch('app.repeat_scan.requests.get', return_value=Health()).start()
        self.addCleanup(patch.stopall)

    def scan(self, payload=b'photo-1', owner=0, key=None):
        headers = dict(self.headers[owner], **({'Idempotency-Key': key} if key else {}))
        response = self.client.post('/api/disease/detect', headers=headers,
                                    data={'image': (io.BytesIO(payload), 'a.jpg')})
        self.assertEqual(response.status_code, 200, response.json)
        return response

    def history(self, owner=0):
        return self.client.get('/api/disease/analyses', headers=self.headers[owner]).json['pagination']['total']

    def test_the_same_photo_is_answered_again_without_the_ai_or_a_second_record(self):
        first, second = self.scan(), self.scan()
        self.assertEqual(self.ai.call_count, 1)
        self.assertEqual(second.json, first.json)
        self.assertEqual((first.headers.get('X-Cached-Result'), second.headers.get('X-Cached-Result')), (None, 'true'))
        self.assertEqual(self.history(), 1)

    def test_another_photo_or_another_user_runs_the_ai(self):
        self.scan()
        self.scan(b'photo-2')
        self.scan(owner=1)
        self.assertEqual((self.ai.call_count, self.history(), self.history(1)), (3, 2, 1))

    def test_a_changed_model_or_an_unreachable_ai_is_not_answered_from_memory(self):
        import requests
        self.scan()
        for answer in (Health(model='c' * 64), requests.ConnectionError()):
            self.health.side_effect = [answer]
            self.assertIsNone(self.scan().headers.get('X-Cached-Result'))
        self.assertEqual(self.ai.call_count, 3)

    def test_a_rejection_is_remembered_until_the_gate_changes(self):
        self.ai.side_effect = rejected
        first, second = self.scan(), self.scan()
        self.assertEqual((self.ai.call_count, second.headers.get('X-Cached-Result')), (1, 'true'))
        self.assertEqual(second.json['status'], first.json['status'])
        self.assertNotEqual(second.json['request_id'], first.json['request_id'])
        self.health.return_value = Health(gate='d' * 64)
        self.scan()
        self.assertEqual((self.ai.call_count, self.history()), (2, 0))

    def test_requests_with_an_idempotency_key_keep_their_own_rules(self):
        self.scan(key='one')
        self.scan(key='two')
        self.assertEqual((self.ai.call_count, self.history(), self.health.call_count), (2, 2, 0))

    def test_entries_expire_and_the_cache_can_be_turned_off(self):
        self.client.application.extensions['repeat_scans'].ttl = -1
        self.scan()
        self.scan()
        self.client.application.extensions['repeat_scans'].size = 0
        self.client.application.extensions['repeat_scans'].items.clear()
        self.scan()
        self.scan()
        self.assertEqual(self.ai.call_count, 4)


if __name__ == '__main__':
    unittest.main()
