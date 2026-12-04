"""Pinned forecast artifacts must have the pinned bytes in every checkout.

The pins were taken from files with specific line endings, and the worker refuses (or
silently drops a model) on any other bytes. .gitattributes fixes the endings.
"""
import hashlib
import json
from pathlib import Path
import unittest

DEMO = Path(__file__).resolve().parents[2] / 'forecast_demo'


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


class ForecastPinTests(unittest.TestCase):
    def test_demo_bundle_files_match_their_pins(self):
        bundle = DEMO / 'bundle'
        worker = (DEMO / 'runtime' / 'serve_synthetic_forecast.py').read_text(encoding='utf-8')
        self.assertIn(digest(bundle / 'manifest.json'), worker)
        for name, expected in load(bundle / 'dataset_manifest.json')['files'].items():
            if (bundle / name).is_file():
                self.assertEqual(digest(bundle / name), expected, name)

    def test_weather_bundle_and_its_runtime_sources_match_their_pins(self):
        manifest_path = DEMO / 'weather_bundle' / 'manifest.json'
        worker = (DEMO / 'runtime' / 'serve_synthetic_forecast.py').read_text(encoding='utf-8')
        self.assertIn(digest(manifest_path), worker)
        manifest = load(manifest_path)
        self.assertEqual(digest(DEMO / 'weather_bundle' / manifest['artifact']), manifest['artifact_sha256'])
        for name, expected in manifest['runtime_sources'].items():
            self.assertEqual(digest(DEMO / 'runtime' / name), expected, name)


if __name__ == '__main__':
    unittest.main()
