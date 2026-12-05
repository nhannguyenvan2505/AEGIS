"""Email OTP verification flow for new farmer account registration."""
import re
import secrets
import sqlite3
import time
import uuid

from flask import Blueprint, current_app, g, jsonify, request
import jwt
from jwt import InvalidTokenError
from werkzeug.security import generate_password_hash

from .auth import error
from .limits import check_limit
from .password_otp import (
    _is_mysql,
    bump_bucket,
    claim_bucket_once,
    cooldown_remaining,
    encode_otp_hash,
    mask_email,
    read_bucket,
    record_otp_audit,
    send_otp_email,
    set_cooldown_bucket,
    verify_otp_hash,
)
from .repositories import repository as connect

register_otp = Blueprint('register_otp', __name__, url_prefix='/api/auth/register/otp')

_REQUIRED_CLAIMS = ['typ', 'jti', 'email', 'pwd_hash', 'otp_hash', 'seq', 'iat', 'nbf', 'exp', 'iss', 'aud']


def _parse_request_payload(data):
    if not isinstance(data, dict) or set(data) - {'email', 'password', 'full_name'}:
        return None, error('invalid_payload', 'Chỉ chấp nhận email, password và full_name.', 400)
    raw_email, password = data.get('email'), data.get('password')
    if not isinstance(raw_email, str) or not isinstance(password, str):
        return None, error('invalid_credentials', 'Cần email hợp lệ và mật khẩu từ 12 đến 128 ký tự.', 400)
    email = raw_email.strip().lower()
    if len(email) > 254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email) or not 12 <= len(password) <= 128:
        return None, error('invalid_credentials', 'Cần email hợp lệ và mật khẩu từ 12 đến 128 ký tự.', 400)
    raw_name = data.get('full_name')
    full_name = None
    if raw_name is not None:
        if not isinstance(raw_name, str):
            return None, error('invalid_profile', 'Họ và tên phải là chuỗi ký tự hợp lệ (tối đa 120 ký tự).', 400)
        normalized = ' '.join(raw_name.split())
        if len(normalized) > 120:
            return None, error('invalid_profile', 'Họ và tên tối đa 120 ký tự.', 400)
        full_name = normalized or None
    return (email, password, full_name), None


def _decode_challenge(config, token, now):
    claims = jwt.decode(
        token,
        config['JWT_SECRET'],
        algorithms=['HS256'],
        issuer=config['JWT_ISSUER'],
        audience=config['JWT_AUDIENCE'],
        options=dict(require=_REQUIRED_CLAIMS, verify_exp=False, verify_iat=False, verify_nbf=False),
    )
    if claims.get('typ') != 'register_otp':
        raise InvalidTokenError('Wrong token type')
    if any(type(claims[field]) is not int for field in ('iat', 'nbf', 'exp', 'seq')):
        raise InvalidTokenError('Invalid integer claims')
    if not all(isinstance(claims[field], str) and claims[field] for field in ('jti', 'email', 'pwd_hash', 'otp_hash')):
        raise InvalidTokenError('Invalid string claims')
    if claims['full_name'] is not None and not isinstance(claims['full_name'], str):
        raise InvalidTokenError('Invalid full_name claim')
    if claims['iat'] > now or claims['nbf'] > now or claims['exp'] <= claims['iat']:
        raise InvalidTokenError('Invalid token window')
    return claims


@register_otp.post('/request')
def request_register_otp():
    parsed, err = _parse_request_payload(request.get_json(silent=True))
    if err is not None:
        return err
    email, password, full_name = parsed

    limited = (
        check_limit('register_ip', request.remote_addr or 'unknown', 'REGISTER_IP_LIMIT')
        or check_limit('register_otp_send_ip', request.remote_addr or 'unknown', 'OTP_SEND_LIMIT')
        or check_limit('register_otp_send_email', email, 'OTP_SEND_LIMIT')
    )
    if limited is not None:
        return limited

    config = current_app.config
    now = int(config.get('CLOCK', time.time)())
    is_mysql = _is_mysql(config)
    cooldown = int(config['OTP_RESEND_COOLDOWN_SECONDS'])

    with connect(config) as db:
        if db.email_exists(email):
            return error('email_exists', 'Email đã được đăng ký.', 409)
        remaining = cooldown_remaining(db, is_mysql, f'reg_otp_cd:{email}', cooldown, now)
        if remaining > 0:
            resp = error('otp_cooldown', f'Vui lòng đợi {remaining} giây trước khi gửi lại mã OTP.', 429)
            resp[0].headers['Retry-After'] = str(remaining)
            return resp

    otp = f'{secrets.randbelow(1_000_000):06d}'
    try:
        delivery_mode = send_otp_email(config, email, otp, purpose='register')
    except Exception:
        current_app.logger.exception('Cannot send registration OTP request_id=%s', getattr(g, 'request_id', '-'))
        return error('email_delivery_failed', 'Không gửi được mã OTP lúc này. Vui lòng thử lại sau.', 503)

    jti = secrets.token_urlsafe(18)
    expires_at = now + int(config['OTP_TTL_SECONDS'])
    with connect(config) as db:
        seq = bump_bucket(db, is_mysql, f'reg_otp_seq:{email}', now, expires_at)
        set_cooldown_bucket(db, is_mysql, f'reg_otp_cd:{email}', now, cooldown)

    challenge_token = jwt.encode(
        dict(
            typ='register_otp',
            jti=jti,
            email=email,
            full_name=full_name,
            pwd_hash=generate_password_hash(password),
            otp_hash=encode_otp_hash(config['JWT_SECRET'], f'reg:{jti}:{email}', otp),
            seq=seq,
            iat=now,
            nbf=now,
            exp=expires_at,
            iss=config['JWT_ISSUER'],
            aud=config['JWT_AUDIENCE'],
        ),
        config['JWT_SECRET'],
        algorithm='HS256',
    )
    return jsonify(
        success=True,
        challenge_token=challenge_token,
        masked_email=mask_email(email),
        expires_in=int(config['OTP_TTL_SECONDS']),
        resend_after=cooldown,
        delivery_mode=delivery_mode,
    )


@register_otp.post('/confirm')
def confirm_register_otp():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - {'challenge_token', 'otp'}:
        return error('invalid_payload', 'Chỉ chấp nhận challenge_token và otp.', 400)
    token = data.get('challenge_token')
    raw_otp = data.get('otp')
    if not isinstance(token, str) or not token or len(token) > 4096:
        return error('otp_not_found', 'Phiên xác thực không hợp lệ. Vui lòng gửi lại mã OTP.', 400)
    if not isinstance(raw_otp, str) or not re.fullmatch(r'\d{6}', raw_otp.strip()):
        return error('invalid_otp', 'Mã OTP phải gồm đúng 6 chữ số.', 400)

    limited = check_limit('register_otp_verify_ip', request.remote_addr or 'unknown', 'OTP_VERIFY_LIMIT')
    if limited is not None:
        return limited

    config = current_app.config
    now = int(config.get('CLOCK', time.time)())
    try:
        claims = _decode_challenge(config, token, now)
    except InvalidTokenError:
        return error('otp_not_found', 'Phiên xác thực không hợp lệ. Vui lòng gửi lại mã OTP.', 400)
    if claims['exp'] <= now:
        return error('otp_expired', 'Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.', 400)

    email = claims['email']
    limited_email = check_limit('register_otp_verify_email', email, 'OTP_VERIFY_LIMIT')
    if limited_email is not None:
        return limited_email

    is_mysql = _is_mysql(config)
    jti = claims['jti']
    exp = claims['exp']
    max_attempts = int(config['OTP_MAX_ATTEMPTS'])
    used_key = f'reg_otp_used:{jti}'
    att_key = f'reg_otp_att:{jti}'
    otp = raw_otp.strip()

    with connect(config) as db:
        if read_bucket(db, is_mysql, used_key, now=now) is not None:
            return error('otp_not_found', 'Chưa có mã OTP hợp lệ. Vui lòng gửi mã OTP mới.', 400)
        latest_seq = read_bucket(db, is_mysql, f'reg_otp_seq:{email}', now=now)
        if latest_seq is not None and int(latest_seq['request_count']) > claims['seq']:
            return error('otp_not_found', 'Mã OTP đã được thay thế bởi mã mới hơn. Vui lòng kiểm tra email mới nhất.', 400)

        attempts_row = read_bucket(db, is_mysql, att_key, now=now)
        if attempts_row is not None and int(attempts_row['request_count']) >= max_attempts:
            claim_bucket_once(db, is_mysql, used_key, now, exp)
            return error('otp_attempts_exceeded', 'Bạn đã nhập sai mã OTP quá số lần cho phép. Vui lòng gửi lại mã mới.', 429)

        if not verify_otp_hash(config['JWT_SECRET'], f'reg:{jti}:{email}', claims['otp_hash'], otp):
            attempts = bump_bucket(db, is_mysql, att_key, now, exp)
            if attempts >= max_attempts:
                claim_bucket_once(db, is_mysql, used_key, now, exp)
                return error('otp_attempts_exceeded', 'Bạn đã nhập sai mã OTP quá số lần cho phép. Vui lòng gửi lại mã mới.', 429)
            return error('invalid_otp', f'Mã OTP không đúng. Còn {max_attempts - attempts} lần thử.', 400)

        if db.email_exists(email):
            claim_bucket_once(db, is_mysql, used_key, now, exp)
            return error('email_exists', 'Email đã được đăng ký.', 409)
        if not claim_bucket_once(db, is_mysql, used_key, now, exp):
            return error('otp_not_found', 'Chưa có mã OTP hợp lệ. Vui lòng gửi mã OTP mới.', 400)

        user_id = str(uuid.uuid4())
        try:
            db.add_user(user_id, email, claims['pwd_hash'], now, full_name=claims['full_name'])
        except sqlite3.IntegrityError:
            return error('email_exists', 'Email đã được đăng ký.', 409)
        record_otp_audit(db, is_mysql, user_id, 'auth.register_otp')

    user_payload = {'id': user_id, 'email': email, 'role': 'farmer'}
    if claims['full_name']:
        user_payload['full_name'] = claims['full_name']
    return jsonify(success=True, user=user_payload), 201


@register_otp.after_request
def no_cache(response):
    response.headers['Cache-Control'] = 'no-store'
    return response
