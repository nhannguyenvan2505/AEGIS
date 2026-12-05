"""Unit tests for ESP32 hourly aggregation and agronomic disease risk scoring."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import importlib.util
import unittest

MODULE_PATH = Path(__file__).resolve().parents[1] / 'app' / 'esp32_hourly_forecast.py'
SPEC = importlib.util.spec_from_file_location('esp32_hourly_forecast', MODULE_PATH)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

aggregate_esp32_hourly = MODULE.aggregate_esp32_hourly
assess_hourly_disease_risk = MODULE.assess_hourly_disease_risk


class Esp32HourlyForecastTests(unittest.TestCase):
    def test_insufficient_data_never_reports_low_risk(self):
        end = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)
        readings = [
            {'temperature': 25.0, 'humidity': 90.0, 'observed_at': '2026-12-05T10:15:00Z'},
            {'temperature': 25.5, 'humidity': 91.0, 'observed_at': '2026-12-05T11:20:00Z'},
        ]
        hourly = aggregate_esp32_hourly(readings, end_at=end, window_hours=24)
        self.assertEqual(hourly['complete_hours'], 2)
        self.assertEqual(hourly['missing_hours'], 22)
        result = assess_hourly_disease_risk(hourly)
        self.assertEqual(result['status'], 'insufficient_data')
        self.assertEqual(result['diseases'], {})

    def test_sustained_blast_conditions_with_diurnal_swing(self):
        end = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)
        readings = []
        # 10 consecutive cool-humid hours (24.5C, 92%) + 2 warmer daytime hours (33.5C, 75%)
        for i in range(10):
            ts = (end - timedelta(hours=12 - i, minutes=-15)).isoformat()
            readings.append({'temperature': 24.5, 'humidity': 92.0, 'observed_at': ts})
        for i in range(2):
            ts = (end - timedelta(hours=2 - i, minutes=-10)).isoformat()
            readings.append({'temperature': 33.5, 'humidity': 75.0, 'observed_at': ts})

        hourly = aggregate_esp32_hourly(readings, end_at=end, window_hours=24)
        self.assertEqual(hourly['complete_hours'], 12)
        result = assess_hourly_disease_risk(hourly)
        self.assertEqual(result['status'], 'forecast_ready')
        self.assertEqual(result['diurnal_swing_c'], 9.0)
        blast = result['diseases']['rice_blast']
        self.assertEqual(blast['matching_hours'], 10)
        self.assertEqual(blast['max_consecutive_hours'], 10)
        self.assertGreaterEqual(blast['risk_score'], 0.75)
        self.assertEqual(blast['risk_level'], 'critical')

    def test_sheath_blight_and_brown_spot_scoring(self):
        end = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)
        readings = []
        for i in range(8):
            ts = (end - timedelta(hours=8 - i, minutes=-5)).isoformat()
            readings.append({'temperature': 29.5, 'humidity': 96.0, 'observed_at': ts})
            readings.append({'temperature': 30.5, 'humidity': 95.0, 'observed_at': ts})
        hourly = aggregate_esp32_hourly(readings, end_at=end, window_hours=24)
        result = assess_hourly_disease_risk(hourly)
        self.assertEqual(result['status'], 'forecast_ready')
        sheath = result['diseases']['sheath_blight']
        self.assertEqual(sheath['matching_hours'], 8)
        self.assertEqual(sheath['max_consecutive_hours'], 8)
        self.assertGreaterEqual(sheath['risk_score'], 0.75)


if __name__ == '__main__':
    unittest.main()

