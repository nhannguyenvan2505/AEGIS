import unittest

import numpy as np

import compare_candidate as c

CRITERIA = {"map50_max_drop_pp": 0.0, "class_max_drop_pp": 2.0,
            "unseen_correct_max_drop_pp": 0.0, "unseen_false_max_rise_pp": 1.0}


def report(map50=0.7, blast=0.7, correct=50, false=2):
    return {"map50": map50, "per_class": {"rice_blast": blast, "brown_spot": 0.7, "sheath_blight": 0.7},
            "unseen": {"sick": 100, "correct": correct, "not_ours": 100, "false_disease": false}}


def failed(candidate):
    return [rule for rule, passed, *_ in c.judge(report(), candidate, CRITERIA) if not passed]


class CompareCandidateTests(unittest.TestCase):
    def test_the_same_model_passes(self):
        self.assertEqual(failed(report()), [])

    def test_each_kind_of_regression_is_named(self):
        self.assertEqual(failed(report(map50=0.69)), ["mAP50"])
        self.assertEqual(failed(report(blast=0.67)), ["mAP50 rice_blast"])
        self.assertEqual(failed(report(correct=49)), ["unseen correct"])
        self.assertEqual(failed(report(false=4)), ["unseen false disease"])

    def test_a_box_must_overlap_and_have_the_right_disease(self):
        truth = np.array([[0, 0, 10, 10]], dtype=float)
        boxes = np.array([[0, 0, 10, 10], [0, 0, 10, 10], [50, 50, 60, 60]], dtype=float)
        hit = c.match(boxes, np.array([1, 0, 0]), np.array([0]), truth)
        self.assertEqual(hit[:, 0].tolist(), [False, True, False])

    def test_unseen_counts_right_names_and_false_alarms(self):
        found = [{"class_id": 2, "confidence": 0.2}, {"class_id": 0, "confidence": 0.9}]
        self.assertEqual(c.top_disease(found), "rice_blast")
        self.assertIsNone(c.top_disease([]))
        self.assertEqual(c.tally([("rice_blast", "rice_blast"), ("brown_spot", None),
                                  ("other", "sheath_blight"), ("healthy", None)]),
                         {"sick": 2, "correct": 1, "not_ours": 2, "false_disease": 1})


if __name__ == "__main__":
    unittest.main()
