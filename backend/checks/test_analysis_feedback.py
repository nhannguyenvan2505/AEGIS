"""Chỉ chủ ảnh báo sai được, chỉ với các đáp án đã định, và kết quả đã lưu không đổi."""
import io
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app  # noqa: E402
from app.repositories import repository  # noqa: E402


def result(payload, config, request_id):
    return dict(success=True, model_version='m', model_sha256='a' * 64, status='no_detection', request_id=request_id,
                timings=dict(ai_processing_ms=1.0, ai_roundtrip_ms=2.0),
                image=dict(width=32, height=32, orientation='exif_corrected'), detections=[])


class FeedbackTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.app = create_app(dict(TESTING=True, DATABASE_PATH=root / 'test.db', UPLOAD_DIR=root / 'uploads'))
        self.client, self.headers = self.app.test_client(), []
        for email in ('minh@example.test', 'lan@example.test'):
            credentials = dict(email=email, password='test-password-123')
            self.client.post('/api/auth/register', json=credentials)
            token = self.client.post('/api/auth/login', json=credentials).json['access_token']
            self.headers.append({'Authorization': 'Bearer ' + token})
        with patch('app.routes.predict_image', side_effect=result):
            self.saved = self.client.post('/api/disease/detect', headers=self.headers[0],
                                          data={'image': (io.BytesIO(b'photo'), 'a.jpg')}).json
        self.url = f"/api/disease/analyses/{self.saved['analysis_id']}"

    def send(self, answer, owner=0, url=None):
        return self.client.put((url or self.url) + '/feedback', headers=self.headers[owner], json={'answer': answer})

    def stored(self):
        with repository(self.app.config) as db:
            return [tuple(row)[1] for row in db.db.execute('SELECT * FROM analysis_feedback')]

    def test_the_owner_can_report_and_change_the_answer(self):
        before = self.client.get(self.url, headers=self.headers[0]).json
        self.assertEqual(self.send('rice_blast').status_code, 200)
        self.assertEqual(self.send('unsure').status_code, 200)
        self.assertEqual(self.stored(), ['unsure'])
        self.assertEqual(self.client.get(self.url, headers=self.headers[0]).json, before)

    def test_others_and_unknown_values_are_refused(self):
        self.assertEqual(self.send('healthy', owner=1).status_code, 404)
        self.assertEqual(self.send('healthy', url=f'/api/disease/analyses/{uuid.uuid4()}').status_code, 404)
        self.assertEqual(self.send('tungro').status_code, 400)
        self.assertEqual(self.client.put(self.url + '/feedback', json={'answer': 'healthy'}).status_code, 401)
        self.assertEqual(self.stored(), [])


if __name__ == '__main__':
    unittest.main()
