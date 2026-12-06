"""Tests for ESP32 remote Wi-Fi/interval config publishing and ACK persistence."""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.iot_mqtt import (  # noqa: E402
    config_topics,
    ensure_iot_schema,
    get_esp32_config_status,
    publish_esp32_config,
    record_esp32_config_ack,
)


class _FakeClient:
    def __init__(self):
        self.published = []

    def publish(self, topic, payload, qos=0, retain=False):
        self.published.append((topic, json.loads(payload), qos, retain))
        return SimpleNamespace(rc=0)


class Esp32RemoteConfigTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.config = {'DATABASE_PATH': Path(temp.name) / 'test.db'}
        ensure_iot_schema(self.config)

    def test_config_topics_for_wildcard_and_legacy_topics(self):
        self.assertEqual(
            config_topics('aegis/devices/+/telemetry', 'ESP32_NODE_01'),
            ('aegis/devices/ESP32_NODE_01/config', 'aegis/devices/ESP32_NODE_01/config/ack'),
        )
        self.assertEqual(
            config_topics('nckh_aegis_c1se21/farm/sensors', 'ESP32_NODE_01'),
            ('nckh_aegis_c1se21/devices/ESP32_NODE_01/config', 'nckh_aegis_c1se21/devices/ESP32_NODE_01/config/ack'),
        )

    def test_publish_config_with_active_client_and_ack(self):
        client = _FakeClient()
        service = SimpleNamespace(started=True, _lock=_DummyLock(), _client=client, _connected=True)
        fake_app = SimpleNamespace(config=self.config, extensions={'iot_mqtt': service})

        with patch.dict(os.environ, {'AEGIS_MQTT_TOPIC': 'nckh_aegis_c1se21/farm/sensors'}, clear=False):
            res = publish_esp32_config(
                fake_app,
                'ESP32_NODE_01',
                interval_ms=10000,
                wifi_ssid='FarmWiFi',
                wifi_pass='SecretPass123',
                restart=True,
            )

        self.assertTrue(res['published'])
        self.assertEqual(res['topic'], 'nckh_aegis_c1se21/devices/ESP32_NODE_01/config')
        self.assertEqual(len(client.published), 1)
        topic, body, qos, retain = client.published[0]
        self.assertEqual((qos, retain), (1, False))
        self.assertEqual(body, {'interval_ms': 10000, 'wifi_ssid': 'FarmWiFi', 'wifi_pass': 'SecretPass123', 'restart': True})

        # Password is never persisted in DB status
        status = get_esp32_config_status(self.config, 'ESP32_NODE_01')
        self.assertEqual(status['desired_ssid'], 'FarmWiFi')
        self.assertEqual(status['interval_ms'], 10000)

        acked = record_esp32_config_ack(
            self.config,
            {'device_uid': 'ESP32_NODE_01', 'status': 'applied', 'ssid': 'FarmWiFi', 'interval_ms': 10000},
        )
        self.assertEqual(acked['last_ack_status'], 'applied')
        self.assertEqual(acked['last_ack_ssid'], 'FarmWiFi')
        self.assertEqual(acked['last_ack_interval_ms'], 10000)
        self.assertIsNotNone(acked['acked_at'])

    def test_validation_rejects_missing_password_or_bad_interval(self):
        with self.assertRaises(ValueError):
            publish_esp32_config(self.config, 'ESP32_NODE_01', wifi_ssid='FarmWiFi', wifi_pass='')
        with self.assertRaises(ValueError):
            publish_esp32_config(self.config, 'ESP32_NODE_01', interval_ms=500)


class _DummyLock:
    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


if __name__ == '__main__':
    unittest.main()
