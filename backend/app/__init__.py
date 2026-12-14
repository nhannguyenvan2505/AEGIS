import os
import sqlite3
from pathlib import Path

from flask import Flask, g, jsonify
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

from .routes import api
from .storage import init_storage
from .auth import auth
from .observability import init_observability
from .limits import init_limits
from .farm import farm
from .database_config import settings


def create_app(config=None):
    app = Flask(__name__)
    data_dir = Path(__file__).resolve().parents[1] / 'instance'
    default_backend='sqlite' if config and config.get('TESTING') else 'mysql'
    app.config.from_mapping(
        AI_API_URL=os.environ.get('AEGIS_AI_URL', 'http://127.0.0.1:8000'),
        AI_API_VERSION=os.environ.get('AEGIS_AI_API_VERSION', 'v2'),  # v2 = gatekeeper + detector (/v2/diagnose); v1 = detector only (/predict)
        AI_CONNECT_TIMEOUT=3,
        AI_READ_TIMEOUT=60,
        MAX_IMAGE_BYTES=8 * 1024 * 1024,
        MAX_CONTENT_LENGTH=8 * 1024 * 1024 + 256 * 1024,
        DATABASE_PATH=data_dir / 'aegis.sqlite3',
        STORAGE_BACKEND=os.environ.get('AEGIS_STORAGE_BACKEND', default_backend),
        MONGO_DELIVERY_ENABLED=os.environ.get('AEGIS_MONGO_DELIVERY_ENABLED','1')=='1',
        MONGO_DELIVERY_INTERVAL_SECONDS=float(os.environ.get('AEGIS_MONGO_DELIVERY_INTERVAL','2')),
        MONGO_DELIVERY_BATCH=100,
        MYSQL=dict(host=os.environ.get('AEGIS_MYSQL_HOST','127.0.0.1'),
                   port=int(os.environ.get('AEGIS_MYSQL_PORT','3307')),
                   user=os.environ.get('AEGIS_MYSQL_USER','aegis_app'),
                   password=os.environ.get('AEGIS_MYSQL_PASSWORD',''),
                   database=os.environ.get('AEGIS_MYSQL_DATABASE','aegis')),
        UPLOAD_DIR=data_dir / 'uploads',
        SESSION_TTL_SECONDS=24 * 60 * 60,
        RATE_WINDOW_SECONDS=60,
        LOGIN_IP_LIMIT=10,
        LOGIN_ACCOUNT_LIMIT=5,
        REGISTER_IP_LIMIT=5,
        DETECT_USER_LIMIT=12,
        BACKEND_MAX_INFLIGHT=2,
        # The same photo scanned again by the same user is answered from memory; size 0 turns this off.
        REPEAT_SCAN_CACHE_SIZE=int(os.environ.get('AEGIS_REPEAT_SCAN_CACHE_SIZE', '256')),
        REPEAT_SCAN_TTL_SECONDS=int(os.environ.get('AEGIS_REPEAT_SCAN_TTL', '3600')),
        RATE_MAX_BUCKETS=10000,
        FARM_WRITE_LIMIT=60,
        OTP_TTL_SECONDS=int(os.environ.get('AEGIS_OTP_TTL_SECONDS', '300')),
        OTP_RESEND_COOLDOWN_SECONDS=int(os.environ.get('AEGIS_OTP_RESEND_COOLDOWN_SECONDS', '60')),
        OTP_MAX_ATTEMPTS=int(os.environ.get('AEGIS_OTP_MAX_ATTEMPTS', '5')),
        OTP_SEND_LIMIT=int(os.environ.get('AEGIS_OTP_SEND_LIMIT', '5')),
        OTP_VERIFY_LIMIT=int(os.environ.get('AEGIS_OTP_VERIFY_LIMIT', '10')),
        # A reservation still 'running' after this is reported 'uncertain'; AI is never re-run for it.
        IDEMPOTENCY_RUNNING_TTL_SECONDS=int(os.environ.get('AEGIS_IDEMPOTENCY_RUNNING_TTL', '300')),
        # Reverse proxies in front of this server whose X-Forwarded-For/-Proto may be believed.
        # 0 = none. Set it only when the server cannot be reached around them.
        TRUSTED_PROXY_HOPS=int(os.environ.get('AEGIS_TRUSTED_PROXY_HOPS', '0')),
        # FR09/NFR08: a detection below this confidence is labelled 'low' (field verification required).
        LOW_CONFIDENCE_THRESHOLD=float(os.environ.get('AEGIS_LOW_CONFIDENCE_THRESHOLD', '0.50')),
    )
    for key in ['RATE_WINDOW_SECONDS','LOGIN_IP_LIMIT','LOGIN_ACCOUNT_LIMIT','REGISTER_IP_LIMIT',
                'DETECT_USER_LIMIT','BACKEND_MAX_INFLIGHT','RATE_MAX_BUCKETS','FARM_WRITE_LIMIT']:
        app.config[key] = int(os.environ.get('AEGIS_' + key, app.config[key]))
    app.config.update(settings())
    if config:
        app.config.update(config)
    if app.config['STORAGE_BACKEND']=='mysql' and not (config and 'UPLOAD_DIR' in config):
        app.config['UPLOAD_DIR']=data_dir.parent/'mysql-instance'/'uploads'
    hops = app.config['TRUSTED_PROXY_HOPS']
    if type(hops) is not int or not 0 <= hops <= 5:
        raise ValueError('TRUSTED_PROXY_HOPS must be an integer from 0 to 5')
    threshold = app.config['LOW_CONFIDENCE_THRESHOLD']
    if type(threshold) not in (int, float) or not 0 < threshold <= 1:  # also rejects NaN
        raise ValueError('LOW_CONFIDENCE_THRESHOLD must be a number above 0 and at most 1')
    if hops:
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=hops, x_proto=hops, x_host=0, x_port=0, x_prefix=0)
    init_storage(app.config)
    from .repeat_scan import RepeatScans
    app.extensions['repeat_scans'] = RepeatScans(app.config['REPEAT_SCAN_CACHE_SIZE'],
                                                 app.config['REPEAT_SCAN_TTL_SECONDS'])
    from .jwt_tokens import init_jwt
    init_jwt(app)
    init_observability(app)
    init_limits(app)
    app.register_blueprint(api)
    app.register_blueprint(auth)
    from .password_reset import password_reset
    app.register_blueprint(password_reset)
    from .register_otp import register_otp
    app.register_blueprint(register_otp)
    from .google_auth import google_auth
    app.register_blueprint(google_auth)
    from .rbac_admin import admin, register_admin_cli
    app.register_blueprint(admin)
    register_admin_cli(app)
    app.register_blueprint(farm)
    from .push import notifications
    app.register_blueprint(notifications)
    from .notifications_inbox import inbox
    app.register_blueprint(inbox)
    from .alerts_api import alerts
    app.register_blueprint(alerts)
    from .recommendations import recommendations
    app.register_blueprint(recommendations)
    from .admin import register_admin
    register_admin(app)
    from .mobile_contract import enable_mobile_contract
    enable_mobile_contract(app)
    from .iot_mqtt import enable_iot_mqtt
    enable_iot_mqtt(app)

    # BE-02: Mongo delivery runs in a background dispatcher, never on the
    # response path. Business writes still enqueue in their own transaction.
    if app.config['STORAGE_BACKEND']=='mysql' and not app.testing and app.config.get('MONGO_DELIVERY_ENABLED',True):
        from .outbox_dispatcher import start_dispatcher
        app.extensions['outbox_dispatcher']=start_dispatcher(app)

    @app.errorhandler(sqlite3.Error)
    def database_error(error):
        app.logger.exception('Database operation failed request_id=%s', g.request_id)
        return jsonify(success=False, error={'code': 'storage_error', 'message': 'Không thể truy cập dữ liệu lúc này.'}), 500

    @app.errorhandler(HTTPException)
    def http_error(error):
        code = 'upload_too_large' if error.code == 413 else error.name.lower().replace(' ', '_')
        return jsonify(success=False, error={'code': code, 'message': error.description}), error.code

    return app
