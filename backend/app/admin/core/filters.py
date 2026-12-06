"""Bộ lọc dùng chung cho nhiều danh sách."""
from datetime import datetime

from flask import request

from .security import ApiError


def time_arg(name):
    """Mốc thời gian ISO 8601 trên query string, giữ nguyên chuỗi cho SQL; rỗng là không lọc."""
    raw = request.args.get(name)
    if not raw:
        return None
    try:
        datetime.fromisoformat(raw.replace('Z', '+00:00'))
    except ValueError:
        raise ApiError('invalid_filter', f'{name} phải là ngày hoặc thời điểm ISO 8601.', 422)
    return raw


def like(value):
    """Chuỗi LIKE an toàn: ký tự đặc biệt của LIKE được coi là chữ thường."""
    escaped = value.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    return '%' + escaped + '%'


def user_clause(alias='u'):
    """Lọc theo tên hoặc email của người dùng (chủ sở hữu); `alias` là bí danh bảng users trong câu SQL."""
    return f'({alias}.full_name LIKE %s OR {alias}.email LIKE %s)'
