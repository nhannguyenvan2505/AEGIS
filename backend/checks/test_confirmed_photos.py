"""Nhớ ảnh đã được quản trị viên xác nhận: khớp đúng bức ảnh, không khớp ảnh khác."""
import io
import random
import sys
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.confirmed_photos import closest, find, fingerprint  # noqa: E402


def photo(seed, size=(640, 480), quality=92):
    rng = random.Random(seed)
    image = Image.new('RGB', (640, 480), (60, 120, 50))
    draw = ImageDraw.Draw(image)
    for _ in range(60):
        x, y = rng.randrange(640), rng.randrange(480)
        draw.ellipse([x, y, x + rng.randrange(20, 120), y + rng.randrange(20, 90)],
                     fill=tuple(rng.randrange(256) for _ in range(3)))
    out = io.BytesIO()
    image.resize(size).save(out, 'JPEG', quality=quality)
    return out.getvalue()


def row(data, label, moment='2026-12-14T10:00:00'):
    thumbnail, ratio = fingerprint(data)
    return dict(thumbnail=thumbnail, aspect_ratio=ratio, label=label, confirmed_at=moment)


class MatchingTests(unittest.TestCase):
    def test_the_same_photo_matches_after_recompression_and_shrinking(self):
        rows = [row(photo(1), 'rice_blast')]
        for copy in (photo(1), photo(1, quality=50), photo(1, size=(320, 240), quality=70)):
            self.assertEqual(closest(fingerprint(copy), rows)['label'], 'rice_blast')

    def test_another_photo_or_another_shape_does_not_match(self):
        rows = [row(photo(1), 'rice_blast')]
        self.assertIsNone(closest(fingerprint(photo(2)), rows))
        self.assertIsNone(closest(fingerprint(photo(1, size=(480, 480))), rows))

    def test_the_latest_confirmation_wins(self):
        rows = [row(photo(1), 'brown_spot', '2026-12-14T11:00:00'), row(photo(1), 'rice_blast')]
        self.assertEqual(closest(fingerprint(photo(1)), rows)['label'], 'brown_spot')

    def test_unreadable_bytes_and_sqlite_are_simply_not_matched(self):
        self.assertIsNone(fingerprint(b'not a picture'))
        self.assertIsNone(find(dict(STORAGE_BACKEND='sqlite'), photo(1)))


if __name__ == '__main__':
    unittest.main()
