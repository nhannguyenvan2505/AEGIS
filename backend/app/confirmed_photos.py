"""Ảnh quản trị viên đã xác nhận bệnh: quét lại đúng ảnh đó thì trả kèm nhãn đã xác nhận.

Đây là tra cứu ảnh, không phải model học: chỉ khớp cùng một bức ảnh (kể cả bị nén hoặc thu nhỏ),
chụp lại cùng chiếc lá thì không khớp. Chỉ dùng ảnh mà chủ ảnh còn đang đồng ý.
"""
import io
import logging

from PIL import Image, ImageChops, ImageOps, ImageStat

from .repositories import repository

logger = logging.getLogger(__name__)
SIZE = (64, 64)
# Đo 14/12 trên 4.235 ảnh: bản nén/thu nhỏ một nửa lệch tối đa 1,06 (thu còn một phần tư: p99 2,73);
# hai ảnh khác nhau gần nhất lệch 3,8.
MAX_DIFFERENCE = 2.5
LABELS = ('rice_blast', 'brown_spot', 'sheath_blight', 'healthy', 'other')


NAMES = {'rice_blast': 'Đạo ôn', 'brown_spot': 'Đốm nâu', 'sheath_blight': 'Khô vằn',
         'healthy': 'Lá không có bệnh', 'other': 'Bệnh khác, ngoài ba bệnh hệ thống nhận diện'}


def answer(body, confirmed):
    """Câu trả lời cho ảnh đã xác nhận: bỏ vùng bệnh AI đoán, nói đúng nhãn quản trị viên chọn.

    App cũ không đọc trường `confirmed`, nên nhãn phải nằm cả trong `detections` và `diagnosis`.
    Không dựng vùng bệnh hay độ tin cậy giả cho nhãn mới.
    """
    label = confirmed['label']
    return {**body, 'confirmed': confirmed, 'detections': [], 'diagnosis': {
        **(body.get('diagnosis') or {}),
        'status': 'healthy' if label == 'healthy' else 'uncertain_lesion',
        'message': f'Quản trị viên đã xác nhận cho đúng ảnh này: {NAMES[label]}.'}}


def fingerprint(source):
    """(ảnh thu nhỏ 64x64 RGB, tỉ lệ rộng/cao) của bytes hoặc đường dẫn ảnh; None nếu không đọc được."""
    try:
        with Image.open(io.BytesIO(source) if isinstance(source, bytes) else source) as opened:
            image = ImageOps.exif_transpose(opened).convert('RGB')
        return image.resize(SIZE, Image.Resampling.BOX).tobytes(), image.width / image.height
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        return None


def difference(a, b):
    images = [Image.frombytes('RGB', SIZE, data) for data in (a, b)]
    return sum(ImageStat.Stat(ImageChops.difference(*images)).mean) / 3


def closest(print_, rows):
    """Dòng khớp nhất, hoặc None. Cùng ảnh được xác nhận nhiều lần thì lấy lần mới nhất."""
    thumb, ratio = print_
    matches = [(difference(thumb, bytes(row['thumbnail'])), row) for row in rows
               if abs(row['aspect_ratio'] / ratio - 1) < 0.02]
    matches = [(d, row) for d, row in matches if d < MAX_DIFFERENCE]
    if not matches:
        return None
    return max((row for _, row in matches), key=lambda row: row['confirmed_at'])


def find(config, payload):
    """{'label', 'confirmed_at'} nếu ảnh này đã được xác nhận. Lỗi tra cứu không được làm hỏng lượt quét."""
    if payload is None or config['STORAGE_BACKEND'] != 'mysql':  # trang duyệt ảnh chỉ chạy trên MySQL
        return None
    try:
        with repository(config) as db:
            rows = db.confirmed_photos()
        print_ = fingerprint(payload) if rows else None
        row = closest(print_, rows) if print_ else None
    except Exception:  # tra cứu phụ: mất nó chỉ mất nhãn xác nhận, kết quả AI vẫn phải trả
        logger.warning('Cannot look up confirmed photos', exc_info=True)
        return None
    return None if row is None else {'label': row['label'], 'confirmed_at': row['confirmed_at']}
