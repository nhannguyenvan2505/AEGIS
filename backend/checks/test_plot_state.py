"""A plot can be taken out of use without losing its history (TC-FARM-03)."""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import create_app


class PlotStateTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.client = create_app(dict(TESTING=True, DATABASE_PATH=root / 'test.db',
                                      UPLOAD_DIR=root / 'uploads')).test_client()
        self.owner = self.user('owner@example.test')

    def user(self, email):
        credentials = dict(email=email, password='test-password-123')
        self.assertEqual(self.client.post('/api/auth/register', json=credentials).status_code, 201)
        token = self.client.post('/api/auth/login', json=credentials).json['access_token']
        return {'Authorization': 'Bearer ' + token}

    def call(self, path, method='GET', body=None, headers=None, status=200):
        response = self.client.open('/api/farm' + path, method=method, json=body, headers=headers or self.owner)
        self.assertEqual(response.status_code, status, response.json)
        return response.json

    def test_deactivate_keeps_history_and_blocks_new_seasons(self):
        farm = self.call('/farms', 'POST', dict(name='Farm', address='Here'), status=201)['item']
        listing = '/farms/' + farm['id'] + '/plots'
        plot = self.call(listing, 'POST', dict(name='Plot', area_ha=1.5), status=201)['item']
        self.assertEqual(plot['status'], 'active')
        path = '/plots/' + plot['id']
        season = self.call(path + '/seasons', 'POST', dict(name='Vụ 1', start_date='2026-01-01'), status=201)['item']
        refused = self.call(path + '/deactivate', 'POST', {}, status=409)
        self.assertEqual(refused['error']['code'], 'season_still_open')
        self.assertEqual(self.call(path)['item']['status'], 'active')
        self.call('/seasons/' + season['id'] + '/end', 'POST', {})

        for _ in range(2):  # repeating the request changes nothing
            self.assertEqual(self.call(path + '/deactivate', 'POST', {})['item']['status'], 'inactive')
        self.assertEqual(self.call(path)['item'], dict(plot, status='inactive'))
        self.assertEqual(self.call(listing)['items'][0]['status'], 'inactive')
        self.assertEqual(self.call('/plots')['items'][0]['status'], 'inactive')
        self.assertEqual(self.call(path + '/seasons')['pagination']['total'], 1)
        refused = self.call(path + '/seasons', 'POST', dict(name='Vụ 2', start_date='2026-06-01'), status=409)
        self.assertEqual(refused['error']['code'], 'plot_inactive')
        edited = self.call(path, 'PUT', dict(name='Plot A', area_ha=2))['item']
        self.assertEqual((edited['name'], edited['status']), ('Plot A', 'inactive'))

        self.assertEqual(self.call(path + '/activate', 'POST', {})['item']['status'], 'active')
        self.call(path + '/seasons', 'POST', dict(name='Vụ 2', start_date='2026-06-01'), status=201)

    def test_delete_after_last_season_is_deleted(self):
        plot = self.call('/plots', 'POST', dict(name='Plot'), status=201)['item']
        path = '/plots/' + plot['id']
        farm = '/farms/' + plot['farm_id']
        for start in ('2026-01-01', '2026-02-01'):
            season = self.call(path + '/seasons', 'POST', dict(name=start, start_date=start), status=201)['item']
            url = '/seasons/' + season['id']
            self.call(path, 'DELETE', {}, status=409)
            self.call(url + '/end', 'POST', {})
            self.assertEqual(self.call(path, 'DELETE', {}, status=409)['error']['code'], 'plot_not_empty')
            self.call(url, 'DELETE', {})
        self.call(path, 'DELETE', {}, headers=self.user('other@example.test'), status=404)
        self.call(path, 'DELETE', {})
        self.call(path, status=404)
        self.assertEqual(self.call('/plots')['items'], [])
        self.assertEqual(self.call(farm + '/plots')['items'], [])
        self.assertEqual(self.call(farm)['item']['plot_count'], 0)
        self.call(farm, 'DELETE', {'version': 1})

    def test_only_the_owner_changes_state_and_an_empty_inactive_plot_can_be_deleted(self):
        plot = self.call('/plots', 'POST', dict(name='Mine'), status=201)['item']
        path = '/plots/' + plot['id']
        stranger = self.user('other@example.test')
        for action in ('deactivate', 'activate'):
            self.call(path + '/' + action, 'POST', {}, headers=stranger, status=404)
        self.assertEqual(self.client.post('/api/farm' + path + '/deactivate', json={}).status_code, 401)
        self.call(path + '/deactivate', 'POST', dict(status='inactive'), status=400)
        self.call(path + '/archive', 'POST', {}, status=404)
        self.call(path + '/deactivate', 'POST', {})
        self.call(path, 'DELETE', {})
        self.call(path, status=404)


if __name__ == '__main__':
    unittest.main()
