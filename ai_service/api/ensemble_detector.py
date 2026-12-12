"""Five-model detector ensemble with weighted box fusion (WBF).

Same interface as `app.Detector`. Every member file is checked against `ensemble.json` before it is
unpickled; the pin of the whole ensemble is one SHA-256 over the member hashes. The confidence scale of
the fused score differs from a single model's, so the manifest carries the thresholds the pipeline uses.
"""
import hashlib
import logging
import os
import threading
from pathlib import Path

import numpy as np

from diagnosis import file_sha256, read_manifest

ROOT = Path(__file__).resolve().parents[1]  # ai_service/ in a checkout, /app in the container
CLASS_NAMES = {0: "rice_blast", 1: "brown_spot", 2: "sheath_blight"}


def member_path(member):
    """Manifest targets are repo-relative ('ai_service/experiments/...'); the service root is ai_service/."""
    return ROOT / Path(member["target"]).relative_to("ai_service")


def composite_sha256(members, mirrored=False):
    """The ensemble's pin: SHA-256 of '<name>:<sha256>' lines in manifest order.

    Mirrored inference changes what the service answers with the same files, so it adds a line of its own.
    """
    text = "".join(f"{m['name']}:{m['sha256']}\n" for m in members) + ("flip_horizontal\n" if mirrored else "")
    return hashlib.sha256(text.encode()).hexdigest()


def _iou(a, b):
    lt = np.maximum(a[:, None, :2], b[None, :, :2])
    rb = np.minimum(a[:, None, 2:], b[None, :, 2:])
    inter = np.prod(np.clip(rb - lt, 0, None), 2)
    area = lambda x: np.prod(x[:, 2:] - x[:, :2], 1)
    return inter / (area(a)[:, None] + area(b)[None, :] - inter + 1e-9)


def fuse(per_model, iou_threshold=0.55):
    """Weighted box fusion of one image. per_model: list of (xyxy[n,4], conf[n], cls[n]) arrays, one per model.

    Boxes of one class that overlap are merged into a score-weighted average box; the fused score is the
    mean score times (members that agree / all members), so a box only one model sees ranks lower.
    """
    n_models = len(per_model)
    boxes = np.concatenate([m[0] for m in per_model]).reshape(-1, 4)
    conf = np.concatenate([m[1] for m in per_model])
    cls = np.concatenate([m[2] for m in per_model]).astype(int)
    out_b, out_s, out_c = [], [], []
    for c in np.unique(cls):
        idx = np.where(cls == c)[0]
        idx = idx[np.argsort(-conf[idx])]
        fused, members = np.zeros((0, 4)), []
        for i in idx:
            overlap = _iou(boxes[i:i + 1], fused)[0] if members else np.zeros(0)
            if len(overlap) and overlap.max() > iou_threshold:
                k = int(overlap.argmax())
                members[k].append(i)
                fused[k] = (boxes[members[k]] * conf[members[k], None]).sum(0) / conf[members[k]].sum()
            else:
                fused = np.vstack([fused, boxes[i]])
                members.append([i])
        for box, m in zip(fused, members):
            out_b.append(box)
            out_s.append(conf[m].mean() * min(len(m), n_models) / n_models)
            out_c.append(c)
    order = np.argsort(-np.array(out_s))[:300]
    return (np.array(out_b).reshape(-1, 4)[order], np.array(out_s)[order], np.array(out_c, dtype=int)[order])


class EnsembleDetector:
    def __init__(self, manifest="ensemble.json"):
        import torch
        from ultralytics import YOLO

        spec = read_manifest(manifest)
        self.members = spec["members"]
        self.fusion = spec["fusion"]
        self.mirrored = bool(self.fusion.get("flip_horizontal"))  # each member also sees the mirrored photo
        self.pre_filter_conf = float(self.fusion["pre_filter_conf"])  # the thresholds were calibrated at this value
        self.thresholds = dict(spec["thresholds"])
        self.class_names = dict(CLASS_NAMES)
        digests = {}
        for member in self.members:  # every file is hashed before any of them is unpickled
            path = member_path(member)
            if not path.is_file():
                raise FileNotFoundError(f"Ensemble member missing: {path}. Run tools/provision_midterm_model.py --artifact ensemble")
            digests[member["name"]] = file_sha256(path)
        wrong = [m["name"] for m in self.members if digests[m["name"]] != m["sha256"]]
        self.model_sha256 = composite_sha256([{"name": m["name"], "sha256": digests[m["name"]]} for m in self.members],
                                             self.mirrored)
        self.pinned = not wrong and self.model_sha256 == spec["sha256"]
        if not self.pinned:
            if os.environ.get("AEGIS_ALLOW_UNPINNED_MODELS") != "1":
                raise RuntimeError(f"Ensemble member(s) {wrong or 'set'} differ from {manifest}. Restore the released files, "
                                   "or set AEGIS_ALLOW_UNPINNED_MODELS=1 to try a candidate.")
            logging.getLogger(__name__).warning("Ensemble differs from %s; running unpinned", manifest)
        self.models = []
        for member in self.members:
            path = member_path(member)
            model = YOLO(str(path))
            if file_sha256(path) != digests[member["name"]]:
                raise RuntimeError("Ensemble member changed during loading")
            if model.names != CLASS_NAMES:
                raise ValueError(f"Member {member['name']} class mapping differs from the API contract")
            self.models.append((model, int(member["imgsz"])))
        self.model_version = spec["version"] if self.pinned else "aegis-detector-ensemble-candidate"
        self.model_name = f"yolo11 ensemble ({len(self.members)} models{', mirrored' if self.mirrored else ''})"
        self.imgsz = "/".join(sorted({str(m['imgsz']) for m in self.members}))
        self.checkpoint_label = manifest
        self.device = "cuda:0" if torch.cuda.is_available() else "cpu"
        self.lock = threading.Lock()

    def predict(self, pixels, conf=0.15):
        source = np.ascontiguousarray(pixels[:, :, ::-1])
        views = [(source, False)]
        if self.mirrored:
            views.append((np.ascontiguousarray(source[:, ::-1]), True))
        per_model = []  # one entry per model and view; agreement is counted over all of them
        with self.lock:
            for model, size in self.models:
                for view, flipped in views:
                    r = model.predict(source=view, imgsz=size, conf=self.pre_filter_conf, iou=self.fusion["predict_iou"],
                                      max_det=self.fusion["max_det"], device=0 if self.device == "cuda:0" else "cpu",
                                      quantize=None, verbose=False)[0].boxes
                    xyxy = r.xyxy.cpu().numpy()
                    if flipped:
                        xyxy = xyxy[:, [2, 1, 0, 3]] * [-1, 1, -1, 1] + [source.shape[1], 0, source.shape[1], 0]
                    per_model.append((xyxy, r.conf.cpu().numpy(), r.cls.cpu().numpy().astype(int)))
        boxes, scores, classes = fuse(per_model, self.fusion["iou"])
        return [{"class_id": int(c), "confidence": float(s), "xyxy": b.tolist()}
                for b, s, c in zip(boxes, scores, classes) if s >= conf]
