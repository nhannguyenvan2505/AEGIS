"""Ảnh chụp cả khóm từ xa: model không đọc được, nên đừng trả "không thấy bệnh".

Đặc trưng ImageNet đóng băng (yolo11n-cls) + hồi quy logistic. Tắt khi không đặt AEGIS_FAR_GUARD.
"""
import os
import threading
from pathlib import Path

from PIL import Image


class FarGuard:
    def __init__(self, weights, backbone):
        import torch
        from ultralytics import YOLO
        head = torch.load(weights, map_location="cpu", weights_only=True)
        self.weight, self.bias = head["weight"], head["bias"]
        self.scale, self.threshold = head["scale"], head["threshold"]
        self.net, self.lock = YOLO(str(backbone)), threading.Lock()

    def score(self, pixels):
        """0..1; càng cao càng giống ảnh chụp xa. `pixels` là ảnh RGB đã xoay đúng chiều."""
        import torch
        image = Image.fromarray(pixels)
        image.thumbnail((640, 640))
        with self.lock:
            features = self.net.embed([image], imgsz=224, verbose=False)[0].cpu().float()
        features = torch.nn.functional.normalize(features, dim=0)
        return float(torch.sigmoid(features @ self.weight * self.scale + self.bias))

    def is_far(self, pixels):
        return self.score(pixels) >= self.threshold


def build_far_guard():
    weights = os.environ.get("AEGIS_FAR_GUARD")
    if not weights:
        return None
    backbone = os.environ.get("AEGIS_FAR_GUARD_BACKBONE") or Path(weights).with_name("yolo11n-cls.pt")
    for path in (weights, backbone):  # an explicit switch must not fail silently or download anything
        if not Path(path).is_file():
            raise FileNotFoundError(f"Far-photo guard file not found: {path}")
    return FarGuard(weights, backbone)
