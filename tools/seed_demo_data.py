"""Create a small demo data set for one farmer account, through the public API only.

One farm, three plots with a running season each, three days of hourly temperature and
humidity for two of them, and diagnosis history from real images given by the caller.
The sensor values are SIMULATED (the plot names say so); diagnoses are real AI answers.
Running again reuses what exists and adds only the missing hours.

    python tools/seed_demo_data.py --base http://127.0.0.1:5000 --email demo@example.com [--images <folder>]

The password is asked for, or read from AEGIS_DEMO_PASSWORD (12 to 128 characters).
"""
import argparse
from collections import deque
from datetime import date, datetime, timedelta, timezone
import getpass
import hashlib
import json
import math
import os
from pathlib import Path
import time

import requests

FARM = 'Nông trại demo AEGIS'
# name, area (ha), temperature range, humidity range; None: no sensor data.
PLOTS = (
    ('Ruộng mẫu A (số đo mô phỏng)', 0.5, (23.0, 27.0), (90.0, 97.0)),  # humid: raises warnings
    ('Ruộng mẫu B (số đo mô phỏng)', 0.4, (27.0, 34.0), (60.0, 75.0)),  # dry and warm
    ('Ruộng mẫu C', 0.3, None, None),                                   # the empty state
)
HOURS = 72
MAX_IMAGES = 6
# The server allows 60 writes a minute per account; stay under it (about 3 minutes in total).
WRITES_PER_MINUTE = 50


def hour(value):
    """'2026-12-04T05:00:00+00:00' and '2026-12-04 05:00:00' name the same UTC hour."""
    return value.replace(' ', 'T')[:13]


def seed(base, email, password, images=None, session=None):
    session = session or requests.Session()
    session.trust_env = False
    token = None
    writes = deque()

    def call(method, path, allowed=(200, 201), **kwargs):
        headers = dict(kwargs.pop('headers', {}))
        if method == 'POST' and token:
            if len(writes) >= WRITES_PER_MINUTE:
                time.sleep(max(0, writes.popleft() + 61 - time.monotonic()))
            writes.append(time.monotonic())
        if token:
            headers['Authorization'] = 'Bearer ' + token
        response = session.request(method, base.rstrip('/') + '/api' + path, headers=headers,
                                   timeout=120, allow_redirects=False, **kwargs)
        if response.status_code not in allowed:
            raise RuntimeError(f'{method} {path} failed: HTTP {response.status_code} {response.text[:200]}')
        return response

    credentials = dict(email=email, password=password)
    call('POST', '/auth/register', allowed=(201, 409), json=credentials)
    token = call('POST', '/auth/login', json=credentials).json()['access_token']

    def named(path, name, body):
        found = [row for row in call('GET', path + '?page_size=100').json()['items'] if row['name'] == name]
        return found[0] if found else call('POST', path, json=dict(name=name, **body)).json()['item']

    farm = named('/farm/farms', FARM, dict(address='Điện Bàn, Quảng Nam', notes='Dữ liệu mẫu để trình diễn.'))
    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    today = date.today()
    plots, readings = [], 0
    for name, area, temperature, humidity in PLOTS:
        plot = named(f'/farm/farms/{farm["id"]}/plots', name, dict(area_ha=area, location_text='Điện Bàn'))
        seasons = call('GET', f'/farm/plots/{plot["id"]}/seasons?page_size=100').json()['items']
        if not seasons:
            call('POST', f'/farm/plots/{plot["id"]}/seasons', json=dict(
                name='Vụ demo', start_date=(today - timedelta(days=55)).isoformat(),
                end_date=(today + timedelta(days=50)).isoformat()))
        plots.append(plot)
        if temperature is None:
            continue
        # The server cannot tell a repeated hour apart without a device code, so skip what is there.
        stored = call('GET', f'/iot/readings?plot_id={plot["id"]}&limit=200').json()['items']
        present = {hour(row['observed_at']) for row in stored}
        # Oldest first, so the newest reading is the one the app shows as current.
        for back in range(HOURS - 1, -1, -1):
            moment = now - timedelta(hours=back)
            if hour(moment.isoformat()) in present:
                continue
            # Daily wave: warmest and driest in the early afternoon in Viet Nam (07:00 UTC).
            wave = (math.cos((moment.hour - 7) / 24 * 2 * math.pi) + 1) / 2
            call('POST', '/iot/ingest', json=dict(
                plot_id=plot['id'], observed_at=moment.isoformat(),
                temperature=round(temperature[0] + (temperature[1] - temperature[0]) * wave, 1),
                humidity=round(humidity[1] - (humidity[1] - humidity[0]) * wave, 1)))
            readings += 1

    outcomes = []
    if images:
        files = sorted(p for p in Path(images).iterdir() if p.suffix.lower() in ('.jpg', '.jpeg', '.png'))
        for path in files[:MAX_IMAGES]:
            payload = path.read_bytes()
            response = call('POST', '/disease/detect', allowed=(200, 201, 400, 409, 413, 422, 429, 502, 503, 504),
                            headers={'Idempotency-Key': 'demo-' + hashlib.sha256(payload).hexdigest()[:32]},
                            files={'image': (path.name, payload)})
            body = response.json()
            outcomes.append(dict(file=path.name, http=response.status_code,
                                 result=body.get('status') or body.get('error', {}).get('code')))
    return dict(farm=farm['name'], plots=[p['name'] for p in plots], readings_sent=readings, images=outcomes)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--base', default='http://127.0.0.1:5000', help='backend address, without /api')
    parser.add_argument('--email', required=True)
    parser.add_argument('--images', type=Path, help=f'folder of rice leaf photos (first {MAX_IMAGES} are sent)')
    args = parser.parse_args()
    password = os.environ.get('AEGIS_DEMO_PASSWORD') or getpass.getpass('Demo account password: ')
    print(json.dumps(seed(args.base, args.email, password, args.images), ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
