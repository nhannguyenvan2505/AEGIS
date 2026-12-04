"""The demo seeder works through the HTTP API and can be run again without duplicates."""
import os
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest import mock

from werkzeug.serving import make_server

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'backend'))
sys.path.insert(0, str(ROOT / 'tools'))

from app import create_app  # noqa: E402
import seed_demo_data  # noqa: E402


class SeedDemoDataTests(unittest.TestCase):
    def test_second_run_adds_nothing(self):
        with mock.patch.dict(os.environ, {'AEGIS_MQTT_ENABLED': '0'}), tempfile.TemporaryDirectory() as folder:
            app = create_app({'TESTING': True, 'DATABASE_PATH': Path(folder) / 'test.db',
                              'UPLOAD_DIR': Path(folder) / 'uploads', 'FARM_WRITE_LIMIT': 10 ** 6})
            server = make_server('127.0.0.1', 0, app)
            thread = threading.Thread(target=server.serve_forever)
            thread.start()
            try:
                base = f'http://127.0.0.1:{server.server_port}'
                # No pacing: the write limit is lifted above.
                with mock.patch.object(seed_demo_data, 'WRITES_PER_MINUTE', 10 ** 6):
                    first = seed_demo_data.seed(base, 'demo@example.test', 'demo-password-123')
                    second = seed_demo_data.seed(base, 'demo@example.test', 'demo-password-123')
            finally:
                server.shutdown()
                thread.join()
                server.server_close()
        self.assertEqual(first['readings_sent'], 2 * seed_demo_data.HOURS)
        # At most the new hour for each plot, if the clock passed one between the runs.
        self.assertLessEqual(second['readings_sent'], 2)
        self.assertEqual(first['plots'], second['plots'])


if __name__ == '__main__':
    unittest.main()
