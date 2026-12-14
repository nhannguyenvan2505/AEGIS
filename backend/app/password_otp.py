"""OTP generation, delivery, verification, and persistence for forgotten current-password changes."""
from datetime import datetime, timezone
from email.message import EmailMessage
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import smtplib
import sqlite3
import sys
import threading
import urllib.request

from flask import current_app

_SQLITE_LOCK = threading.Lock()
_SQLITE_READY = set()


def _is_mysql(config):
    return config.get('STORAGE_BACKEND', 'sqlite') == 'mysql'


def ensure_otp_schema(config):
    """Ensure SQLite test fixtures have `password_reset_tokens`; MySQL gets it from 001_design.sql."""
    if _is_mysql(config):
        return
    path = str(config.get('DATABASE_PATH'))
    with _SQLITE_LOCK:
        if path in _SQLITE_READY:
            return
        conn = sqlite3.connect(path, timeout=5)
        try:
            conn.execute('''CREATE TABLE IF NOT EXISTS password_reset_tokens (
                token_id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                token_hash TEXT NOT NULL UNIQUE,
                expires_at INTEGER NOT NULL,
                used_at INTEGER,
                created_at INTEGER NOT NULL
            )''')
            conn.commit()
            _SQLITE_READY.add(path)
        finally:
            conn.close()


def mask_email(email):
    """Mask the local part of an email address, e.g. thien@gmail.com -> t***@gmail.com."""
    local, sep, domain = (email or '').partition('@')
    if not sep:
        return '***'
    if len(local) <= 1:
        masked_local = '*'
    else:
        masked_local = local[0] + '***'
    return f'{masked_local}@{domain}'


def _otp_hmac(secret, user_id, salt, otp):
    key = secret.encode('utf-8') if isinstance(secret, str) else secret
    payload = f'otp:{user_id}:{salt}:{otp}'.encode('utf-8')
    return hmac.new(key, payload, hashlib.sha256).hexdigest()


def encode_otp_hash(secret, user_id, otp):
    salt = secrets.token_hex(16)
    return f'{salt}:{_otp_hmac(secret, user_id, salt, otp)}'


def verify_otp_hash(secret, user_id, stored, otp):
    salt, sep, expected = (stored or '').partition(':')
    if not sep or not salt or not expected:
        return False
    return hmac.compare_digest(_otp_hmac(secret, user_id, salt, otp), expected)


def _to_epoch(value):
    if isinstance(value, datetime):
        return int(value.replace(tzinfo=timezone.utc).timestamp())
    return int(value)


def _from_epoch(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).replace(tzinfo=None)


def _user_fk(db, is_mysql, user_id):
    return db.uid(user_id) if is_mysql else user_id


def _latest_token(db, is_mysql, user_id, *, only_unused):
    fk = _user_fk(db, is_mysql, user_id)
    unused_clause = ' AND used_at IS NULL' if only_unused else ''
    sql = f'''SELECT token_id, token_hash, expires_at, used_at, created_at
              FROM password_reset_tokens
              WHERE user_id=%s{unused_clause}
              ORDER BY token_id DESC LIMIT 1'''
    if is_mysql:
        return db.one(sql, (fk,))
    return db.db.execute(sql.replace('%s', '?'), (fk,)).fetchone()


def _invalidate_open_tokens(db, is_mysql, user_id, now):
    fk = _user_fk(db, is_mysql, user_id)
    if is_mysql:
        db.execute('UPDATE password_reset_tokens SET used_at=%s WHERE user_id=%s AND used_at IS NULL',
                   (_from_epoch(now), fk))
    else:
        db.db.execute('UPDATE password_reset_tokens SET used_at=? WHERE user_id=? AND used_at IS NULL',
                      (now, fk))


def _insert_token(db, is_mysql, user_id, token_hash, expires_at, now):
    fk = _user_fk(db, is_mysql, user_id)
    if is_mysql:
        cur = db.execute('''INSERT INTO password_reset_tokens(user_id, token_hash, expires_at, created_at)
                            VALUES (%s, %s, %s, %s)''',
                         (fk, token_hash, _from_epoch(expires_at), _from_epoch(now)))
        return cur.lastrowid
    cur = db.db.execute('''INSERT INTO password_reset_tokens(user_id, token_hash, expires_at, created_at)
                           VALUES (?, ?, ?, ?)''',
                        (fk, token_hash, expires_at, now))
    return cur.lastrowid


def _consume_token(db, is_mysql, token_id, now):
    if is_mysql:
        cur = db.execute('UPDATE password_reset_tokens SET used_at=%s WHERE token_id=%s AND used_at IS NULL',
                         (_from_epoch(now), token_id))
        return cur.rowcount == 1
    cur = db.db.execute('UPDATE password_reset_tokens SET used_at=? WHERE token_id=? AND used_at IS NULL',
                        (now, token_id))
    return cur.rowcount == 1


def _bucket_key(raw_key):
    return hashlib.sha256(raw_key.encode('utf-8')).hexdigest()


def _bucket_one(db, is_mysql, key):
    sql = 'SELECT window_start, request_count, expires_at FROM rate_limit_buckets WHERE bucket_key=%s'
    if is_mysql:
        return db.one(sql, (key,))
    return db.db.execute(sql.replace('%s', '?'), (key,)).fetchone()


def read_bucket(db, is_mysql, raw_key, now=None):
    """Read an optional non-expired bucket row from `rate_limit_buckets`."""
    row = _bucket_one(db, is_mysql, _bucket_key(raw_key))
    if row is None:
        return None
    if now is not None and int(row['expires_at']) <= now:
        return None
    return dict(row)


def bump_bucket(db, is_mysql, raw_key, now, expires_at):
    """Atomically increment or reset an attempt/sequence bucket in `rate_limit_buckets`."""
    key = _bucket_key(raw_key)
    row = _bucket_one(db, is_mysql, key)
    if row is not None and int(row['expires_at']) > now:
        count = int(row['request_count']) + 1
        new_exp = max(int(row['expires_at']), int(expires_at))
        sql = 'UPDATE rate_limit_buckets SET request_count=%s, expires_at=%s WHERE bucket_key=%s'
        params = (count, new_exp, key)
        db.execute(sql, params) if is_mysql else db.db.execute(sql.replace('%s', '?'), params)
        return count
    if row is not None:
        sql = 'UPDATE rate_limit_buckets SET window_start=%s, request_count=1, expires_at=%s WHERE bucket_key=%s'
        params = (now, expires_at, key)
        db.execute(sql, params) if is_mysql else db.db.execute(sql.replace('%s', '?'), params)
        return 1
    sql = 'INSERT INTO rate_limit_buckets VALUES (%s,%s,%s,%s)'
    params = (key, now, 1, expires_at)
    db.execute(sql, params) if is_mysql else db.db.execute(sql.replace('%s', '?'), params)
    return 1


def claim_bucket_once(db, is_mysql, raw_key, now, expires_at):
    """Mark a one-time token key as consumed; return False if already active."""
    key = _bucket_key(raw_key)
    row = _bucket_one(db, is_mysql, key)
    if row is not None and int(row['expires_at']) > now:
        return False
    if row is not None:
        sql = 'UPDATE rate_limit_buckets SET window_start=%s, request_count=1, expires_at=%s WHERE bucket_key=%s'
        params = (now, expires_at, key)
    else:
        sql = 'INSERT INTO rate_limit_buckets VALUES (%s,%s,%s,%s)'
        params = (key, now, 1, expires_at)
    db.execute(sql, params) if is_mysql else db.db.execute(sql.replace('%s', '?'), params)
    return True


def set_cooldown_bucket(db, is_mysql, raw_key, now, cooldown):
    """Record resend cooldown window in `rate_limit_buckets`."""
    if cooldown <= 0:
        return
    key = _bucket_key(raw_key)
    expires_at = now + cooldown
    row = _bucket_one(db, is_mysql, key)
    if row is not None:
        sql = 'UPDATE rate_limit_buckets SET window_start=%s, request_count=1, expires_at=%s WHERE bucket_key=%s'
        params = (now, expires_at, key)
    else:
        sql = 'INSERT INTO rate_limit_buckets VALUES (%s,%s,%s,%s)'
        params = (key, now, 1, expires_at)
    db.execute(sql, params) if is_mysql else db.db.execute(sql.replace('%s', '?'), params)


def cooldown_remaining(db, is_mysql, raw_key, cooldown, now):
    """Return seconds remaining in resend cooldown, or 0 if clear."""
    if cooldown <= 0:
        return 0
    row = read_bucket(db, is_mysql, raw_key, now=now)
    if row is None:
        return 0
    remaining = int(row['window_start']) + cooldown - now
    return remaining if remaining > 0 else 0


def _get_attempts(db, is_mysql, token_id):
    row = read_bucket(db, is_mysql, f'otp_attempts:{token_id}')
    return 0 if row is None else int(row['request_count'])


def _bump_attempts(db, is_mysql, token_id, now, expires_at):
    return bump_bucket(db, is_mysql, f'otp_attempts:{token_id}', now, expires_at)


def record_otp_audit(db, is_mysql, user_id, action):
    if not is_mysql:
        return
    db.execute('''INSERT INTO audit_logs(user_id, action, entity_type, entity_id, details_json)
                  VALUES (%s, %s, 'user', %s, '{}')''', (db.uid(user_id), action, user_id))


_record_otp_audit = record_otp_audit


def issue_password_otp(db, config, user_id, now):
    """Create and persist a new 6-digit OTP unless the user is inside the resend cooldown."""
    is_mysql = _is_mysql(config)
    cooldown = config['OTP_RESEND_COOLDOWN_SECONDS']
    latest = _latest_token(db, is_mysql, user_id, only_unused=True)
    if latest is not None:
        created_at = _to_epoch(latest['created_at'])
        remaining = created_at + cooldown - now
        if remaining > 0:
            return {'status': 'cooldown', 'retry_after': remaining}

    otp = f'{secrets.randbelow(1_000_000):06d}'
    token_hash = encode_otp_hash(config['JWT_SECRET'], user_id, otp)
    expires_at = now + config['OTP_TTL_SECONDS']
    _invalidate_open_tokens(db, is_mysql, user_id, now)
    token_id = _insert_token(db, is_mysql, user_id, token_hash, expires_at, now)
    return {'status': 'issued', 'token_id': token_id, 'otp': otp, 'expires_at': expires_at}


def rollback_issued_otp(db, config, token_id, now):
    _consume_token(db, _is_mysql(config), token_id, now)


def load_local_env(config, filenames=('.env.smtp',)):
    """Read local settings from ignored .env files outside automated tests."""
    if config.get('TESTING'):
        return {}
    base = Path(__file__).resolve().parents[1]
    values = {}
    for path in (base / 'database' / '.env', *(base / name for name in filenames)):
        if not path.exists():
            continue
        for raw_line in path.read_text(encoding='utf-8-sig').splitlines():
            line = raw_line.strip()
            if not line or line.startswith('#'):
                continue
            key, sep, value = line.partition('=')
            if not sep:
                continue
            cleaned = value.strip()
            if len(cleaned) >= 2 and cleaned[0] == cleaned[-1] and cleaned[0] in ('"', "'"):
                cleaned = cleaned[1:-1]
            values[key.strip()] = cleaned
    return values


def env_setting(config, local_env, config_key, env_key, default=''):
    """Read a setting with priority: Flask config -> os.environ -> ignored local .env."""
    if config_key in config and config[config_key] is not None:
        return config[config_key]
    if env_key in os.environ and os.environ[env_key] is not None:
        return os.environ[env_key]
    return local_env.get(env_key, default)


_load_local_smtp_env = load_local_env
_smtp_setting = env_setting


_EMAIL_TEMPLATES = {
    'password_change': (
        '[AEGIS] Mã xác thực đổi mật khẩu',
        'Mã OTP xác thực đổi mật khẩu tài khoản AEGIS của bạn là: {otp}\n'
        'Mã có hiệu lực trong {ttl_min} phút và tối đa {max_attempts} lần nhập sai.\n'
        'Nếu bạn không yêu cầu thao tác này, hãy bỏ qua email này và đổi mật khẩu ngay.',
    ),
    'register': (
        '[AEGIS] Mã xác thực đăng ký tài khoản',
        'Mã OTP xác thực đăng ký tài khoản AEGIS của bạn là: {otp}\n'
        'Mã có hiệu lực trong {ttl_min} phút và tối đa {max_attempts} lần nhập sai.\n'
        'Nếu bạn không thực hiện đăng ký trên AEGIS, hãy bỏ qua email này.',
    ),
}


def _otp_text(config, otp, purpose):
    subject, body_template = _EMAIL_TEMPLATES.get(purpose, _EMAIL_TEMPLATES['password_change'])
    ttl_min = max(1, config['OTP_TTL_SECONDS'] // 60)
    return subject, body_template.format(otp=otp, ttl_min=ttl_min, max_attempts=config['OTP_MAX_ATTEMPTS'])


def _send_webhook(url, secret, to_email, subject, body):
    """Hand the mail to an HTTPS relay (deploy/mail-relay.gs) for hosts that block SMTP."""
    if not url.startswith('https://') or not secret:
        raise RuntimeError('AEGIS_MAIL_WEBHOOK_URL must be https and AEGIS_MAIL_WEBHOOK_SECRET set')
    payload = json.dumps({'secret': secret, 'to': to_email, 'subject': subject, 'body': body})
    request = urllib.request.Request(url, data=payload.encode('utf-8'),
                                     headers={'Content-Type': 'application/json'})
    # Apps Script answers the POST with a redirect to the result, which urllib follows.
    with urllib.request.urlopen(request, timeout=20) as response:
        result = json.loads(response.read().decode('utf-8'))
    if not isinstance(result, dict) or result.get('ok') is not True:
        reason = result.get('error') if isinstance(result, dict) else None
        raise RuntimeError(f'Mail relay refused the message: {reason}')


def send_otp_email(config, to_email, otp, purpose='password_change'):
    """Deliver the 6-digit OTP via custom hook, HTTPS relay, SMTP, or local dev console."""
    sender = config.get('OTP_EMAIL_SENDER')
    if callable(sender):
        sender(to_email, otp, config['OTP_TTL_SECONDS'])
        return 'test'

    local_env = _load_local_smtp_env(config)
    webhook = str(_smtp_setting(config, local_env, 'MAIL_WEBHOOK_URL', 'AEGIS_MAIL_WEBHOOK_URL')).strip()
    if webhook:
        secret = str(_smtp_setting(config, local_env, 'MAIL_WEBHOOK_SECRET', 'AEGIS_MAIL_WEBHOOK_SECRET')).strip()
        _send_webhook(webhook, secret, to_email, *_otp_text(config, otp, purpose))
        return 'webhook'

    host =str(_smtp_setting(config, local_env, 'SMTP_HOST', 'AEGIS_SMTP_HOST')).strip()
    mode = str(_smtp_setting(config, local_env, 'OTP_DELIVERY', 'AEGIS_OTP_DELIVERY')).strip().lower()
    if not host:
        if mode == 'smtp':
            raise RuntimeError('SMTP is required but AEGIS_SMTP_HOST is not configured')
        print(f'[AEGIS DEV OTP] email={mask_email(to_email)} otp={otp} (het han sau {config["OTP_TTL_SECONDS"] // 60} phut)',
              file=sys.stderr, flush=True)
        current_app.logger.info('Issued dev-mode OTP (%s) for %s', purpose, mask_email(to_email))
        return 'dev_log'

    port = int(_smtp_setting(config, local_env, 'SMTP_PORT', 'AEGIS_SMTP_PORT', '587') or 587)
    user = str(_smtp_setting(config, local_env, 'SMTP_USER', 'AEGIS_SMTP_USER')).strip()
    password = str(_smtp_setting(config, local_env, 'SMTP_PASSWORD', 'AEGIS_SMTP_PASSWORD'))
    sender_addr = str(_smtp_setting(config, local_env, 'SMTP_FROM', 'AEGIS_SMTP_FROM') or user or 'no-reply@aegis.local').strip()
    use_ssl = (str(_smtp_setting(config, local_env, 'SMTP_SSL', 'AEGIS_SMTP_SSL', '0')) == '1') or port == 465
    use_tls = str(_smtp_setting(config, local_env, 'SMTP_TLS', 'AEGIS_SMTP_TLS', '1')) != '0'

    subject, body = _otp_text(config, otp, purpose)
    msg = EmailMessage()
    msg['Subject'] = subject
    msg['From'] = sender_addr
    msg['To'] = to_email
    msg.set_content(body)

    if use_ssl:
        with smtplib.SMTP_SSL(host, port, timeout=15) as client:
            if user:
                client.login(user, password)
            client.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=15) as client:
            if use_tls:
                client.starttls()
            if user:
                client.login(user, password)
            client.send_message(msg)
    return 'smtp'


def verify_and_consume_otp(db, config, user_id, otp, new_password_hash, check_same_password, keep_token_hash, now,
                           audit_action='auth.change_password_otp'):
    """Verify OTP against the latest active token, enforce max attempts, and apply new password."""
    is_mysql = _is_mysql(config)
    max_attempts = config['OTP_MAX_ATTEMPTS']
    row = _latest_token(db, is_mysql, user_id, only_unused=True)
    if row is None:
        return {'status': 'not_found'}

    token_id = row['token_id']
    expires_at = _to_epoch(row['expires_at'])
    if expires_at <= now:
        _consume_token(db, is_mysql, token_id, now)
        return {'status': 'expired'}

    if _get_attempts(db, is_mysql, token_id) >= max_attempts:
        _consume_token(db, is_mysql, token_id, now)
        return {'status': 'attempts_exceeded'}

    if not verify_otp_hash(config['JWT_SECRET'], user_id, row['token_hash'], otp):
        attempts = _bump_attempts(db, is_mysql, token_id, now, expires_at)
        if attempts >= max_attempts:
            _consume_token(db, is_mysql, token_id, now)
            return {'status': 'attempts_exceeded'}
        return {'status': 'invalid', 'remaining_attempts': max_attempts - attempts}

    stored_hash = db.user_password_hash(user_id)
    if stored_hash is None:
        return {'status': 'not_found'}
    if check_same_password(stored_hash):
        return {'status': 'same_password'}

    if not _consume_token(db, is_mysql, token_id, now):
        return {'status': 'not_found'}
    db.set_user_password(user_id, new_password_hash, keep_token_hash=keep_token_hash)
    _record_otp_audit(db, is_mysql, user_id, audit_action)
    return {'status': 'ok'}
