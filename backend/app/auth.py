"""JWT bearer access with persisted revocation; only token digests are stored."""
import hashlib
import re
import sqlite3
import time
import uuid
from datetime import datetime, timezone
from functools import wraps

from flask import Blueprint, current_app, g, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from .repositories import repository as connect
from .limits import limit_auth, check_limit
from .jwt_tokens import issue_token, validate_token
from .password_otp import (
    ensure_otp_schema,
    issue_password_otp,
    mask_email,
    rollback_issued_otp,
    send_otp_email,
    verify_and_consume_otp,
)
from jwt import InvalidTokenError

auth = Blueprint('auth', __name__, url_prefix='/api/auth')
DUMMY_HASH = generate_password_hash('not-a-user-password')


def error(code, message, status):
    return jsonify(success=False, error={'code': code, 'message': message}), status


def token_digest(token):
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def require_auth(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        parts = request.headers.get('Authorization', '').split()
        if len(parts) != 2 or parts[0].lower() != 'bearer' or len(parts[1]) > 4096:
            return error('unauthorized', 'Cần token Bearer hợp lệ.', 401)
        now = int(time.time())
        try:
            claims = validate_token(current_app.config, parts[1], now)
        except InvalidTokenError:
            return error('unauthorized', 'Token không hợp lệ hoặc đã hết hạn.', 401)
        digest = token_digest(parts[1])
        with connect(current_app.config) as db:
            row = db.session_user(digest, now)
        if row is None or row['id'] != claims['sub']:
            return error('unauthorized', 'Token không hợp lệ hoặc đã hết hạn.', 401)
        g.user = dict(row)
        g.token_hash = digest
        return view(*args, **kwargs)
    return wrapped


def require_roles(*roles):
    """Read the authoritative role on every request; JWT never grants a role."""
    def decorate(view):
        @require_auth
        @wraps(view)
        def wrapped(*args, **kwargs):
            if g.user.get('role') not in roles:
                return error('forbidden', 'Tài khoản không có quyền thực hiện thao tác này.', 403)
            return view(*args, **kwargs)
        return wrapped
    return decorate


def credentials():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return None
    email, password = data.get('email'), data.get('password')
    if not isinstance(email, str) or not isinstance(password, str):
        return None
    email = email.strip().lower()
    if len(email) > 254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
        return None
    if not 12 <= len(password) <= 128:
        return None
    return email, password


@auth.post('/register')
@limit_auth('register')
def register():
    creds = credentials()
    if creds is None:
        return error('invalid_credentials', 'Cần email hợp lệ và mật khẩu từ 12 đến 128 ký tự.', 400)
    email, password = creds
    user_id = str(uuid.uuid4())
    password_hash = generate_password_hash(password)
    with connect(current_app.config) as db:
        try:
            db.add_user(user_id, email, password_hash, int(time.time()))
        except sqlite3.IntegrityError:
            return error('email_exists', 'Email đã được đăng ký.', 409)
    return jsonify(success=True, user={'id': user_id, 'email': email, 'role': 'farmer'}), 201


@auth.post('/login')
@limit_auth('login')
def login():
    creds = credentials()
    if creds is None:
        return error('invalid_credentials', 'Cần email hợp lệ và mật khẩu từ 12 đến 128 ký tự.', 400)
    email, password = creds
    limited = check_limit('login_account', email, 'LOGIN_ACCOUNT_LIMIT')
    if limited is not None:
        return limited
    with connect(current_app.config) as db:
        user = db.user_by_email(email)
        valid = check_password_hash(user['password_hash'] if user else DUMMY_HASH, password)
        if user is None or not valid:
            return error('invalid_login', 'Email hoặc mật khẩu không đúng.', 401)
        now = int(time.time())
        expires_at = now + current_app.config['SESSION_TTL_SECONDS']
        token = issue_token(current_app.config, user['id'], now, expires_at)
        db.add_session(token_digest(token), user['id'], expires_at, now)
        # Same transaction as the session. Never pass the password or the token.
        db.record_sign_in(user['id'], user['role'], (request.remote_addr or '')[:45],
                          (request.headers.get('User-Agent') or '')[:500])
    return jsonify(success=True, access_token=token, token_type='Bearer', expires_at=expires_at,
                   user={'id': user['id'], 'email': user['email'], 'role': user['role']})


@auth.get('/me')
@require_auth
def me():
    return jsonify(success=True, user=g.user)


PHONE_SEPARATORS = re.compile(r'[\s().-]')


def profile_body(row):
    return {'id': row['id'], 'email': row['email'], 'full_name': row['full_name'], 'phone': row['phone']}


def profile_values():
    """Same rules as the mobile form: a name of at most 120 characters and a 10-digit number starting with 0."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - {'full_name', 'phone'}:
        return None
    name, phone = data.get('full_name'), data.get('phone')
    if not isinstance(name, str) or not isinstance(phone, str):
        return None
    name = ' '.join(name.split())
    phone = PHONE_SEPARATORS.sub('', phone)
    if not 1 <= len(name) <= 120 or not re.fullmatch(r'0\d{9}', phone):
        return None
    return name, phone


@auth.get('/profile')
@require_auth
def profile():
    with connect(current_app.config) as db:
        row = db.user_profile(g.user['id'])
    return jsonify(success=True, profile=profile_body(row))


@auth.put('/profile')
@require_auth
def update_profile():
    values = profile_values()
    if values is None:
        return error('invalid_profile', 'Cần họ tên 1–120 ký tự và số điện thoại 10 chữ số bắt đầu bằng 0.', 400)
    with connect(current_app.config) as db:
        db.set_user_profile(g.user['id'], *values)
        row = db.user_profile(g.user['id'])
    return jsonify(success=True, profile=profile_body(row))


@auth.route('/image-consent', methods=['GET', 'PUT'])
@require_auth
def image_consent():
    """Off unless the user turns it on; only photos taken from then on may be used to improve the model."""
    if request.method == 'PUT':
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or set(data) != {'consented'} or not isinstance(data['consented'], bool):
            return error('invalid_consent', 'consented phải là true hoặc false.', 400)
        with connect(current_app.config) as db:
            db.set_image_consent(g.user['id'], datetime.now(timezone.utc).isoformat() if data['consented'] else None)
    with connect(current_app.config) as db:
        since = db.image_consent(g.user['id'])
    return jsonify(success=True, consented=since is not None, consented_at=since)


@auth.post('/logout')
@require_auth
def logout():
    with connect(current_app.config) as db:
        db.delete_session(g.token_hash)
    return jsonify(success=True)


@auth.post('/change-password')
@require_auth
def change_password():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - {'current_password', 'new_password'}:
        return error('invalid_payload', 'Chỉ chấp nhận current_password và new_password.', 400)
    current_password = data.get('current_password')
    new_password = data.get('new_password')
    if not isinstance(current_password, str) or not isinstance(new_password, str) or not current_password.strip():
        return error('invalid_password', 'Cần nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.', 400)
    if not 12 <= len(new_password) <= 128:
        return error('invalid_password', 'Mật khẩu mới cần từ 12 đến 128 ký tự.', 400)

    with connect(current_app.config) as db:
        stored_hash = db.user_password_hash(g.user['id'])
        if stored_hash is None or not check_password_hash(stored_hash, current_password):
            return error('wrong_current_password', 'Mật khẩu hiện tại không đúng.', 400)
        if check_password_hash(stored_hash, new_password):
            return error('same_password', 'Mật khẩu mới phải khác mật khẩu hiện tại.', 400)
        db.set_user_password(g.user['id'], generate_password_hash(new_password), g.token_hash)

    return jsonify(success=True)


@auth.post('/change-password/otp/request')
@require_auth
def request_change_password_otp():
    raw = request.get_data(cache=True)
    if raw:
        data = request.get_json(silent=True)
        if not isinstance(data, dict) or data:
            return error('invalid_payload', 'Yêu cầu gửi OTP không nhận tham số dư thừa.', 400)
    limited = check_limit('otp_send_user', g.user['id'], 'OTP_SEND_LIMIT')
    if limited is not None:
        return limited
    ensure_otp_schema(current_app.config)
    now = int(current_app.config.get('CLOCK', time.time)())
    with connect(current_app.config) as db:
        issued = issue_password_otp(db, current_app.config, g.user['id'], now)
    if issued['status'] == 'cooldown':
        retry = max(1, int(issued['retry_after']))
        resp = error('otp_cooldown', f'Vui lòng đợi {retry} giây trước khi gửi lại mã OTP.', 429)
        resp[0].headers['Retry-After'] = str(retry)
        return resp
    try:
        delivery_mode = send_otp_email(current_app.config, g.user['email'], issued['otp'])
    except Exception:
        current_app.logger.exception('Cannot send password-change OTP request_id=%s', getattr(g, 'request_id', '-'))
        with connect(current_app.config) as db:
            rollback_issued_otp(db, current_app.config, issued['token_id'], now)
        return error('email_delivery_failed', 'Không gửi được mã OTP lúc này. Vui lòng thử lại sau.', 503)
    return jsonify(
        success=True,
        masked_email=mask_email(g.user['email']),
        expires_in=current_app.config['OTP_TTL_SECONDS'],
        resend_after=current_app.config['OTP_RESEND_COOLDOWN_SECONDS'],
        delivery_mode=delivery_mode,
    )


@auth.post('/change-password/otp/confirm')
@require_auth
def confirm_change_password_otp():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - {'otp', 'new_password'}:
        return error('invalid_payload', 'Chỉ chấp nhận otp và new_password.', 400)
    raw_otp = data.get('otp')
    new_password = data.get('new_password')
    if not isinstance(raw_otp, str) or not re.fullmatch(r'\d{6}', raw_otp.strip()):
        return error('invalid_otp', 'Mã OTP phải gồm đúng 6 chữ số.', 400)
    if not isinstance(new_password, str) or not 12 <= len(new_password) <= 128:
        return error('invalid_password', 'Mật khẩu mới cần từ 12 đến 128 ký tự.', 400)
    limited = check_limit('otp_verify_user', g.user['id'], 'OTP_VERIFY_LIMIT')
    if limited is not None:
        return limited
    ensure_otp_schema(current_app.config)
    now = int(current_app.config.get('CLOCK', time.time)())
    new_hash = generate_password_hash(new_password)
    with connect(current_app.config) as db:
        result = verify_and_consume_otp(
            db,
            current_app.config,
            g.user['id'],
            raw_otp.strip(),
            new_hash,
            lambda old_hash: check_password_hash(old_hash, new_password),
            g.token_hash,
            now,
        )
    status_map = {
        'not_found': ('otp_not_found', 'Chưa có mã OTP hợp lệ. Vui lòng gửi mã OTP mới.', 400),
        'expired': ('otp_expired', 'Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.', 400),
        'attempts_exceeded': ('otp_attempts_exceeded', 'Bạn đã nhập sai mã OTP quá số lần cho phép. Vui lòng gửi lại mã mới.', 429),
        'same_password': ('same_password', 'Mật khẩu mới phải khác mật khẩu hiện tại.', 400),
    }
    state = result['status']
    if state == 'invalid':
        return error('invalid_otp', f'Mã OTP không đúng. Còn {result["remaining_attempts"]} lần thử.', 400)
    if state in status_map:
        return error(*status_map[state])
    return jsonify(success=True)


@auth.after_request
def no_cache(response):
    response.headers['Cache-Control'] = 'no-store'
    return response