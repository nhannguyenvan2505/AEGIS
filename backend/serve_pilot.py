"""WSGI entry point of the deployment: the core API plus the pilot APIs (forecast, follow-up).

    gunicorn --workers 1 "serve_pilot:create_app()"

db-init provisions the pilot store with the schema account before this starts. Automation
and controlled experiment writes stay off. Forecast inputs are synthetic.
"""
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'frontend'))
from pilot_app import create_pilot_app  # noqa: E402
from pilot_store import prepare_pilot  # noqa: E402


def create_app():
    return create_pilot_app(prepare_pilot(os.environ['AEGIS_PILOT_DIR']))
