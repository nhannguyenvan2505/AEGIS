"""Public "forgot password" flow: email an OTP, then set a new password with it.

Both endpoints are anonymous, so no response may reveal whether an email has an account.
"""
import re
import threading
import time

from flask import Blueprint, current_app, g, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from .auth import error
from .limits import check_limit
from .password_otp import (
    ensure_otp_schema,
    issue_password_otp,
    rollback_issued_otp,
    send_otp_email,
    verify_and_consume_otp,
)
from .repositories import repository as connect

password_reset = Blueprint('password_reset', __name__, url_prefix='/api/auth/forgot-password')


def _payload(fields):
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - fields:
        return None
    return data


def _email(value):
    if not isinstance(value, str):
        return None
    email = value.strip().lower()
    if len(email) > 254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
        return None
    return email


def _limited(action, email, config_key):
    """Count by caller address and by target email, whether or not the account exists."""
    return (check_limit(f'forgot_{action}_ip', request.remote_addr or 'unknown', config_key)
            or check_limit(f'forgot_{action}_email', email, config_key))


def _deliver(app, email, otp, token_id, issued_at, request_id):
    with app.app_context():
        try:
            send_otp_email(app.config, email, otp)
        except Exception:
            app.logger.exception('Cannot send password-reset OTP request_id=%s', request_id)
            with connect(app.config) as db:
                rollback_issued_otp(db, app.config, token_id, issued_at)


@password_reset.post('/request')
def request_reset_otp():
    data = _payload({'email'})
    email = _email(data.get('email')) if data is not None else None
    if email is None:
        return error('invalid_email', 'Cần nhập email hợp lệ.', 400)
    limited = _limited('send', email, 'OTP_SEND_LIMIT')
    if limited is not None:
        return limited
    ensure_otp_schema(current_app.config)
    now = int(current_app.config.get('CLOCK', time.time)())
    issued = None
    with connect(current_app.config) as db:
        user = db.user_by_email(email)
        if user is not None:
            issued = issue_password_otp(db, current_app.config, user['id'], now)
    # A cooldown or an unknown email answers exactly like a sent code.
    if issued is not None and issued['status'] == 'issued':
        args = (current_app._get_current_object(), email, issued['otp'], issued['token_id'], now,
                getattr(g, 'request_id', '-'))
        if current_app.testing:
            _deliver(*args)
        else:
            # Sending in the background keeps the response time from exposing which emails exist.
            threading.Thread(target=_deliver, args=args, daemon=True).start()
    return jsonify(
        success=True,
        expires_in=current_app.config['OTP_TTL_SECONDS'],
        resend_after=current_app.config['OTP_RESEND_COOLDOWN_SECONDS'],
    )


@password_reset.post('/confirm')
def confirm_reset():
    data = _payload({'email', 'otp', 'new_password'})
    email = _email(data.get('email')) if data is not None else None
    if email is None:
        return error('invalid_email', 'Cần nhập email hợp lệ.', 400)
    otp, new_password = data.get('otp'), data.get('new_password')
    if not isinstance(otp, str) or not re.fullmatch(r'\d{6}', otp.strip()):
        return error('invalid_otp', 'Mã OTP phải gồm đúng 6 chữ số.', 400)
    if not isinstance(new_password, str) or not 12 <= len(new_password) <= 128:
        return error('invalid_password', 'Mật khẩu mới cần từ 12 đến 128 ký tự.', 400)
    limited = _limited('verify', email, 'OTP_VERIFY_LIMIT')
    if limited is not None:
        return limited
    ensure_otp_schema(current_app.config)
    now = int(current_app.config.get('CLOCK', time.time)())
    new_hash = generate_password_hash(new_password)
    status = 'not_found'
    with connect(current_app.config) as db:
        user = db.user_by_email(email)
        if user is not None:
            # An empty keep_token_hash matches no session, so every session is revoked.
            status = verify_and_consume_otp(
                db, current_app.config, user['id'], otp.strip(), new_hash,
                lambda old_hash: check_password_hash(old_hash, new_password),
                '', now, audit_action='auth.password_reset',
            )['status']
    if status == 'same_password':
        return error('same_password', 'Mật khẩu mới phải khác mật khẩu hiện tại.', 400)
    if status != 'ok':
        # One message for wrong, expired, used up and unknown email.
        return error('invalid_otp', 'Mã OTP không đúng hoặc đã hết hạn. Hãy kiểm tra lại hoặc gửi mã mới.', 400)
    return jsonify(success=True)


@password_reset.after_request
def no_cache(response):
    response.headers['Cache-Control'] = 'no-store'
    return response
