"""The Backend keeps a copy of the AI service's fixed diagnosis sentences; the two must not drift apart."""
import ast
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.storage import DIAGNOSIS_MESSAGES

# The Backend environment has no numpy, so the AI module is not imported: read its MESSAGES literal.
_tree = ast.parse((Path(__file__).resolve().parents[2] / 'ai_service/api/diagnosis.py').read_text(encoding='utf-8'))
MESSAGES = next(ast.literal_eval(node.value) for node in _tree.body
                if isinstance(node, ast.Assign) and node.targets[0].id == 'MESSAGES')


class DiagnosisMessageTests(unittest.TestCase):
    def test_backend_copy_matches_the_ai_service(self):
        for status, message in DIAGNOSIS_MESSAGES.items():
            self.assertEqual(message, MESSAGES[status], status)

    def test_every_answer_that_names_or_clears_a_disease_states_the_scope(self):
        for status in ('healthy', 'uncertain_lesion', 'disease_detected'):
            self.assertIn('chỉ nhận diện 3 bệnh', MESSAGES[status])
        for status in ('rejected_poor_quality', 'rejected_non_rice', 'rejected_uncertain_scope'):
            self.assertNotIn('chỉ nhận diện 3 bệnh', MESSAGES[status])


if __name__ == '__main__':
    unittest.main()
