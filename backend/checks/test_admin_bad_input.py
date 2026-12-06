"""Dữ liệu nhập sai ở API admin phải bị từ chối bằng 4xx, không được thành lỗi 500. Không cần MySQL."""
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app  # noqa: E402
from app.admin.core import db  # noqa: E402

ADMIN = dict(user_id=1, id='a', email='a@x.test', full_name='A', status='active', role='admin')
AUTH = {'Authorization': 'Bearer token'}


class Reached(Exception):
    """The request got as far as the database."""


def one(sql, params=()):
    if 'COUNT(*)' in sql:
        raise Reached(sql)
    if 'FROM sessions' in sql:
        return ADMIN
    if 'FROM users' in sql:
        return dict(user_id=2, id='u', email='u@x.test', status='active', role='farmer')
    raise Reached(sql)


def reached(*args, **kwargs):
    raise Reached(args)


class AdminBadInputTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        app = create_app({'TESTING': True, 'DATABASE_PATH': root / 'test.db', 'UPLOAD_DIR': root / 'uploads'})
        app.config['STORAGE_BACKEND'] = 'mysql'
        self.client = app.test_client()
        for name, fake in (('one', one), ('query', reached), ('execute', reached)):
            patcher = mock.patch.object(db, name, fake)
            patcher.start()
            self.addCleanup(patcher.stop)

    def tearDown(self):
        self.temp.cleanup()

    def refused(self, method, path, body=None):
        with self.subTest(path=path, body=str(body)[:80]):
            r = self.client.open(path, method=method, json=body, headers=AUTH)
            self.assertIn(r.status_code, (400, 422), r.get_data(as_text=True)[:200])

    def test_user_text_fields(self):
        new = dict(email='n@x.test', password='Long-enough-123')
        for field, value in (('full_name', {'a': 1}), ('full_name', 'A' * 121), ('phone', ['0']), ('phone', '0' * 31)):
            self.refused('POST', '/api/admin/users', dict(new, **{field: value}))
            self.refused('PUT', '/api/admin/users/u', {field: value})

    def test_user_phone_follows_the_profile_rule(self):
        new = dict(email='n@x.test', password='Long-enough-123')
        for value in ('abc', '12', '1234567890', '0123', '01234567890', 12345):
            self.refused('POST', '/api/admin/users', dict(new, phone=value))
            self.refused('PUT', '/api/admin/users/u', dict(phone=value))
        for value in ('0912345678', '091 234-5678', None):
            with self.subTest(phone=value), self.assertRaises(Reached):
                self.client.open('/api/admin/users', method='POST', json=dict(new, phone=value), headers=AUTH)

    def test_threshold_must_be_in_a_physical_range(self):
        for metric, value in (('temperature', 9999), ('temperature', -51), ('humidity', 101), ('humidity', -1),
                              ('soil_ph', 15), ('soil_moisture', 150), ('risk_probability', 2.0),
                              ('risk_probability', -0.5), ('confidence', 1.5)):
            self.refused('POST', '/api/admin/thresholds', dict(metric=metric, operator='gt', threshold_value=value))
        self.refused('POST', '/api/admin/thresholds',
                     dict(metric='temperature', operator='between', threshold_value=10, threshold_value_2=9999))

    def test_switches_must_be_real_booleans(self):
        for value in ('false', 'true', 0, 1, None, []):
            self.refused('POST', '/api/admin/thresholds',
                         dict(metric='temperature', operator='gt', threshold_value=35, is_active=value))
            self.refused('POST', '/api/admin/diseases', dict(disease_name='D', crop_type='rice', active=value))

    def test_system_settings_keep_type_and_range(self):
        for value in (-5, 0, 100001):
            self.refused('PUT', '/api/admin/settings/iot_online_threshold_minutes',
                         dict(value=value, value_type='integer'))
        self.refused('PUT', '/api/admin/settings/iot_online_threshold_minutes', dict(value='abc', value_type='string'))
        self.refused('PUT', '/api/admin/settings/iot_online_threshold_seconds', dict(value=4, value_type='integer'))

        def typed(sql, params=()):
            if 'FROM sessions' in sql:
                return ADMIN
            if 'value_type' in sql:
                return dict(t='integer')
            raise Reached(sql)
        with mock.patch.object(db, 'one', typed):
            self.refused('PUT', '/api/admin/settings/site_name', dict(value='x', value_type='string'))

    def test_admin_password_change_must_differ(self):
        same = 'Long-enough-123'
        self.refused('POST', '/api/admin/auth/change-password', dict(old_password=same, new_password=same))

    def test_threshold_values(self):
        base = dict(metric='temperature', operator='gt')
        for value in ('nan', 'inf', 1e300, -1e7, True):
            self.refused('POST', '/api/admin/thresholds', dict(base, threshold_value=value))
        self.refused('POST', '/api/admin/thresholds',
                     dict(base, operator='between', threshold_value=1, threshold_value_2=1e300))

    def test_knowledge_fields(self):
        disease = dict(disease_name='D', crop_type='rice')
        self.refused('POST', '/api/admin/diseases', dict(disease, description={'a': 1}))
        self.refused('POST', '/api/admin/diseases', dict(disease, description='x' * 16001))
        rec = dict(title='t', recommendation_text='x')
        for identifier in ([1, 2], {'a': 1}, True, None, 'abc'):
            self.refused('POST', '/api/admin/recommendations', dict(rec, disease_id=identifier))

    def test_setting_description(self):
        self.refused('PUT', '/api/admin/settings/k', dict(value='1', description={'a': 1}))

    def test_query_filters(self):
        for query in ('audit-logs?from=abc', 'audit-logs?to=2026-13-01', 'detections?min_confidence=nan',
                      'detections?max_confidence=inf', 'detections?from=abc', 'users?page=999999999999999999999'):
            self.refused('GET', '/api/admin/' + query)

    def test_valid_input_still_reaches_the_database(self):
        for method, path, body in (
                ('GET', '/api/admin/audit-logs?from=2026-12-01&to=2026-12-06T23:59:59', None),
                ('GET', '/api/admin/detections?min_confidence=0.5&from=2026-12-01T00:00', None),
                ('GET', '/api/admin/users?page=2', None),
                ('POST', '/api/admin/diseases', dict(disease_name='D', crop_type='rice', description=None)),
                ('POST', '/api/admin/thresholds', dict(metric='temperature', operator='gt', threshold_value='35'))):
            with self.subTest(path=path):
                with self.assertRaises(Reached):
                    self.client.open(path, method=method, json=body, headers=AUTH)


if __name__ == '__main__':
    unittest.main()
