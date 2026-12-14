"""Bộ chặn ảnh chụp xa chỉ thay kết quả "không thấy bệnh", và tắt khi chưa cấu hình."""
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import diagnosis  # noqa: E402
import far_guard  # noqa: E402


class Gate:
    method = "stub"

    def classify(self, pixels):
        return {"rice_probability": 0.99, "probabilities": [0.99, 0.01]}


class Detector:
    def __init__(self, found=()):
        self.found = list(found)

    def predict(self, pixels, conf):
        return [p for p in self.found if p["confidence"] >= conf]


class Guard:
    def __init__(self, far):
        self.far = far

    def is_far(self, pixels):
        return self.far


def run(found=(), far=True):
    pixels = np.random.default_rng(0).integers(0, 256, (300, 300, 3), dtype=np.uint8)
    return diagnosis.DiagnosisPipeline(Detector(found), Gate(), far_guard=Guard(far)).run(pixels)


class FarGuardTests(unittest.TestCase):
    def test_a_far_photo_with_nothing_found_asks_for_a_closer_one(self):
        result = run()
        self.assertEqual((result["status"], result["quality"]["issues"]), ("rejected_poor_quality", ["too_far"]))
        self.assertIn("chụp gần một lá", result["message"])

    def test_a_close_photo_stays_healthy_and_a_finding_is_never_hidden(self):
        self.assertEqual(run(far=False)["status"], "healthy")
        lesion = {"class_id": 0, "class_name": "rice_blast", "confidence": 0.9, "xyxy": [10, 10, 60, 60]}
        self.assertEqual(run([lesion])["status"], "disease_detected")

    def test_off_without_configuration_and_loud_when_the_file_is_missing(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("AEGIS_FAR_GUARD", None)
            self.assertIsNone(far_guard.build_far_guard())
            os.environ["AEGIS_FAR_GUARD"] = "no/such/guard.pt"
            with self.assertRaises(FileNotFoundError):
                far_guard.build_far_guard()


if __name__ == "__main__":
    unittest.main()
