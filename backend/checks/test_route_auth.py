"""NFR04: every route that is not deliberately public refuses a request without a valid token.

The sweep reads the URL map of the full application (core + pilot), so a new route
fails here until it is protected or listed as public. Administrator routes are swept
by test_admin_api (no token) and test_mysql_core (farmer token).
"""
from pathlib import Path
import re
import sys
import tempfile
import unittest
import uuid

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / 'backend'), str(ROOT / 'frontend')]
from pilot_app import create_pilot_app  # noqa: E402

# Open by design: sign-up, sign-in, password recovery by OTP and the Google sign-in flow.
PUBLIC = {
    ('GET', '/health'),
    ('POST', '/api/auth/register'),
    ('POST', '/api/auth/register/otp/request'),
    ('POST', '/api/auth/register/otp/confirm'),
    ('POST', '/api/auth/login'),
    ('POST', '/api/auth/forgot-password/request'),
    ('POST', '/api/auth/forgot-password/confirm'),
    ('GET', '/api/auth/google/status'),
    ('GET', '/api/auth/google/start'),
    ('GET', '/api/auth/google/callback'),
    ('POST', '/api/auth/google/exchange'),
}


class RouteAuthTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='aegis_ui_', ignore_cleanup_errors=True)
        self.addCleanup(temp.cleanup)
        store = Path(temp.name)
        self.app = create_pilot_app(store, storage_backend='sqlite',
                                    config=dict(TESTING=True, UPLOAD_DIR=store / 'uploads'))
        self.app.logger.disabled = True
        self.client = self.app.test_client()

    def routes(self):
        for rule in self.app.url_map.iter_rules():
            if rule.endpoint == 'static' or rule.rule.startswith('/api/admin'):
                continue
            path = re.sub(r'<(?:(\w+):)?\w+>',
                          lambda m: '1' if m[1] == 'int' else str(uuid.uuid4()), rule.rule)
            for method in sorted(rule.methods - {'HEAD', 'OPTIONS'}):
                yield method, rule.rule, path

    def test_protected_routes_answer_401(self):
        seen = 0
        for method, rule, path in self.routes():
            if (method, rule) in PUBLIC:
                continue
            seen += 1
            for headers in ({}, {'Authorization': 'Bearer x.y.z'}):
                with self.subTest(method=method, rule=rule, token=bool(headers)):
                    self.assertEqual(self.client.open(path, method=method, headers=headers).status_code, 401)
        self.assertGreater(seen, 100)


if __name__ == '__main__':
    unittest.main()
