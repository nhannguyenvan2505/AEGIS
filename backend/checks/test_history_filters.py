"""Search and filter the diagnosis history (FAR-13)."""
import io
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app
from app.storage import connect

PNG = b'\x89PNG\r\n\x1a\n' + b'0' * 64


def result(*diseases):
    boxes = [dict(class_id=index, disease=disease, confidence=0.8,
                  bbox=dict(x1=1, y1=1, x2=10, y2=10)) for index, disease in enumerate(diseases)]
    return dict(success=True, model_version='test-model', model_sha256='a' * 64,
                status='detection_found' if boxes else 'no_detection',
                timings=dict(ai_processing_ms=1., ai_roundtrip_ms=2.),
                image=dict(width=32, height=32, orientation='exif_corrected'), detections=boxes)


class HistoryFilterTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.config = dict(TESTING=True, DATABASE_PATH=root / 'test.db', UPLOAD_DIR=root / 'uploads')
        self.client = create_app(self.config).test_client()
        self.headers = self.user('owner@example.test')
        self.ids = {}
        for name, diseases in [('blast', ['rice_blast']), ('mixed', ['brown_spot', 'rice_blast']),
                               ('empty', []), ('sheath', ['sheath_blight'])]:
            self.ids[name] = self.detect(result(*diseases), name)
        # Spread the records over three days (UTC+7): blast 01/12, mixed and empty 02/12, sheath 03/12.
        with connect(self.config) as db:
            for name, stamp in [('blast', '2026-11-30T18:00:00+00:00'), ('mixed', '2026-12-01T17:00:00+00:00'),
                                ('empty', '2026-12-02T16:59:59.999999+00:00'), ('sheath', '2026-12-02T17:00:00+00:00')]:
                db.execute('UPDATE analyses SET created_at=? WHERE id=?', (stamp, self.ids[name]))

    def user(self, email):
        credentials = dict(email=email, password='test-password-123')
        self.client.post('/api/auth/register', json=credentials)
        token = self.client.post('/api/auth/login', json=credentials).json['access_token']
        return {'Authorization': 'Bearer ' + token}

    def detect(self, answer, key):
        with patch('app.routes.predict_image', return_value=answer):
            response = self.client.post('/api/disease/detect', headers=dict(self.headers, **{'Idempotency-Key': key}),
                                        data={'image': (io.BytesIO(PNG), 'leaf.png')})
        self.assertEqual(response.status_code, 200, response.json)
        return response.json['analysis_id']

    def names(self, query='', headers=None, status=200):
        response = self.client.get('/api/disease/analyses' + query, headers=headers or self.headers)
        self.assertEqual(response.status_code, status, response.json)
        if status != 200:
            return response.json['error']['code']
        by_id = {value: key for key, value in self.ids.items()}
        self.assertEqual(response.json['pagination']['total'], len(response.json['items']))
        return [by_id[item['analysis_id']] for item in response.json['items']]

    def test_filters_combine_and_count(self):
        self.assertEqual(self.names(), ['sheath', 'empty', 'mixed', 'blast'])
        self.assertEqual(self.names('?disease=rice_blast'), ['mixed', 'blast'])
        self.assertEqual(self.names('?result=none'), ['empty'])
        self.assertEqual(self.names('?result=detected'), ['sheath', 'mixed', 'blast'])
        local = timezone(timedelta(hours=7))
        day = datetime(2026, 12, 2, tzinfo=local)
        window = '&from=' + day.isoformat().replace('+', '%2B') + '&to=' + (day + timedelta(days=1)).isoformat().replace('+', '%2B')
        self.assertEqual(self.names('?page=1' + window), ['empty', 'mixed'])
        self.assertEqual(self.names('?disease=rice_blast' + window), ['mixed'])
        self.assertEqual(self.names('?from=2026-12-02T17:00:00.000Z'), ['sheath'])
        self.assertEqual(self.names('?to=2026-12-01T00:00:00Z&result=detected'), ['blast'])
        response = self.client.get('/api/disease/analyses?disease=rice_blast&page_size=1&page=2', headers=self.headers)
        self.assertEqual(response.json['pagination']['total'], 2)
        self.assertFalse(response.json['pagination']['has_next'])

    def test_bad_filters_are_rejected_and_other_users_see_nothing(self):
        for query in ('?disease=leaf_smut', '?result=maybe', '?from=2026-12-02', '?from=yesterday',
                      '?from=2026-12-03T00:00:00Z&to=2026-12-02T00:00:00Z',
                      '?disease=rice_blast&disease=brown_spot'):
            self.assertEqual(self.names(query, status=400), 'invalid_filter', query)
        self.assertEqual(self.names('?disease=rice_blast', headers=self.user('other@example.test')), [])


if __name__ == '__main__':
    unittest.main()
