"""The TC-PERF-01 load mix and verdict, without a database or a server."""
from pathlib import Path
import sys
import time
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import load_perf01  # noqa: E402

USER = dict(token='t', plots=['p0', 'p1', 'p2', 'p3'], analyses=['a'])


class FakeResponse:
    def __init__(self, status, identifier):
        self.status_code, self.identifier = status, identifier

    def json(self):
        return {'item': {'id': self.identifier}}


class FakeSession:
    def __init__(self, stop_after):
        self.calls, self.stop_after, self.created = [], stop_after, 0

    def request(self, method, url, **kwargs):
        self.calls.append((method, url))
        if len(self.calls) >= self.stop_after:
            time.sleep(0.2)  # past the deadline
        if method == 'POST':
            self.created += 1
            return FakeResponse(201, f'new{self.created}')
        return FakeResponse(200, None)


class LoadPerf01Tests(unittest.TestCase):
    def test_mix_has_create_update_and_delete(self):
        methods = [row[1] for row in load_perf01.plan(USER, {})]
        self.assertEqual((methods.count('get'), methods.count('post'), methods.count('put'),
                          methods.count('delete')), (12, 1, 1, 1))

    def test_only_plots_created_by_the_run_are_deleted(self):
        size = len(load_perf01.plan(USER, {}))
        session = FakeSession(stop_after=size * 2)
        # Starts on the delete step, before anything was created.
        load_perf01.worker('', USER, {}, size - 1, time.monotonic() + 0.1, 0, time.monotonic(), session)
        deleted = [url for method, url in session.calls if method == 'DELETE']
        # The first delete step is skipped; each later one removes a plot created before it.
        self.assertEqual(deleted, ['/api/farm/plots/new1', '/api/farm/plots/new2'])

    def test_verdict_needs_both_limits(self):
        def verdict(milliseconds, failures):
            rows = [('GET x', milliseconds, 500 if i < failures else 200) for i in range(200)]
            return load_perf01.summarize(rows, 1.0)['passed']

        self.assertTrue(verdict(100, 1))
        self.assertFalse(verdict(100, 2))   # 1% is not below 1%
        self.assertFalse(verdict(500, 0))   # 500 ms is not below 500 ms


if __name__ == '__main__':
    unittest.main()
