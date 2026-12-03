import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app
from app.storage import connect


class ProfileTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.config = dict(TESTING=True, DATABASE_PATH=root / 'test.db', UPLOAD_DIR=root / 'uploads')
        self.client = create_app(self.config).test_client()
        self.headers = [self.login(email) for email in ('minh@example.test', 'lan@example.test')]

    def login(self, email):
        credentials = dict(email=email, password='test-password-123')
        self.assertEqual(self.client.post('/api/auth/register', json=credentials).status_code, 201)
        token = self.client.post('/api/auth/login', json=credentials).json['access_token']
        return {'Authorization': 'Bearer ' + token}

    def test_profile_is_saved_on_the_server_for_its_owner_only(self):
        empty = self.client.get('/api/auth/profile', headers=self.headers[0])
        self.assertEqual(empty.status_code, 200)
        self.assertEqual(empty.json['profile']['email'], 'minh@example.test')
        self.assertIsNone(empty.json['profile']['full_name'])
        self.assertIsNone(empty.json['profile']['phone'])

        saved = self.client.put('/api/auth/profile', headers=self.headers[0],
                                json=dict(full_name='  Nguyễn   Văn Minh ', phone='0912 345.678'))
        self.assertEqual(saved.status_code, 200, saved.json)
        self.assertEqual(saved.json['profile']['full_name'], 'Nguyễn Văn Minh')
        self.assertEqual(saved.json['profile']['phone'], '0912345678')

        restarted = create_app(self.config).test_client()
        again = restarted.get('/api/auth/profile', headers=self.headers[0]).json['profile']
        self.assertEqual((again['full_name'], again['phone']), ('Nguyễn Văn Minh', '0912345678'))
        other = self.client.get('/api/auth/profile', headers=self.headers[1]).json['profile']
        self.assertEqual((other['email'], other['full_name']), ('lan@example.test', None))
        with connect(self.config) as db:
            versions = {row[0] for row in db.execute('SELECT version FROM schema_migrations')}
        self.assertIn(12, versions)

    def test_invalid_profiles_and_anonymous_calls_are_refused(self):
        self.assertEqual(self.client.get('/api/auth/profile').status_code, 401)
        self.assertEqual(self.client.put('/api/auth/profile', json=dict(full_name='A', phone='0912345678')).status_code, 401)
        for body in (dict(full_name='', phone='0912345678'), dict(full_name='A' * 121, phone='0912345678'),
                     dict(full_name='Minh', phone='912345678'), dict(full_name='Minh', phone='09123456789'),
                     dict(full_name='Minh'), dict(full_name='Minh', phone=912345678),
                     dict(full_name='Minh', phone='0912345678', email='other@example.test'), ['Minh']):
            response = self.client.put('/api/auth/profile', headers=self.headers[0], json=body)
            self.assertEqual(response.status_code, 400, body)
            self.assertEqual(response.json['error']['code'], 'invalid_profile')
        self.assertIsNone(self.client.get('/api/auth/profile', headers=self.headers[0]).json['profile']['full_name'])


if __name__ == '__main__':
    unittest.main()
