"""Sign-up with email verification: the account is created only after the emailed OTP is confirmed.

The OTP proves the address is real and reachable; it is not a login step. Nothing is stored before
confirmation: the client keeps a signed ticket (email, OTP hash, expiry) and sends the form again with it.
Resend cooldown and wrong-code attempts live in the shared `rate_limit_buckets` table.
"""
import hashlib
import math
import re
import secrets
import sqlite3
import time
import uuid

from flask import Blueprint, current_app, g, jsonify, request
from itsdangerous import BadSignature, URLSafeSerializer
from werkzeug.security import generate_password_hash

from .auth import error
from .limits import check_limit
from .password_otp import (
    _bump_attempts,
    _get_attempts,
    _record_otp_audit,
    encode_otp_hash,
    mask_email,
    send_otp_email,
    verify_otp_hash,
)
from .repositories import repository as connect

registration = Blueprint('registration', __name__, url_prefix='/api/auth/register')

EMAIL_SUBJECT = '[AEGIS] Mã xác thực email đăng ký tài khoản'
EMAIL_BODY = (
    'Mã OTP xác thực email đăng ký tài khoản AEGIS của bạn là: {otp}\n'
    'Mã có hiệu lực trong {ttl_min} phút và tối đa {max_attempts} lần nhập sai.\n'
    'Nếu bạn không đăng ký tài khoản AEGIS, hãy bỏ qua email này.'
)
MAX_TICKET_LENGTH = 2048


def _is_mysql():
    return current_app.config.get('STORAGE_BACKEND', 'sqlite') == 'mysql'


def _now():
    return int(current_app.config.get('CLOCK', time.time)())


def _serializer():
    return URLSafeSerializer(current_app.config['JWT_SECRET'], salt='aegis-register-otp')


def _hash_subject(email):
    return f'register:{email}'


def _form(fields):
    """Return (email, password, full_name, data) or an error response tuple."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - fields:
        return None, error('invalid_payload', 'Dữ liệu đăng ký không hợp lệ.', 400)
    email, password, full_name = data.get('email'), data.get('password'), data.get('full_name')
    if not isinstance(email, str):
        return None, error('invalid_email', 'Cần nhập email hợp lệ.', 400)
    email = email.strip().lower()
    if len(email) > 254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
        return None, error('invalid_email', 'Cần nhập email hợp lệ.', 400)
    if not isinstance(password, str) or not 12 <= len(password) <= 128:
        return None, error('invalid_password', 'Mật khẩu cần từ 12 đến 128 ký tự.', 400)
    full_name = full_name.strip() if isinstance(full_name, str) else ''
    if not 1 <= len(full_name) <= 120:
        return None, error('invalid_full_name', 'Họ và tên cần từ 1 đến 120 ký tự.', 400)
    return (email, password, full_name, data), None


def _limited(action, email, config_key):
    return (check_limit(f'register_{action}_ip', request.remote_addr or 'unknown', config_key)
            or check_limit(f'register_{action}_email', email, config_key))


def _sql(db, is_mysql, sql, params):
    if is_mysql:
        return db.one(sql, params)
    return db.db.execute(sql.replace('%s', '?'), params).fetchone()


def _run(db, is_mysql, sql, params):
    if is_mysql:
        db.execute(sql, params)
    else:
        db.db.execute(sql.replace('%s', '?'), params)


def _email_taken(db, is_mysql, email):
    """Any status counts: a deactivated or locked account keeps its address."""
    return _sql(db, is_mysql, 'SELECT 1 AS taken FROM users WHERE email=%s', (email,)) is not None


def _cooldown_key(email):
    return hashlib.sha256(f'register_otp_cooldown:{email}'.encode('utf-8')).hexdigest()


def _cooldown_remaining(db, is_mysql, email, now):
    row = _sql(db, is_mysql, 'SELECT expires_at FROM rate_limit_buckets WHERE bucket_key=%s',
               (_cooldown_key(email),))
    return 0 if row is None else max(0, math.ceil(int(row['expires_at']) - now))


def _set_cooldown(db, is_mysql, email, now, seconds):
    key = _cooldown_key(email)
    _run(db, is_mysql, 'DELETE FROM rate_limit_buckets WHERE bucket_key=%s', (key,))
    if seconds > 0:
        _run(db, is_mysql, 'INSERT INTO rate_limit_buckets VALUES (%s,%s,%s,%s)', (key, now, 1, now + seconds))


def _cooldown_response(seconds):
    resp, status = error('otp_cooldown', f'Vui lòng đợi {seconds} giây trước khi gửi lại mã OTP.', 429)
    resp.headers['Retry-After'] = str(max(1, seconds))
    return resp, status


@registration.post('/otp/request')
def request_register_otp():
    form, failure = _form({'email', 'password', 'full_name'})
    if failure is not None:
        return failure
    email = form[0]
    limited = _limited('otp_send', email, 'OTP_SEND_LIMIT')
    if limited is not None:
        return limited
    config, is_mysql, now = current_app.config, _is_mysql(), _now()
    cooldown = config['OTP_RESEND_COOLDOWN_SECONDS']
    with connect(config) as db:
        if _email_taken(db, is_mysql, email):
            return error('email_exists', 'Email đã được đăng ký.', 409)
        remaining = _cooldown_remaining(db, is_mysql, email, now)
        if remaining > 0:
            return _cooldown_response(remaining)
        _set_cooldown(db, is_mysql, email, now, cooldown)

    otp = f'{secrets.randbelow(1_000_000):06d}'
    try:
        delivery_mode = send_otp_email(config, email, otp, subject=EMAIL_SUBJECT, body=EMAIL_BODY)
    except Exception:
        current_app.logger.exception('Cannot send sign-up OTP request_id=%s', getattr(g, 'request_id', '-'))
        with connect(config) as db:
            _set_cooldown(db, is_mysql, email, now, 0)
        return error('email_delivery_failed', 'Không gửi được mã OTP lúc này. Vui lòng thử lại sau.', 503)

    expires_at = now + config['OTP_TTL_SECONDS']
    ticket = _serializer().dumps({
        'e': email,
        'h': encode_otp_hash(config['JWT_SECRET'], _hash_subject(email), otp),
        'x': expires_at,
        'n': secrets.token_hex(8),
    })
    return jsonify(success=True, ticket=ticket, masked_email=mask_email(email),
                   expires_in=config['OTP_TTL_SECONDS'], resend_after=cooldown, delivery_mode=delivery_mode)


@registration.post('/confirm')
def confirm_register():
    form, failure = _form({'email', 'password', 'full_name', 'otp', 'ticket'})
    if failure is not None:
        return failure
    email, password, full_name, data = form
    otp, ticket = data.get('otp'), data.get('ticket')
    if not isinstance(otp, str) or not re.fullmatch(r'\d{6}', otp.strip()):
        return error('invalid_otp', 'Mã OTP phải gồm đúng 6 chữ số.', 400)
    if not isinstance(ticket, str) or not ticket or len(ticket) > MAX_TICKET_LENGTH:
        return error('otp_not_found', 'Chưa có mã OTP hợp lệ. Vui lòng gửi mã OTP mới.', 400)
    limited = _limited('otp_verify', email, 'OTP_VERIFY_LIMIT')
    if limited is not None:
        return limited

    config, is_mysql, now = current_app.config, _is_mysql(), _now()
    try:
        claims = _serializer().loads(ticket)
    except BadSignature:
        claims = None
    if not isinstance(claims, dict) or claims.get('e') != email:
        return error('otp_not_found', 'Chưa có mã OTP hợp lệ. Vui lòng gửi mã OTP mới.', 400)
    expires_at = int(claims.get('x', 0))
    if expires_at <= now:
        return error('otp_expired', 'Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.', 400)

    max_attempts = config['OTP_MAX_ATTEMPTS']
    attempts_id = f'register:{claims.get("n")}'
    exceeded = error('otp_attempts_exceeded',
                     'Bạn đã nhập sai mã OTP quá số lần cho phép. Vui lòng gửi lại mã mới.', 429)
    with connect(config) as db:
        if _get_attempts(db, is_mysql, attempts_id) >= max_attempts:
            return exceeded
        if not verify_otp_hash(config['JWT_SECRET'], _hash_subject(email), claims.get('h'), otp.strip()):
            attempts = _bump_attempts(db, is_mysql, attempts_id, now, expires_at)
            if attempts >= max_attempts:
                return exceeded
            return error('invalid_otp', f'Mã OTP không đúng. Còn {max_attempts - attempts} lần thử.', 400)
        if _email_taken(db, is_mysql, email):
            return error('email_exists', 'Email đã được đăng ký.', 409)
        user_id = str(uuid.uuid4())
        try:
            # One transaction: the user, the name from the form and the audit row land together.
            db.add_user(user_id, email, generate_password_hash(password), now)
        except sqlite3.IntegrityError:
            return error('email_exists', 'Email đã được đăng ký.', 409)
        db.set_user_profile(user_id, full_name, None)
        _record_otp_audit(db, is_mysql, user_id, 'auth.register_otp')
        _set_cooldown(db, is_mysql, email, now, 0)
    return jsonify(success=True, user={'id': user_id, 'email': email, 'role': 'farmer'}), 201


@registration.after_request
def no_cache(response):
    response.headers['Cache-Control'] = 'no-store'
    return response
