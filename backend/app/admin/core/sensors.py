"""Các loại cảm biến của một ruộng. Dùng chung cho thiết bị và trang ruộng.

Có 4 thông số đo (MEASURES). Một thiết bị có thể đo một thông số, hoặc là thiết bị tích hợp `air_climate`
đo cùng lúc nhiệt độ và độ ẩm không khí (COVERS). Trong một ruộng, thiết bị tích hợp và cảm biến rời của cùng
thông số loại trừ nhau (xem `conflicting`).
"""

MEASURES = ('temperature', 'humidity', 'soil_ph', 'rainfall')
SENSOR_TYPES = MEASURES + ('air_climate',)
SENSOR_LABELS = {'temperature': 'Nhiệt độ', 'humidity': 'Độ ẩm không khí', 'soil_ph': 'pH đất', 'rainfall': 'Lượng mưa',
                 'air_climate': 'Nhiệt độ & độ ẩm không khí'}
COVERS = {'air_climate': ('temperature', 'humidity')}


def measures_of(sensor_type):
    """Các thông số mà một loại thiết bị đo được."""
    return COVERS.get(sensor_type, (sensor_type,))


def conflicting(sensor_type):
    """Các loại không được cùng có trong một ruộng với `sensor_type` (gồm chính nó)."""
    mine = set(measures_of(sensor_type))
    return tuple(t for t in SENSOR_TYPES if mine & set(measures_of(t)))


def slots(installed):
    """installed: các sensor_type đang có ở ruộng -> số thông số đã có thiết bị đo, và danh sách còn thiếu."""
    have = {m for t in installed if t in SENSOR_TYPES for m in measures_of(t)}
    return {'expected': len(MEASURES), 'installed': len(have), 'missing': [m for m in MEASURES if m not in have]}
