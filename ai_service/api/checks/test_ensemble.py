import hashlib
import importlib.util
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import torch

spec = importlib.util.spec_from_file_location('ensemble_app', Path(__file__).resolve().parents[1] / 'app.py')
api = importlib.util.module_from_spec(spec); spec.loader.exec_module(api)
import ensemble_detector as ens  # app.py put the api directory on sys.path
from diagnosis import DiagnosisPipeline

NAMES = {0: 'rice_blast', 1: 'brown_spot', 2: 'sheath_blight'}


def one(box, conf, cls):
    return np.array([box], dtype=float), np.array([conf]), np.array([cls])


NOTHING = (np.zeros((0, 4)), np.zeros(0), np.zeros(0, dtype=int))


class FuseTests(unittest.TestCase):
    def test_agreeing_models_keep_their_score(self):
        boxes, scores, classes = ens.fuse([one([10, 10, 50, 50], 0.8, 1), one([12, 10, 52, 50], 0.6, 1)])
        self.assertEqual((len(boxes), classes.tolist()), (1, [1]))
        self.assertAlmostEqual(float(scores[0]), 0.7)
        self.assertAlmostEqual(float(boxes[0][0]), (10 * 0.8 + 12 * 0.6) / 1.4)  # score-weighted box

    def test_a_box_only_one_model_sees_ranks_lower(self):
        scores = ens.fuse([one([10, 10, 50, 50], 0.8, 1), NOTHING, NOTHING, NOTHING, NOTHING])[1]
        self.assertAlmostEqual(float(scores[0]), 0.8 / 5)

    def test_different_classes_are_never_merged(self):
        boxes, scores, classes = ens.fuse([one([10, 10, 50, 50], 0.8, 0), one([10, 10, 50, 50], 0.7, 2)])
        self.assertEqual(sorted(classes.tolist()), [0, 2])
        self.assertEqual(len(boxes), 2)

    def test_distant_boxes_stay_separate_and_empty_input_is_empty(self):
        self.assertEqual(len(ens.fuse([one([0, 0, 20, 20], 0.5, 1), one([200, 200, 240, 240], 0.5, 1)])[0]), 2)
        boxes, scores, classes = ens.fuse([NOTHING, NOTHING])
        self.assertEqual((boxes.shape, len(scores), len(classes)), ((0, 4), 0, 0))


class CompositeTests(unittest.TestCase):
    def test_pin_depends_on_every_member_and_their_order(self):
        a, b = {'name': 'a', 'sha256': '1' * 64}, {'name': 'b', 'sha256': '2' * 64}
        self.assertEqual(ens.composite_sha256([a, b]), hashlib.sha256(f"a:{'1' * 64}\nb:{'2' * 64}\n".encode()).hexdigest())
        self.assertNotEqual(ens.composite_sha256([a, b]), ens.composite_sha256([b, a]))
        self.assertNotEqual(ens.composite_sha256([a, b]), ens.composite_sha256([a, dict(b, sha256='3' * 64)]))

    def test_mirroring_is_part_of_the_pin(self):
        members = [{'name': 'a', 'sha256': '1' * 64}]
        self.assertNotEqual(ens.composite_sha256(members), ens.composite_sha256(members, True))

    def test_shipped_manifest_is_consistent(self):
        spec_ = ens.read_manifest('ensemble.json')
        self.assertEqual(ens.composite_sha256(spec_['members'], spec_['fusion']['flip_horizontal']), spec_['sha256'])
        self.assertEqual(len({m['target'] for m in spec_['members']}), len(spec_['members']))
        self.assertEqual(spec_['thresholds'], {'disease_conf_min': 0.15, 'uncertain_conf_min': 0.08})
        for member in spec_['members']:
            self.assertEqual(len(member['sha256']), 64)
            self.assertTrue(member['target'].startswith('ai_service/experiments/'))


class FakeYOLO:
    """Returns a fixed answer per file, so each member can disagree."""
    answers = {}

    def __init__(self, path):
        self.path, self.names = Path(path), dict(NAMES)

    def predict(self, **kwargs):
        boxes, conf, cls = self.answers.get(self.path.name, NOTHING)
        return [types.SimpleNamespace(boxes=types.SimpleNamespace(
            xyxy=torch.tensor(np.asarray(boxes, dtype=float).reshape(-1, 4)), conf=torch.tensor(conf),
            cls=torch.tensor(cls)))]


class LoadingTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        (self.root / 'experiments').mkdir()
        self.members = []
        for name in ('m1', 'm2'):
            data = name.encode()
            (self.root / 'experiments' / f'{name}.pt').write_bytes(data)
            self.members.append({'name': name, 'imgsz': 640, 'target': f'ai_service/experiments/{name}.pt',
                                 'sha256': hashlib.sha256(data).hexdigest()})
        self.spec = {'version': 'ensemble-test', 'sha256': ens.composite_sha256(self.members), 'members': self.members,
                     'fusion': {'iou': 0.55, 'pre_filter_conf': 0.001, 'predict_iou': 0.7, 'max_det': 300},
                     'thresholds': {'disease_conf_min': 0.15, 'uncertain_conf_min': 0.08}}
        fake = types.ModuleType('ultralytics'); fake.YOLO = FakeYOLO
        patches = [patch.object(ens, 'ROOT', self.root), patch.object(ens, 'read_manifest', lambda _: self.spec),
                   patch.dict(sys.modules, {'ultralytics': fake}),
                   patch.dict(os.environ, {}, clear=False)]
        for p in patches:
            p.start(); self.addCleanup(p.stop)
        os.environ.pop('AEGIS_ALLOW_UNPINNED_MODELS', None)
        FakeYOLO.answers = {}

    def test_released_files_load_as_pinned(self):
        detector = ens.EnsembleDetector()
        self.assertEqual((detector.pinned, detector.model_version, detector.model_sha256),
                         (True, 'ensemble-test', self.spec['sha256']))
        self.assertEqual(detector.thresholds, {'disease_conf_min': 0.15, 'uncertain_conf_min': 0.08})

    def test_a_changed_member_stops_startup_unless_allowed(self):
        (self.root / 'experiments' / 'm2.pt').write_bytes(b'tampered')
        with self.assertRaisesRegex(RuntimeError, 'm2'):
            ens.EnsembleDetector()
        os.environ['AEGIS_ALLOW_UNPINNED_MODELS'] = '1'
        detector = ens.EnsembleDetector()
        self.assertEqual((detector.pinned, detector.model_version), (False, 'aegis-detector-ensemble-candidate'))
        self.assertNotEqual(detector.model_sha256, self.spec['sha256'])

    def test_missing_member_names_the_fix(self):
        (self.root / 'experiments' / 'm1.pt').unlink()
        with self.assertRaisesRegex(FileNotFoundError, '--artifact ensemble'):
            ens.EnsembleDetector()

    def test_predict_fuses_members_and_filters_by_conf(self):
        FakeYOLO.answers = {'m1.pt': one([10, 10, 50, 50], 0.4, 1), 'm2.pt': one([11, 10, 51, 50], 0.2, 1)}
        detector = ens.EnsembleDetector()
        pixels = np.zeros((64, 64, 3), dtype=np.uint8)
        out = detector.predict(pixels, conf=0.15)
        self.assertEqual([(d['class_id'], round(d['confidence'], 3)) for d in out], [(1, 0.3)])
        self.assertEqual(detector.predict(pixels, conf=0.35), [])

    def test_mirrored_boxes_come_back_in_the_photos_coordinates(self):
        self.spec['fusion']['flip_horizontal'] = True
        self.spec['sha256'] = ens.composite_sha256(self.members, True)
        seen = []

        class Mirror(FakeYOLO):
            def predict(self, **kwargs):
                left = kwargs['source'][0, 0, 0] == 255  # the marked corner is on the left only in the original
                seen.append(bool(left))
                box = [10, 10, 30, 30] if left else [70, 10, 90, 30]  # the same lesion, mirrored in a 100 px photo
                return [types.SimpleNamespace(boxes=types.SimpleNamespace(
                    xyxy=torch.tensor([box], dtype=torch.float64), conf=torch.tensor([0.4]), cls=torch.tensor([1])))]

        sys.modules['ultralytics'].YOLO = Mirror
        pixels = np.zeros((50, 100, 3), dtype=np.uint8)
        pixels[0, 0] = 255
        detector = ens.EnsembleDetector()
        out = detector.predict(pixels, conf=0.15)
        self.assertEqual((seen, detector.pinned), ([True, False, True, False], True))
        self.assertEqual([(d['xyxy'], round(d['confidence'], 3)) for d in out], [([10, 10, 30, 30], 0.4)])

    def test_pipeline_uses_the_detectors_own_thresholds(self):
        FakeYOLO.answers = {'m1.pt': one([10, 10, 50, 50], 0.34, 1), 'm2.pt': one([10, 10, 50, 50], 0.34, 1)}
        detector = ens.EnsembleDetector()
        FakeYOLO.answers = {'m1.pt': one([10, 10, 50, 50], 0.2, 1), 'm2.pt': one([10, 10, 50, 50], 0.2, 1)}  # fused 0.2

        class Gate:
            method = 'fake'
            def classify(self, pixels): return {'rice_probability': 0.99, 'probabilities': [0.01, 0.99]}

        rng = np.random.default_rng(0)
        pixels = rng.integers(0, 255, (128, 128, 3), dtype=np.uint8)
        result = DiagnosisPipeline(detector, Gate()).run(pixels)
        self.assertEqual(result['status'], 'disease_detected')  # 0.2 >= 0.15; a single model's 0.25 would say uncertain
        self.assertEqual(DiagnosisPipeline(detector, Gate()).t['uncertain_conf_min'], 0.08)
        explicit = DiagnosisPipeline(detector, Gate(), {'disease_conf_min': 0.5}).run(pixels)
        self.assertEqual(explicit['status'], 'uncertain_lesion')


class BuildDetectorTests(unittest.TestCase):
    def test_auto_falls_back_to_v4_when_the_ensemble_is_not_installed(self):
        with tempfile.TemporaryDirectory() as empty, patch.object(ens, 'ROOT', Path(empty)), \
                patch.dict(os.environ, {'AEGIS_DETECTOR': 'auto'}), patch.object(api, 'Detector', lambda: 'v4'):
            self.assertEqual(api.build_detector(), 'v4')

    def test_single_never_touches_the_ensemble_and_a_bad_value_is_refused(self):
        with patch.dict(os.environ, {'AEGIS_DETECTOR': 'single'}), patch.object(api, 'Detector', lambda: 'v4'):
            self.assertEqual(api.build_detector(), 'v4')
        with patch.dict(os.environ, {'AEGIS_DETECTOR': 'nonsense'}):
            with self.assertRaises(ValueError):
                api.build_detector()

    def test_health_reports_the_ensemble_threshold(self):
        class Det:
            model_sha256, device, model_version, checkpoint_label = 'c' * 64, 'cpu', 'ensemble-test', 'ensemble.json'
            thresholds = {'disease_conf_min': 0.15, 'uncertain_conf_min': 0.08}
            imgsz, model_name = '640/1024', 'yolo11 ensemble (5 models)'
            def predict(self, pixels, conf=0.15): return []

        health = api.create_app(Det()).test_client().get('/health').json
        self.assertEqual((health['confidence_threshold'], health['imgsz'], health['model']),
                         (0.15, '640/1024', 'yolo11 ensemble (5 models)'))


if __name__ == '__main__':
    unittest.main()
