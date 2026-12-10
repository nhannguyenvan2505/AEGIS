"""Google OAuth 2.0 login flow brokered through backend callback + one-time exchange code."""
import base64
import hashlib
import re
import secrets
import sqlite3
import time
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
import uuid

from flask import Blueprint, current_app, g, jsonify, redirect, request, url_for
import jwt
from jwt import InvalidTokenError, PyJWKClient
import requests
from werkzeug.security import generate_password_hash

from .auth import error, require_auth, token_digest
from .jwt_tokens import issue_token
from .limits import check_limit
from .password_otp import _is_mysql, claim_bucket_once, env_setting, load_local_env, record_otp_audit
from .repositories import repository as connect

google_auth = Blueprint('google_auth', __name__, url_prefix='/api/auth/google')

_GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
_GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
_GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
_GOOGLE_ISSUERS = ('https://accounts.google.com', 'accounts.google.com')
_STATE_TTL_SECONDS = 600
_EXCHANGE_TTL_SECONDS = 60
_SETUP_TTL_SECONDS = 600
_DEFAULT_ALLOWED_REDIRECT_PREFIXES = ('exp://', 'exps://', 'aegis://')
_EMAIL_RE = re.compile(r'[^\s@]+@[^\s@]+\.[^\s@]+')
_JWKS_CLIENT = PyJWKClient(_GOOGLE_JWKS_URL, cache_keys=True, lifespan=3600)


def _google_settings(config):
    local_env = load_local_env(config, ('.env.oauth',))
    client_id = str(env_setting(config, local_env, 'GOOGLE_CLIENT_ID', 'AEGIS_GOOGLE_CLIENT_ID')).strip()
    client_secret = str(env_setting(config, local_env, 'GOOGLE_CLIENT_SECRET', 'AEGIS_GOOGLE_CLIENT_SECRET')).strip()
    redirect_uri = str(env_setting(config, local_env, 'GOOGLE_REDIRECT_URI', 'AEGIS_GOOGLE_REDIRECT_URI')).strip()
    raw_prefixes = str(
        env_setting(
            config,
            local_env,
            'OAUTH_ALLOWED_REDIRECT_PREFIXES',
            'AEGIS_OAUTH_ALLOWED_REDIRECT_PREFIXES',
        )
    ).strip()
    prefixes = tuple(p.strip() for p in raw_prefixes.split(',') if p.strip()) if raw_prefixes else _DEFAULT_ALLOWED_REDIRECT_PREFIXES
    return {
        'client_id': client_id,
        'client_secret': client_secret,
        'redirect_uri': redirect_uri,
        'allowed_prefixes': prefixes,
    }


def _is_safe_mobile_redirect(uri, allowed_prefixes):
    if not isinstance(uri, str) or not uri or len(uri) > 512:
        return False
    if any(ch.isspace() or ord(ch) < 32 for ch in uri) or '@' in uri:
        return False
    lowered = uri.lower()
    return any(lowered.startswith(prefix.lower()) for prefix in allowed_prefixes)


def _append_query(uri, params):
    parsed = urlparse(uri)
    query = dict(parse_qsl(parsed.query, keep_blank_values=True))
    query.update({k: v for k, v in params.items() if v is not None})
    return urlunparse(parsed._replace(query=urlencode(query)))


def _pkce_challenge(verifier):
    digest = hashlib.sha256(verifier.encode('ascii')).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b'=').decode('ascii')


def _sign_token(config, payload, ttl_seconds, now):
    claims = dict(
        payload,
        iat=now,
        nbf=now,
        exp=now + ttl_seconds,
        iss=config['JWT_ISSUER'],
        aud=config['JWT_AUDIENCE'],
    )
    return jwt.encode(claims, config['JWT_SECRET'], algorithm='HS256')


def _decode_token(config, token, expected_type, required_fields, now):
    claims = jwt.decode(
        token,
        config['JWT_SECRET'],
        algorithms=['HS256'],
        issuer=config['JWT_ISSUER'],
        audience=config['JWT_AUDIENCE'],
        options=dict(
            require=['typ', 'jti', 'iat', 'nbf', 'exp', 'iss', 'aud', *required_fields],
            verify_exp=False,
            verify_iat=False,
            verify_nbf=False,
        ),
    )
    if claims.get('typ') != expected_type:
        raise InvalidTokenError('Unexpected token type')
    if any(type(claims[k]) is not int for k in ('iat', 'nbf', 'exp')):
        raise InvalidTokenError('Invalid timestamps')
    if claims['iat'] > now or claims['nbf'] > now or claims['exp'] <= now or claims['exp'] <= claims['iat']:
        raise InvalidTokenError('Token expired or not active')
    return claims


def _safe_avatar_url(value):
    if not isinstance(value, str):
        return None
    url = value.strip()
    if not url or len(url) > 512 or any(ch.isspace() or ord(ch) < 32 for ch in url):
        return None
    parsed = urlparse(url)
    if parsed.scheme.lower() != 'https' or not parsed.netloc:
        return None
    return url


def _verify_google_id_token(config, id_token, client_id, expected_nonce):
    hook = config.get('GOOGLE_ID_TOKEN_VERIFIER')
    if callable(hook):
        claims = hook(id_token, client_id)
    else:
        signing_key = _JWKS_CLIENT.get_signing_key_from_jwt(id_token)
        claims = jwt.decode(
            id_token,
            signing_key.key,
            algorithms=['RS256'],
            audience=client_id,
            # Tolerate a local clock that drifts from Google's, else fresh tokens fail on iat.
            leeway=60,
            options=dict(require=['iss', 'aud', 'sub', 'exp', 'email']),
        )
    if claims.get('iss') not in _GOOGLE_ISSUERS:
        raise InvalidTokenError('Invalid Google issuer')
    if claims.get('nonce') != expected_nonce:
        raise InvalidTokenError('Google nonce mismatch')
    if claims.get('email_verified') is not True:
        raise ValueError('Google email is not verified')
    email = str(claims.get('email', '')).strip().lower()
    if len(email) > 254 or not _EMAIL_RE.fullmatch(email):
        raise ValueError('Invalid Google email')
    raw_name = claims.get('name')
    full_name = ' '.join(str(raw_name).split())[:120] if isinstance(raw_name, str) and raw_name.strip() else None
    avatar_url = _safe_avatar_url(claims.get('picture'))
    return email, full_name, avatar_url


def _exchange_auth_code(config, settings, code, code_verifier, callback_uri):
    token_url = config.get('GOOGLE_TOKEN_URL', _GOOGLE_TOKEN_URL)
    response = requests.post(
        token_url,
        data={
            'code': code,
            'client_id': settings['client_id'],
            'client_secret': settings['client_secret'],
            'redirect_uri': callback_uri,
            'grant_type': 'authorization_code',
            'code_verifier': code_verifier,
        },
        timeout=10,
    )
    payload = response.json() if response.content else {}
    if response.status_code != 200 or not payload.get('id_token'):
        raise RuntimeError(payload.get('error_description') or payload.get('error') or 'Google token exchange failed')
    return payload['id_token']


def _resolve_or_create_user(config, email, full_name, now):
    is_mysql = _is_mysql(config)
    with connect(config) as db:
        existing = db.user_auth_by_email(email)
        if existing is not None:
            if existing['status'] != 'active':
                return None, False, 'account_disabled'
            if full_name and not existing['full_name']:
                db.set_user_full_name(existing['id'], full_name)
            return existing['id'], False, None

        user_id = str(uuid.uuid4())
        # OAuth users get a high-entropy unguessable hash so password login stays disabled until set/reset.
        random_hash = generate_password_hash(secrets.token_urlsafe(32))
        try:
            db.add_user(user_id, email, random_hash, now, full_name=full_name)
        except sqlite3.IntegrityError:
            retry = db.user_auth_by_email(email)
            if retry is None or retry['status'] != 'active':
                return None, False, 'account_disabled'
            return retry['id'], False, None
        record_otp_audit(db, is_mysql, user_id, 'auth.register_google')
        return user_id, True, None


@google_auth.get('/status')
def status():
    settings = _google_settings(current_app.config)
    enabled = bool(settings['client_id'] and settings['client_secret'])
    return jsonify(success=True, enabled=enabled)


@google_auth.get('/start')
def start():
    limited = check_limit('google_start_ip', request.remote_addr or 'unknown', 'LOGIN_IP_LIMIT')
    if limited is not None:
        return limited

    config = current_app.config
    settings = _google_settings(config)
    app_redirect = request.args.get('redirect_uri', '').strip()
    if not _is_safe_mobile_redirect(app_redirect, settings['allowed_prefixes']):
        return error('invalid_redirect_uri', 'Địa chỉ quay lại ứng dụng không hợp lệ.', 400)

    if not settings['client_id'] or not settings['client_secret']:
        return redirect(_append_query(app_redirect, {'error': 'google_not_configured'}))

    now = int(config.get('CLOCK', time.time)())
    code_verifier = secrets.token_urlsafe(48)
    nonce = secrets.token_urlsafe(24)
    callback_uri = settings['redirect_uri'] or url_for('google_auth.callback', _external=True)
    state = _sign_token(
        config,
        {
            'typ': 'google_oauth_state',
            'jti': secrets.token_urlsafe(18),
            'redirect_uri': app_redirect,
            'callback_uri': callback_uri,
            'code_verifier': code_verifier,
            'nonce': nonce,
        },
        _STATE_TTL_SECONDS,
        now,
    )
    auth_url = _append_query(
        _GOOGLE_AUTH_URL,
        {
            'client_id': settings['client_id'],
            'redirect_uri': callback_uri,
            'response_type': 'code',
            'scope': 'openid email profile',
            'state': state,
            'nonce': nonce,
            'code_challenge': _pkce_challenge(code_verifier),
            'code_challenge_method': 'S256',
            'prompt': 'select_account',
        },
    )
    return redirect(auth_url)


@google_auth.get('/callback')
def callback():
    config = current_app.config
    settings = _google_settings(config)
    now = int(config.get('CLOCK', time.time)())
    raw_state = request.args.get('state', '')
    try:
        state_claims = _decode_token(
            config,
            raw_state,
            'google_oauth_state',
            ['redirect_uri', 'callback_uri', 'code_verifier', 'nonce'],
            now,
        )
    except InvalidTokenError:
        return error('invalid_state', 'Phiên đăng nhập Google đã hết hạn hoặc không hợp lệ.', 400)

    app_redirect = state_claims['redirect_uri']
    if not _is_safe_mobile_redirect(app_redirect, settings['allowed_prefixes']):
        return error('invalid_redirect_uri', 'Địa chỉ quay lại ứng dụng không hợp lệ.', 400)

    with connect(config) as db:
        fresh = claim_bucket_once(db, _is_mysql(config), f'google_state:{state_claims["jti"]}', now, state_claims['exp'])
    if not fresh:
        return redirect(_append_query(app_redirect, {'error': 'invalid_state'}))

    oauth_error = request.args.get('error', '').strip()
    if oauth_error:
        code_out = 'cancelled' if oauth_error == 'access_denied' else 'google_auth_failed'
        return redirect(_append_query(app_redirect, {'error': code_out}))

    auth_code = request.args.get('code', '').strip()
    if not auth_code or not settings['client_id'] or not settings['client_secret']:
        return redirect(_append_query(app_redirect, {'error': 'google_auth_failed'}))

    try:
        id_token = _exchange_auth_code(config, settings, auth_code, state_claims['code_verifier'], state_claims['callback_uri'])
        email, full_name, avatar_url = _verify_google_id_token(config, id_token, settings['client_id'], state_claims['nonce'])
    except Exception:
        current_app.logger.exception('Google OAuth callback failed request_id=%s', getattr(g, 'request_id', '-'))
        return redirect(_append_query(app_redirect, {'error': 'google_auth_failed'}))

    user_id, is_new_user, user_err = _resolve_or_create_user(config, email, full_name, now)
    if user_err is not None:
        return redirect(_append_query(app_redirect, {'error': user_err}))

    exchange_payload = {
        'typ': 'google_exchange',
        'jti': secrets.token_urlsafe(18),
        'sub': user_id,
        'is_new': is_new_user,
    }
    if avatar_url is not None:
        exchange_payload['avatar_url'] = avatar_url
    exchange_code = _sign_token(
        config,
        exchange_payload,
        _EXCHANGE_TTL_SECONDS,
        now,
    )
    return redirect(_append_query(app_redirect, {'code': exchange_code}))


@google_auth.post('/exchange')
def exchange():
    limited = check_limit('google_exchange_ip', request.remote_addr or 'unknown', 'LOGIN_IP_LIMIT')
    if limited is not None:
        return limited

    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - {'code'}:
        return error('invalid_payload', 'Chỉ chấp nhận trường code.', 400)
    raw_code = data.get('code')
    if not isinstance(raw_code, str) or not raw_code or len(raw_code) > 4096:
        return error('invalid_login', 'Mã xác thực Google không hợp lệ.', 400)

    config = current_app.config
    now = int(config.get('CLOCK', time.time)())
    try:
        claims = _decode_token(config, raw_code, 'google_exchange', ['sub'], now)
    except InvalidTokenError:
        return error('invalid_login', 'Phiên đăng nhập Google đã hết hạn hoặc không hợp lệ.', 401)

    with connect(config) as db:
        fresh = claim_bucket_once(db, _is_mysql(config), f'google_exch:{claims["jti"]}', now, claims['exp'])
        if not fresh:
            return error('invalid_login', 'Mã xác thực Google đã được sử dụng.', 401)
        user = db.user_auth_by_id(claims['sub'])
        if user is None:
            return error('account_disabled', 'Tài khoản không hoạt động hoặc không tồn tại.', 401)
        expires_at = now + config['SESSION_TTL_SECONDS']
        token = issue_token(config, user['id'], now, expires_at)
        db.add_session(token_digest(token), user['id'], expires_at, now)
        db.record_sign_in(
            user['id'],
            user['role'],
            (request.remote_addr or '')[:45],
            (request.headers.get('User-Agent') or '')[:500],
        )

    is_new_user = bool(claims.get('is_new'))
    avatar_url = _safe_avatar_url(claims.get('avatar_url'))
    setup_token = (
        _sign_token(
            config,
            {'typ': 'google_init_pwd', 'jti': secrets.token_urlsafe(18), 'sub': user['id']},
            _SETUP_TTL_SECONDS,
            now,
        )
        if is_new_user
        else None
    )
    user_payload = {'id': user['id'], 'email': user['email'], 'role': user['role']}
    if avatar_url is not None:
        user_payload['avatar_url'] = avatar_url
    body = dict(
        success=True,
        access_token=token,
        token_type='Bearer',
        expires_at=expires_at,
        user=user_payload,
        is_new_user=is_new_user,
    )
    if setup_token is not None:
        body['password_setup_token'] = setup_token
    return jsonify(body)


@google_auth.post('/initial-password')
@require_auth
def set_initial_password():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - {'setup_token', 'new_password'}:
        return error('invalid_payload', 'Chỉ chấp nhận setup_token và new_password.', 400)
    setup_token = data.get('setup_token')
    new_password = data.get('new_password')
    if not isinstance(setup_token, str) or not setup_token or len(setup_token) > 4096:
        return error('invalid_setup_token', 'Phiên thiết lập mật khẩu không hợp lệ hoặc đã hết hạn.', 400)
    if not isinstance(new_password, str) or not 12 <= len(new_password) <= 128:
        return error('invalid_password', 'Mật khẩu mới cần từ 12 đến 128 ký tự.', 400)

    config = current_app.config
    now = int(config.get('CLOCK', time.time)())
    try:
        claims = _decode_token(config, setup_token, 'google_init_pwd', ['sub'], now)
    except InvalidTokenError:
        return error('invalid_setup_token', 'Phiên thiết lập mật khẩu không hợp lệ hoặc đã hết hạn.', 400)
    if claims['sub'] != g.user['id']:
        return error('forbidden', 'Token thiết lập mật khẩu không thuộc về tài khoản này.', 403)

    is_mysql = _is_mysql(config)
    with connect(config) as db:
        fresh = claim_bucket_once(db, is_mysql, f'google_init_pwd:{claims["jti"]}', now, claims['exp'])
        if not fresh:
            return error(
                'setup_token_used',
                'Mật khẩu đã được thiết lập hoặc phiên đã dùng. Hãy đổi mật khẩu trong Hồ sơ.',
                400,
            )
        db.set_user_password(g.user['id'], generate_password_hash(new_password), keep_token_hash=g.token_hash)
        record_otp_audit(db, is_mysql, g.user['id'], 'auth.set_initial_password')

    return jsonify(success=True)


@google_auth.after_request
def no_cache(response):
    response.headers['Cache-Control'] = 'no-store'
    return response
