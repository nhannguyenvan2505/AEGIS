"""One command: is a candidate detector at least as good as the one being served?

    python compare_candidate.py --data <V4-style dataset folder> --unseen <folder> --candidate <candidate.json | best.pt>

Both sides answer through the service code, one photo at a time:
  --data    images/test + labels/test (YOLO boxes) -> mAP@0.5, per disease
  --unseen  sub-folders rice_blast/ brown_spot/ sheath_blight/ other/ healthy/ of photos the model never
            trained on, labelled per photo -> right disease named, and disease named where there is none
Exit 0 = every rule passes, 1 = a rule fails, 2 = no verdict (criteria still a draft).
Rules compare point estimates on these two sets only; they say nothing about other fields.
"""
import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

import numpy as np

DISEASES = ("rice_blast", "brown_spot", "sheath_blight")
NOT_OURS = ("other", "healthy")
SUFFIXES = {".jpg", ".jpeg", ".png"}
IOUS = np.linspace(0.5, 0.95, 10)
HERE = Path(__file__).resolve().parent
DEFAULT_CRITERIA = HERE / "candidate_criteria.json"


def photos(folder):
    return sorted(p for p in Path(folder).iterdir() if p.suffix.lower() in SUFFIXES) if Path(folder).is_dir() else []


def match(boxes, classes, truth_classes, truth_boxes):
    """Which predictions hit a labelled box at each IoU level (same matching as the Ultralytics validator)."""
    correct = np.zeros((len(boxes), len(IOUS)), bool)
    if not len(boxes) or not len(truth_boxes):
        return correct
    lt = np.maximum(truth_boxes[:, None, :2], boxes[None, :, :2])
    rb = np.minimum(truth_boxes[:, None, 2:], boxes[None, :, 2:])
    inter = np.prod(np.clip(rb - lt, 0, None), 2)
    area = lambda x: np.prod(x[:, 2:] - x[:, :2], 1)
    overlap = inter / (area(truth_boxes)[:, None] + area(boxes)[None, :] - inter + 1e-9)
    overlap = overlap * (truth_classes[:, None] == classes[None, :])
    for i, level in enumerate(IOUS):
        hits = np.argwhere(overlap >= level)
        if len(hits):
            hits = hits[overlap[hits[:, 0], hits[:, 1]].argsort()[::-1]]
            hits = hits[np.unique(hits[:, 1], return_index=True)[1]]
            hits = hits[np.unique(hits[:, 0], return_index=True)[1]]
            correct[hits[:, 1], i] = True
    return correct


def top_disease(detections):
    return DISEASES[max(detections, key=lambda d: d["confidence"])["class_id"]] if detections else None


def tally(answers):
    """answers: (folder label, disease named or None). Counts the two things a user would notice."""
    sick = [(truth, said) for truth, said in answers if truth in DISEASES]
    well = [said for truth, said in answers if truth in NOT_OURS]
    return {"sick": len(sick), "correct": sum(truth == said for truth, said in sick),
            "not_ours": len(well), "false_disease": sum(said is not None for said in well)}


def judge(base, cand, c):
    """Yield (rule, passed, current value, candidate value, limit)."""
    eps = 1e-9
    limit = base["map50"] - c["map50_max_drop_pp"] / 100
    yield "mAP50", cand["map50"] >= limit - eps, base["map50"], cand["map50"], limit
    for name in DISEASES:
        limit = base["per_class"][name] - c["class_max_drop_pp"] / 100
        yield f"mAP50 {name}", cand["per_class"][name] >= limit - eps, base["per_class"][name], cand["per_class"][name], limit
    for rule, key, total, sign, allowed in (
            ("unseen correct", "correct", "sick", -1, c["unseen_correct_max_drop_pp"]),
            ("unseen false disease", "false_disease", "not_ours", 1, c["unseen_false_max_rise_pp"])):
        old, new = (r["unseen"][key] / r["unseen"][total] if r["unseen"][total] else 0.0 for r in (base, cand))
        limit = old + sign * allowed / 100
        yield rule, new >= limit - eps if sign < 0 else new <= limit + eps, old, new, limit


def load(spec, service):
    """The served ensemble (None), a candidate manifest in the same format, or a single weights file."""
    sys.path.insert(0, str(service / "api"))
    if spec is None or str(spec).endswith(".json"):
        os.environ["AEGIS_ALLOW_UNPINNED_MODELS"] = "1" if spec else os.environ.get("AEGIS_ALLOW_UNPINNED_MODELS", "0")
        from ensemble_detector import EnsembleDetector
        return EnsembleDetector(str(Path(spec).resolve()) if spec else "ensemble.json")
    from ultralytics import YOLO
    model = YOLO(str(spec))
    if model.names != dict(enumerate(DISEASES)):
        raise SystemExit(f"{spec}: class mapping differs from the service's three diseases")

    class Single:
        model_sha256 = hashlib.sha256(Path(spec).read_bytes()).hexdigest()
        thresholds = {"disease_conf_min": 0.15}

        def predict(self, pixels, conf):
            boxes = model.predict(source=np.ascontiguousarray(pixels[:, :, ::-1]), imgsz=640, conf=conf,
                                  verbose=False)[0].boxes
            return [{"class_id": int(k), "confidence": float(s), "xyxy": b} for k, s, b in
                    zip(boxes.cls.tolist(), boxes.conf.tolist(), boxes.xyxy.tolist())]

    return Single()


def measure(detector, data, unseen, progress=print):
    from PIL import Image, ImageOps
    from ultralytics.utils.metrics import ap_per_class

    def pixels(path):
        with Image.open(path) as source:
            return np.asarray(ImageOps.exif_transpose(source).convert("RGB"))

    hits, scores, predicted, labelled = [], [], [], []
    test = photos(Path(data) / "images" / "test")
    for number, path in enumerate(test, 1):
        image = pixels(path)
        height, width = image.shape[:2]
        label = Path(data) / "labels" / "test" / f"{path.stem}.txt"
        rows = [line.split() for line in label.read_text().splitlines() if line.strip()] if label.exists() else []
        a = np.array(rows, dtype=float).reshape(-1, 5)
        cx, cy, w, h = a[:, 1] * width, a[:, 2] * height, a[:, 3] * width, a[:, 4] * height
        truth_classes, truth_boxes = a[:, 0].astype(int), np.stack([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], 1)
        found = detector.predict(image, conf=0.001)
        boxes = np.array([d["xyxy"] for d in found], dtype=float).reshape(-1, 4)
        classes = np.array([d["class_id"] for d in found], dtype=int)
        hits.append(match(boxes, classes, truth_classes, truth_boxes))
        scores.append(np.array([d["confidence"] for d in found]))
        predicted.append(classes)
        labelled.append(truth_classes)
        if number % 100 == 0:
            progress(f"  test {number}/{len(test)}")
    labelled = np.concatenate(labelled)
    if sorted(set(labelled.tolist())) != [0, 1, 2]:
        raise SystemExit("The test set must label all three diseases.")
    ap = ap_per_class(np.concatenate(hits), np.concatenate(scores), np.concatenate(predicted), labelled)[5]

    answers = []
    for truth in DISEASES + NOT_OURS:
        for path in photos(Path(unseen) / truth):
            found = detector.predict(pixels(path), conf=detector.thresholds["disease_conf_min"])
            answers.append((truth, top_disease(found)))
            if len(answers) % 100 == 0:
                progress(f"  unseen {len(answers)}")
    if not answers:
        raise SystemExit(f"{unseen}: no photos in sub-folders {', '.join(DISEASES + NOT_OURS)}")
    return {"model_sha256": detector.model_sha256, "test_images": len(test), "map50": float(ap[:, 0].mean()),
            "per_class": {name: float(ap[i, 0]) for i, name in enumerate(DISEASES)}, "unseen": tally(answers)}


def fingerprint(data, unseen):
    """Names and sizes of every scored file, so a cached baseline is never reused on other data."""
    files = [p for root in (Path(data) / "images" / "test", Path(data) / "labels" / "test", Path(unseen))
             for p in sorted(root.rglob("*")) if p.is_file()]
    text = "".join(f"{p.parent.name}/{p.name}:{p.stat().st_size}:{p.stat().st_mtime_ns}\n" for p in files)
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, required=True)
    ap.add_argument("--unseen", type=Path, required=True)
    ap.add_argument("--candidate", type=Path, required=True)
    ap.add_argument("--criteria", type=Path, default=DEFAULT_CRITERIA)
    ap.add_argument("--reports", type=Path, default=Path("reports"), help="where results are kept")
    ap.add_argument("--service", type=Path, default=HERE.parent, help="ai_service folder that holds the weights")
    a = ap.parse_args()
    criteria = json.loads(a.criteria.read_text(encoding="utf-8"))
    a.reports.mkdir(parents=True, exist_ok=True)
    key = fingerprint(a.data, a.unseen)
    results = {}
    for side, spec in (("current", None), ("candidate", a.candidate)):
        detector = load(spec, a.service.resolve())
        report = a.reports / f"{detector.model_sha256[:12]}_{key}.json"
        if report.exists():
            results[side] = json.loads(report.read_text(encoding="utf-8"))
            print(f"{side}: reusing {report.name}")
        else:
            print(f"{side}: scoring ...", flush=True)
            results[side] = measure(detector, a.data, a.unseen, lambda text: print(text, flush=True))
            report.write_text(json.dumps(results[side], indent=1), encoding="utf-8")
    base, cand = results["current"], results["candidate"]
    rows = list(judge(base, cand, criteria))
    print(f"\ntest images {base['test_images']}, unseen sick {base['unseen']['sick']}, not ours {base['unseen']['not_ours']}")
    for rule, passed, old, new, limit in rows:
        print(f"{'pass' if passed else 'FAIL'}  {rule:24s} current={old:.4f}  candidate={new:.4f}  limit={limit:.4f}")
    if criteria.get("status") != "approved" or not criteria.get("approved_by") or not criteria.get("approved_on"):
        print("NO VERDICT: the criteria are still a draft; approve and commit them before judging a candidate.")
        sys.exit(2)
    passed = all(row[1] for row in rows)
    print("VERDICT:", "PASS" if passed else "FAIL")
    sys.exit(0 if passed else 1)


if __name__ == "__main__":
    main()
