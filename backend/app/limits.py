"""Repository-backed fixed-window limits and process-local admission control."""
import hashlib
import sqlite3
import time
from functools import wraps
from threading import BoundedSemaphore

from flask import current_app, g, jsonify, request

from .repositories import repository as connect


def rejection(code, message, status, retry_after):
    response = jsonify(success=False, error={'code': code, 'message': message})
    response.status_code = status
    response.headers['Retry-After'] = str(max(1, int(retry_after)))
    return response


def consume(config, scope, identity, limit, now=None):
    """Atomic counter; rejected requests do not extend or increment the window."""
    now = time.time() if now is None else now
    window = config['RATE_WINDOW_SECONDS']
    start = int(now // window) * window
    expires = start + window
    key = hashlib.sha256((scope + '\0' + identity).encode()).hexdigest()
    with connect(config) as db:
        return db.consume_limit(key, start, expires, limit, now, config['RATE_MAX_BUCKETS'])


def check_limit(scope, identity, config_key):
    try:
        allowed, retry = consume(current_app.config, scope, identity, current_app.config[config_key])
    except sqlite3.Error:
        current_app.logger.exception('Limiter unavailable request_id=%s', g.request_id)
        return rejection('rate_limiter_unavailable', 'Chưa thể kiểm tra giới hạn request; vui lòng thử lại.', 503, 1)
    if not allowed:
        return rejection('rate_limit_exceeded', 'Bạn đã gửi quá nhiều request; vui lòng thử lại sau.', 429, retry)
    return None


def limit_auth(action):
    def decorate(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            # Do not trust X-Forwarded-For without a separately configured trusted proxy.
            limited = check_limit(action + '_ip', request.remote_addr or 'unknown',
                                  'LOGIN_IP_LIMIT' if action == 'login' else 'REGISTER_IP_LIMIT')
            return limited if limited is not None else view(*args, **kwargs)
        return wrapped
    return decorate


def limit_detection(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        limited = check_limit('detect_user', g.user['id'], 'DETECT_USER_LIMIT')
        if limited is not None:
            return limited
        gate = current_app.extensions['inference_gate']
        if not gate.acquire(blocking=False):
            return rejection('backend_busy', 'Hệ thống đang xử lý đủ số ảnh; vui lòng thử lại.', 503, 1)
        try:
            return view(*args, **kwargs)
        finally:
            gate.release()
    return wrapped


def init_limits(app):
    for key in ['RATE_WINDOW_SECONDS','LOGIN_IP_LIMIT','LOGIN_ACCOUNT_LIMIT','REGISTER_IP_LIMIT',
                'DETECT_USER_LIMIT','BACKEND_MAX_INFLIGHT','RATE_MAX_BUCKETS','FARM_WRITE_LIMIT',
                'OTP_SEND_LIMIT','OTP_VERIFY_LIMIT']:
        if type(app.config[key]) is not int or app.config[key] < 1:
            raise ValueError(f'{key} must be a positive integer')
    # A shorter lifetime would expire a reservation while its AI call is still running.
    ttl, longest_call = app.config['IDEMPOTENCY_RUNNING_TTL_SECONDS'], (
        app.config['AI_CONNECT_TIMEOUT'] + app.config['AI_READ_TIMEOUT'])
    if type(ttl) is not int or ttl <= longest_call:
        raise ValueError(f'IDEMPOTENCY_RUNNING_TTL_SECONDS must be an integer above the AI timeouts ({longest_call} s)')
    app.extensions['inference_gate'] = BoundedSemaphore(app.config['BACKEND_MAX_INFLIGHT'])
