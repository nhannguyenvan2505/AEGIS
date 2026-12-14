"""Ảnh quét lại: cùng người, cùng tệp, model và gate chưa đổi thì trả kết quả đã có, không chạy AI lần nữa.

Nhớ trong bộ nhớ của tiến trình: khởi động lại backend thì quên, mỗi tiến trình nhớ riêng, và
mục cũ hết hạn sau REPEAT_SCAN_TTL_SECONDS (ngưỡng phát hiện đổi mà tệp model không đổi vẫn được cập nhật).
"""
import threading
import time
from collections import OrderedDict
from hashlib import sha256

import requests


class RepeatScans:
    def __init__(self, size, ttl):
        self.size, self.ttl = size, ttl
        self.items, self.lock = OrderedDict(), threading.Lock()

    @staticmethod
    def key(user_id, payload):
        return user_id, sha256(payload).hexdigest()

    def get(self, key):
        with self.lock:
            entry = self.items.get(key)
            if entry is None:
                return None
            if time.monotonic() - entry['at'] > self.ttl:
                del self.items[key]
                return None
            self.items.move_to_end(key)
            return entry

    def put(self, key, model_sha256, gate_sha256, **answer):
        if self.size <= 0:
            return
        with self.lock:
            self.items[key] = dict(answer, model_sha256=model_sha256, gate_sha256=gate_sha256, at=time.monotonic())
            self.items.move_to_end(key)
            while len(self.items) > self.size:
                self.items.popitem(last=False)


def same_model(config, entry):
    """Dịch vụ AI đang chạy còn đúng model và gate đã trả lời? Không hỏi được thì coi như đã đổi."""
    try:
        response = requests.get(config['AI_API_URL'].rstrip('/') + '/health',
                                timeout=(1, 2), allow_redirects=False)
        health = response.json() if response.status_code == 200 else None
        if not isinstance(health, dict) or health.get('model_sha256') != entry['model_sha256']:
            return False
        gate = health.get('gatekeeper')
        return entry['gate_sha256'] is None or (isinstance(gate, dict) and gate.get('sha256') == entry['gate_sha256'])
    except (requests.RequestException, ValueError):
        return False
