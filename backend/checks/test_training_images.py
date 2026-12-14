"""Đồng ý dùng ảnh (SQLite) và luồng duyệt/xuất của quản trị viên (MySQL native, bật bằng biến môi trường)."""
import io
import json
import os
import sys
import tempfile
import unittest
import uuid
import zipfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'database'))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from PIL import Image  # noqa: E402

from app import create_app  # noqa: E402
from app.repositories import repository  # noqa: E402
from app.admin.features.training_images.routes import clean_jpeg  # noqa: E402

NATIVE = os.environ.get('AEGIS_RUN_NATIVE_MYSQL_TESTS') == '1'


def photo_with_exif():
    """A 40x20 JPEG tagged 'rotate 90' with a camera model and a GPS block."""
    image = Image.new('RGB', (40, 20), (10, 120, 30))
    exif = Image.Exif()
    exif[0x0112] = 6
    exif[0x0110] = 'SecretCamera'
    exif[0x8825] = {1: 'N', 2: (16.0, 3.0, 0.0)}
    out = io.BytesIO()
    image.save(out, 'JPEG', exif=exif)
    return out.getvalue()


class CleanImageTests(unittest.TestCase):
    def test_export_copy_is_upright_and_carries_no_metadata(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'photo.bin'
            path.write_bytes(photo_with_exif())
            data = clean_jpeg(path).getvalue()
        self.assertNotIn(b'SecretCamera', data)
        with Image.open(io.BytesIO(data)) as copy:
            self.assertEqual((copy.size, dict(copy.getexif())), ((20, 40), {}))

    def test_a_file_that_is_not_a_picture_is_reported_not_raised(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'broken.bin'
            path.write_bytes(b'\x89PNG\r\n\x1a\nnot really')
            with create_app(dict(TESTING=True, DATABASE_PATH=Path(directory) / 'db',
                                 UPLOAD_DIR=Path(directory) / 'up')).app_context():
                self.assertIsNone(clean_jpeg(path))


class ConsentTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.client = create_app(dict(TESTING=True, DATABASE_PATH=root / 'test.db', UPLOAD_DIR=root / 'uploads')).test_client()
        credentials = dict(email='minh@example.test', password='test-password-123')
        self.client.post('/api/auth/register', json=credentials)
        token = self.client.post('/api/auth/login', json=credentials).json['access_token']
        self.headers = {'Authorization': 'Bearer ' + token}

    def put(self, body):
        return self.client.put('/api/auth/image-consent', headers=self.headers, json=body)

    def test_off_by_default_then_on_then_withdrawn(self):
        self.assertFalse(self.client.get('/api/auth/image-consent', headers=self.headers).json['consented'])
        first = self.put({'consented': True}).json
        self.assertTrue(first['consented'])
        self.assertEqual(self.put({'consented': True}).json['consented_at'], first['consented_at'])
        self.assertEqual(self.put({'consented': False}).json['consented'], False)

    def test_refuses_anonymous_and_anything_but_a_boolean(self):
        self.assertEqual(self.client.get('/api/auth/image-consent').status_code, 401)
        for body in ({'consented': 'true'}, {'consented': 1}, {}, {'consented': True, 'extra': 1}):
            self.assertEqual(self.put(body).status_code, 400, body)


if NATIVE:
    import test_mysql_core as core
    from test_mysql_native import NativeDatabaseFixture

    class ReviewFlowTests(NativeDatabaseFixture, unittest.TestCase):
        setUp = core.MySQLCoreTests.setUp
        detect = core.MySQLCoreTests.detect
        admin_session = core.MySQLCoreTests.admin_session

        def scan(self, key, owner=0):
            with patch('app.routes.predict_image', side_effect=core.MySQLCoreTests.result):
                response = self.detect(key, payload=photo_with_exif(), owner=owner)
            self.assertIn(response.status_code, (200, 201), response.json)
            return response.json['analysis_id']

        def consent(self, value, owner=0):
            response = self.client.put('/api/auth/image-consent', headers=self.headers[owner], json={'consented': value})
            self.assertEqual(response.status_code, 200, response.json)

        def listed(self, admin, status='pending'):
            response = self.client.get('/api/admin/training-images?status=' + status, headers=admin)
            self.assertEqual(response.status_code, 200, response.json)
            return [item['id'] for item in response.json['items']]

        def test_a_reported_photo_is_reviewed_first_and_carries_the_answer(self):
            self.consent(True)
            self.addCleanup(self.consent, False)  # withdrawn photos leave the queue for the next test
            reported, other = self.scan('reported'), self.scan('later')
            admin = self.admin_session(1)
            self.assertEqual(self.listed(admin), [other, reported])  # newest first until someone reports one
            response = self.client.put(f'/api/disease/analyses/{reported}/feedback',
                                       headers=self.headers[0], json={'answer': 'healthy'})
            self.assertEqual(response.status_code, 200, response.json)
            items = self.client.get('/api/admin/training-images', headers=admin).json['items']
            self.assertEqual([(i['id'], i['user_answer']) for i in items], [(reported, 'healthy'), (other, None)])
            pending = self.client.get('/api/admin/training-images', headers=admin).json['pending']
            self.assertEqual((pending['total'], pending['reported']), (2, 1), pending)

        def test_a_wrong_diagnosis_can_be_confirmed_and_rejections_expire(self):
            self.consent(True)
            self.addCleanup(self.consent, False)
            photo = self.scan('wrong-diagnosis')
            admin = self.admin_session(1)
            url = '/api/admin/training-images/' + photo
            listed = self.client.get('/api/admin/detections', headers=admin).json['items']
            found = next(i for i in listed if i['analysis_id'] == photo)
            detail = '/api/admin/detections/' + found['id']
            self.assertTrue(self.client.get(detail, headers=admin).json['detection']['can_confirm'])
            self.client.put(url, headers=admin, json={'decision': 'accepted', 'label': 'brown_spot'})
            self.assertEqual(self.client.get(detail, headers=admin).json['detection']['confirmed_label'], 'brown_spot')

            self.client.put(url, headers=admin, json={'decision': 'rejected'})
            rejected = self.client.get('/api/admin/training-images?status=rejected', headers=admin).json['items']
            self.assertEqual([(i['id'], bool(i['expires_at'])) for i in rejected], [(photo, True)])
            with repository(self.config) as repo:
                repo.execute('UPDATE training_image_reviews SET reviewed_at=%s WHERE analysis_external_id=%s',
                             ('2020-01-01T00:00:00+00:00', photo))
            self.assertEqual(self.client.get('/api/admin/training-images?status=rejected', headers=admin).json['total'], 0)
            self.assertEqual(self.client.put(url, headers=admin, json={'decision': 'accepted'}).status_code, 404)
            self.assertFalse(self.client.get(detail, headers=admin).json['detection']['can_confirm'])

        def test_a_confirmed_photo_is_recognised_until_consent_is_withdrawn(self):
            self.consent(True)
            self.addCleanup(self.consent, False)
            first = self.scan('confirm-first')
            admin = self.admin_session(1)
            url = '/api/admin/training-images/' + first
            refused = self.client.put(url, headers=admin, json={'decision': 'accepted', 'label': 'tungro'})
            self.assertEqual(refused.status_code, 422, refused.json)
            saved = self.client.put(url, headers=admin, json={'decision': 'accepted', 'label': 'brown_spot'})
            self.assertEqual(saved.status_code, 200, saved.json)

            def confirmed(key, owner):
                with patch('app.routes.predict_image', side_effect=core.MySQLCoreTests.result):
                    response = self.detect(key, payload=photo_with_exif(), owner=owner)
                body = response.json
                if body.get('confirmed'):  # nhãn đã xác nhận phải là câu trả lời, kể cả với app chỉ đọc kết quả
                    self.assertEqual(body['detections'], [])
                    self.assertIn('Đốm nâu', body['diagnosis']['message'])
                else:
                    self.assertEqual([d['disease'] for d in body['detections']], ['rice_blast'])
                return (body.get('confirmed') or {}).get('label')

            self.assertEqual(confirmed('confirm-other-user', 1), 'brown_spot')  # everyone gets it
            detail = self.client.get('/api/disease/analyses/' + first, headers=self.headers[0]).json
            self.assertEqual(detail['confirmed']['label'], 'brown_spot')
            listed = self.client.get('/api/admin/training-images?status=accepted', headers=admin).json['items']
            self.assertEqual([i['confirmed_label'] for i in listed], ['brown_spot'])
            self.client.put(url, headers=admin, json={'decision': 'accepted'})  # no label: kept
            self.assertEqual(confirmed('confirm-kept', 1), 'brown_spot')
            self.consent(False)
            self.assertIsNone(confirmed('confirm-withdrawn', 1))
            self.consent(True)
            self.client.put(url, headers=admin, json={'decision': 'rejected'})
            self.assertIsNone(confirmed('confirm-rejected', 1))

        def test_an_admin_account_without_an_external_id_can_still_review(self):
            # Tài khoản chèn thẳng vào cơ sở dữ liệu (ngoài ứng dụng) không có external_id.
            self.consent(True)
            self.addCleanup(self.consent, False)
            photo = self.scan('manual-admin')
            admin = self.admin_session(1)

            def set_external_id(value):
                with repository(self.config) as repo:
                    repo.execute('UPDATE users SET external_id=%s WHERE email=%s', (value, self.emails[1]))

            self.addCleanup(set_external_id, self.identifiers[1])  # chạy trước khi admin_session hạ quyền
            set_external_id(None)
            url = '/api/admin/training-images/' + photo
            for decision in ('accepted', 'rejected'):
                response = self.client.put(url, headers=admin, json={'decision': decision})
                self.assertEqual(response.status_code, 200, response.json)

        def test_only_consented_photos_reach_the_admin_and_the_export(self):
            before = self.scan('before-consent')
            self.consent(True)
            after = self.scan('after-consent')
            stranger = self.scan('no-consent', owner=1)
            admin = self.admin_session(1)
            self.assertEqual(self.listed(admin), [after])
            base = '/api/admin/training-images/'
            for hidden in (before, stranger, str(uuid.uuid4())):
                self.assertEqual(self.client.get(base + hidden + '/image', headers=admin).status_code, 404)
                self.assertEqual(self.client.put(base + hidden, headers=admin, json={'decision': 'accepted'}).status_code, 404)
            image = self.client.get(base + after + '/image', headers=admin)
            self.assertEqual(image.status_code, 200)
            self.assertNotIn(b'SecretCamera', image.data)
            image.close()
            self.assertEqual(self.client.put(base + after, headers=admin, json={'decision': 'maybe'}).status_code, 422)
            for decision in ('rejected', 'accepted'):  # the second decision replaces the first
                response = self.client.put(base + after, headers=admin, json={'decision': decision, 'note': 'ok'})
                self.assertEqual(response.status_code, 200, response.json)
            self.assertEqual((self.listed(admin), self.listed(admin, 'rejected'), self.listed(admin, 'accepted')),
                             ([], [], [after]))

            def export():
                response = self.client.get(base + 'export', headers=admin)
                self.assertEqual(response.status_code, 200)
                with zipfile.ZipFile(io.BytesIO(response.data)) as zipped:
                    return zipped.namelist(), json.loads(zipped.read('manifest.json')), response.data
            names, manifest, raw = export()
            self.assertEqual(names, [f'images/{after}.jpg', 'manifest.json'])
            self.assertEqual(manifest['images'][0]['model_suggestions'][0]['disease'], 'rice_blast')
            self.assertNotIn(self.emails[0].encode(), raw)
            self.assertNotIn(self.identifiers[0].encode(), raw)
            self.assertEqual(self.client.get(base + 'export', headers=self.headers[0]).status_code, 401)
            self.consent(False)
            self.assertEqual((export()[0], self.listed(admin, 'accepted')), (['manifest.json'], []))
            self.consent(True)  # a new consent does not bring older photos back
            self.assertEqual(self.listed(admin, 'accepted'), [])


if __name__ == '__main__':
    unittest.main()
