"""Trạng thái "đang chạy" lấy từ /health của AI, không từ cờ trong cơ sở dữ liệu."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import requests
from flask import Flask

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.admin.features.models import routes  # noqa: E402

DETECTOR, GATE = 'a' * 64, 'b' * 64


class Health:
    def __init__(self, status=200, body=None):
        self.status_code = status
        self.body = body if body is not None else {
            'model_version': 'ensemble', 'model_sha256': DETECTOR,
            'gatekeeper': {'version': 'gate', 'sha256': GATE}}

    def json(self):
        return self.body


class RunningModelTests(unittest.TestCase):
    def call(self, answer, registered=None, forecast='ok'):
        app = Flask(__name__)
        app.config.update(AI_API_URL='http://ai.invalid', FORECAST_URL='http://forecast.invalid')
        with app.test_request_context(), \
                patch.object(routes.requests, 'get', side_effect=[answer]), \
                patch.object(routes, '_probe', return_value={'status': forecast}), \
                patch.object(routes.repo, 'by_sha', side_effect=lambda kind, sha: (registered or {}).get(sha)):
            return routes.running.__wrapped__().get_json()

    def test_running_models_are_matched_to_the_registry_by_digest(self):
        data = self.call(Health(), {DETECTOR: {'id': 7, 'version_name': 'ensemble-registered'}})
        self.assertTrue(data['reachable'])
        self.assertEqual([(i['model_type'], i['registered_id']) for i in data['items']],
                         [('yolo_detection', 7), ('rice_gatekeeper', None)])

    def test_a_degraded_service_still_says_what_it_loaded(self):
        data = self.call(Health(503, {'model_version': 'v', 'model_sha256': DETECTOR, 'gatekeeper': {'sha256': None}}))
        self.assertEqual([i['model_type'] for i in data['items']], ['yolo_detection'])

    def test_an_unreachable_or_odd_answer_is_reported_as_unreachable(self):
        for answer in (requests.ConnectionError(), Health(500), Health(200, ['not', 'a', 'dict'])):
            self.assertEqual(self.call(answer), {'success': True, 'reachable': False, 'items': [], 'forecast': True})

    def test_the_forecast_service_is_reported_on_its_own(self):
        self.assertFalse(self.call(Health(), forecast='down')['forecast'])
        self.assertTrue(self.call(requests.ConnectionError())['forecast'])


if __name__ == '__main__':
    unittest.main()
