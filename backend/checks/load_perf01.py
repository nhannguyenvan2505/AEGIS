"""TC-PERF-01: 20 concurrent users, CRUD/read mix, 5 minutes (scenario fixed 04/12/2026).

Each user sends the next request as soon as the answer arrives. The rotation is the 13
operations of the NFR01 benchmark (12 reads, one plot creation) plus one plot update and
the deletion of a plot this run created. One invocation is one run on an empty database
whose name starts with "aegis_bench"; the case passes only when three runs all pass.

    python backend/checks/load_perf01.py --env-file <file with AEGIS_MYSQL_*> --out run1.json

--rate N sends a fixed N requests per second instead (comparison only, never the verdict).
Results describe the machine, server and data they were measured on.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import platform
import socket
import statistics
import subprocess
import sys
import tempfile
import time

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
import benchmark_nfr01 as bench  # noqa: E402

USERS, SECONDS, TARGET_MS, MAX_ERROR_PCT = 20, 300, 500, 1.0
DELETE = 'DELETE farm/plots/<id>'


def plan(user, admin_headers):
    """(label, method, path, json body, headers); the delete path is filled in by the worker."""
    own = {'Authorization': 'Bearer ' + user['token']}
    return bench.operations(user, admin_headers) + [
        ('PUT farm/plots/<id>', 'put', '/api/farm/plots/' + user['plots'][2],
         {'name': 'Bench updated', 'area_ha': 0.5}, own),
        (DELETE, 'delete', None, {}, own),
    ]


def worker(base, user, admin_headers, number, deadline, interval, started, session):
    """Run the rotation until the deadline; returns (label, milliseconds, status) rows."""
    created, rows, step, sent = [], [], number, 0
    while time.monotonic() < deadline:
        operations = plan(user, admin_headers)
        label, method, path, body, headers = operations[step % len(operations)]
        step += 1
        if label == DELETE:
            if not created:  # a worker that starts late in the rotation has nothing to delete yet
                continue
            path = '/api/farm/plots/' + created.pop()
        if interval:
            time.sleep(max(0, started + sent * interval + number * interval / USERS - time.monotonic()))
        sent += 1
        begun = time.perf_counter()
        try:
            response = session.request(method.upper(), base + path, headers=headers, timeout=30,
                                       **({} if body is None else {'json': body}))
            status = response.status_code
            if label == 'POST farm/plots' and status == 201:
                created.append(response.json()['item']['id'])
        except requests.RequestException as exc:
            status = type(exc).__name__
        rows.append((label, (time.perf_counter() - begun) * 1000, status))
    return rows


def summarize(rows, elapsed):
    def figures(selected):
        times = [row[1] for row in selected]
        errors = [row for row in selected if row[2] not in (200, 201)]
        return dict(requests=len(selected), p50_ms=round(statistics.median(times), 1),
                    p95_ms=round(bench.percentile(times, .95), 1), p99_ms=round(bench.percentile(times, .99), 1),
                    errors=len(errors), error_kinds=sorted({str(row[2]) for row in errors}))

    total = figures(rows)
    error_pct = 100 * total['errors'] / total['requests']
    return dict(total, throughput_rps=round(len(rows) / elapsed, 1), error_rate_pct=round(error_pct, 3),
                passed=total['p95_ms'] < TARGET_MS and error_pct < MAX_ERROR_PCT,
                endpoints={label: figures([row for row in rows if row[0] == label])
                           for label in sorted({row[0] for row in rows})})


def run(base, users, admin_headers, seconds, rate):
    started = time.monotonic()
    interval = USERS / rate if rate else 0

    def one(number):
        with requests.Session() as session:
            session.trust_env = False
            return worker(base, users[number % len(users)], admin_headers, number, started + seconds,
                          interval, started, session)

    with ThreadPoolExecutor(max_workers=USERS) as pool:
        rows = [row for part in pool.map(one, range(USERS)) for row in part]
    return summarize(rows, time.monotonic() - started)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--env-file', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--seconds', type=int, default=SECONDS, help='shorter only to try the script')
    parser.add_argument('--rate', type=float, default=0, help='fixed requests per second; 0 (default) is unpaced')
    args = parser.parse_args()
    mysql = bench.mysql_options(args.env_file)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as work:
        config = bench.app_config(mysql, work)
        print('migrating and seeding...', flush=True)
        bench.migrate(mysql)
        users = bench.seed(config)
        from app import create_app
        app = create_app(config)
        app.logger.setLevel('ERROR')
        app.test_cli_runner().invoke(args=['bootstrap-admin', users[-1]['id'], '--reason', 'load test'])
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        base = f'http://127.0.0.1:{port}'
        # Kept next to the report: a failed run is explained by its server log.
        with open(args.out.with_suffix('.server.log'), 'wb') as log:
            # The server the NFR01 benchmark uses: a separate process, threaded Werkzeug.
            server = subprocess.Popen([sys.executable, '-B', bench.__file__, '--env-file', str(args.env_file),
                                       '--serve', str(port), '--work', work], stdout=log, stderr=subprocess.STDOUT,
                                      env=dict(os.environ, AEGIS_MQTT_ENABLED='0'),
                                      creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            try:
                for _ in range(200):
                    try:
                        requests.get(base + '/health', timeout=1)
                        break
                    except requests.RequestException:
                        if server.poll() is not None:
                            raise SystemExit('Load test server exited during startup')
                        time.sleep(0.2)

                def sign_in(user, path='/api/auth/login'):
                    answer = requests.post(base + path, timeout=60,
                                           json=dict(email=user['email'], password=bench.PASSWORD))
                    return answer.json()['access_token']

                for user in users:
                    user['token'] = sign_in(user)
                admin = {'Authorization': 'Bearer ' + sign_in(users[-1], '/api/admin/auth/login')}
                farmers = users[:-1]
                bench.load(base, farmers, admin, 5, 100)  # warm up, discarded
                print(f'measuring {USERS} users for {args.seconds} s...', flush=True)
                result = run(base, farmers, admin, args.seconds, args.rate)
            finally:
                server.terminate()
                server.wait(30)
    commit = subprocess.run(['git', '-C', str(bench.BACKEND), 'rev-parse', '--short', 'HEAD'],
                            capture_output=True, text=True).stdout.strip()
    report = dict(case='TC-PERF-01', commit=commit,
                  measured_at=datetime.now(timezone.utc).isoformat(timespec='seconds'),
                  machine=dict(system=platform.platform(), cpus=os.cpu_count(), python=platform.python_version()),
                  server='werkzeug threaded', users=USERS, seconds=args.seconds, rate_rps=args.rate or None,
                  counts_for_verdict=args.seconds >= SECONDS and not args.rate, result=result)
    args.out.write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps({k: v for k, v in result.items() if k != 'endpoints'}))


if __name__ == '__main__':
    main()
