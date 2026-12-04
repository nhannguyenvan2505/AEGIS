"""Score the whole /v2 pipeline on a hand-collected stress set (never used for training).

    python eval_stress_set.py DIR [--gate-weights best.pt] [--csv out.csv]

DIR/<group>/<image>. The group name says what should happen:
    rice_*     the gatekeeper should let the photo through
    nonrice_*  the photo should be rejected as not rice or uncertain
A photo stopped by the quality check never reached the gatekeeper and is counted apart.
Passing the gate says nothing about whether the disease name is right.
"""
import argparse
import csv
import sys
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))
from app import Detector, decode_image  # noqa: E402
from diagnosis import DiagnosisPipeline, YoloClsGatekeeper, build_gatekeeper  # noqa: E402

EXT = {".jpg", ".jpeg", ".png", ".webp"}
GATE_REJECTED = {"rejected_non_rice", "rejected_uncertain_scope"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("root", type=Path)
    ap.add_argument("--gate-weights", help="candidate gatekeeper; default is the one the service would load")
    ap.add_argument("--csv", type=Path)
    a = ap.parse_args()

    groups = sorted(p for p in a.root.iterdir() if p.is_dir())
    unknown = [g.name for g in groups if not g.name.startswith(("rice_", "nonrice_"))]
    if unknown:
        raise SystemExit(f"group names must start with rice_ or nonrice_: {unknown}")
    gate = YoloClsGatekeeper(a.gate_weights) if a.gate_weights else build_gatekeeper()
    if gate.method == "heuristic_fallback":
        raise SystemExit("no gatekeeper weights installed")
    pipeline = DiagnosisPipeline(Detector(), gate)

    rows = []
    for group in groups:
        for path in sorted(p for p in group.rglob("*") if p.suffix.lower() in EXT):
            try:
                result = pipeline.run(decode_image(path.read_bytes()))  # same limits as the upload API
            except (ValueError, OSError, SyntaxError) as error:
                print(f"unreadable: {path} ({error})")
                continue
            rows.append(dict(group=group.name, file=path.name, status=result["status"],
                             rice_probability=result.get("gatekeeper", {}).get("rice_probability"),
                             disease=result.get("primary_disease", "")))
    if not rows:
        raise SystemExit(f"no images under {a.root}")

    print(f"{'group':28s}{'n':>5s}{'passed':>8s}{'rejected':>10s}{'quality':>9s}{'wrong':>7s}  statuses")
    for group in groups:
        statuses = Counter(r["status"] for r in rows if r["group"] == group.name)
        n = sum(statuses.values())
        rejected = sum(statuses[s] for s in GATE_REJECTED)
        quality = statuses["rejected_poor_quality"]
        passed = n - rejected - quality
        wrong = rejected if group.name.startswith("rice_") else passed
        print(f"{group.name:28s}{n:5d}{passed:8d}{rejected:10d}{quality:9d}{wrong:7d}  {dict(statuses)}")
    if a.csv:
        with a.csv.open("w", newline="", encoding="utf-8-sig") as stream:
            writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)


if __name__ == "__main__":
    main()
