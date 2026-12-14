import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from PIL import Image

import label_training_images as tool

ONE, TWO = '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222'


class LabelTrainingImagesTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        photo = io.BytesIO()
        Image.new('RGB', (200, 100)).save(photo, 'JPEG')
        self.archive = self.root / 'export.zip'
        with zipfile.ZipFile(self.archive, 'w') as zipped:
            for name in (f'images/{ONE}.jpg', f'images/{TWO}.jpg', '../escape.jpg', 'manifest.json'):
                zipped.writestr(name, photo.getvalue())
        self.out = self.root / 'work'

    def test_page_takes_only_export_images_and_labels_follow_the_drawing(self):
        self.assertEqual(tool.make_page(self.archive, self.out), 2)
        self.assertFalse((self.root / 'escape.jpg').exists())
        self.assertTrue((self.out / 'index.html').is_file())
        drawn = self.root / 'khung.json'
        drawn.write_text(json.dumps({
            f'{ONE}.jpg': {'done': True, 'skip': False, 'boxes': [[2, 20, 10, 60, 50]]},
            f'{TWO}.jpg': {'done': True, 'skip': True, 'boxes': []},
            '../x.jpg': {'done': True, 'boxes': [[0, 1, 1, 2, 2]]}}), encoding='utf-8')
        self.assertEqual(tool.make_labels(self.out, drawn), 1)
        self.assertEqual((self.out / 'nhan' / f'{ONE}.txt').read_text(), '2 0.200000 0.300000 0.200000 0.400000\n')
        with self.assertRaises(SystemExit):
            tool.make_page(self.archive, self.out)


if __name__ == '__main__':
    unittest.main()
