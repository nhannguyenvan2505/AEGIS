"""Read-only back-test of the 72-hour projection against what each plot's sensor measured afterwards.

    python tools/backtest_esp32_projection.py                       # MySQL from backend/database/.env
    python tools/backtest_esp32_projection.py --storage sqlite --database path/to/aegis.sqlite3
    python tools/backtest_esp32_projection.py --plot-id <uuid> --step-hours 3

For every plot with readings it replays the stored history, issues the projection at past origins using
only earlier hours, and reports the temperature/humidity error by lead time next to two simple baselines
(the plot's daily profile alone, and "the last value stays"), plus how often the projected risk level
matched the risk level of the hours that really followed. No disease labels are used or implied.

The result is only as real as the readings: the sources are listed per plot. Readings from a simulator or
from `/api/iot/ingest` test calls say how well the method fits that simulator, not a field.
Nothing is written to the database.
"""
import argparse
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'backend'))
sys.path.insert(0, str(ROOT / 'tools'))

from app.esp32_projection import DEFAULT_HISTORY_HOURS, HORIZON_HOURS, backtest_projection  # noqa: E402
from audit_iot_data import _reader  # noqa: E402


def run(config, *, plot_id=None, history_hours=DEFAULT_HISTORY_HOURS, step_hours=6):
    with _reader(config) as query:
        rows = query('SELECT plot_id, source, temperature, humidity, observed_at FROM esp32_telemetry_readings '
                     'WHERE plot_id IS NOT NULL ORDER BY plot_id, observed_at')
    plots = {}
    for row in rows:
        if plot_id and str(row['plot_id']) != plot_id:
            continue
        plots.setdefault(str(row['plot_id']), []).append(row)
    report = []
    for key, readings in plots.items():
        sources = {}
        for row in readings:
            sources[row['source']] = sources.get(row['source'], 0) + 1
        report.append({'plot_id': key, 'readings': len(readings), 'sources': sources,
                       'backtest': backtest_projection(readings, history_hours=history_hours,
                                                       horizon_hours=HORIZON_HOURS, step_hours=step_hours)})
    return {'plots': report,
            'warning': 'Chỉ có ý nghĩa với số đo thật của ESP32 chạy liên tục; số đo từ giả lập hoặc gọi ingest thử '
                       'chỉ cho biết phương pháp khớp giả lập đó.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--storage', choices=('mysql', 'sqlite'), default='mysql')
    parser.add_argument('--database', type=Path, default=ROOT / 'backend/instance/aegis.sqlite3',
                        help='SQLite file (only with --storage sqlite)')
    parser.add_argument('--plot-id')
    parser.add_argument('--history-hours', type=int, default=DEFAULT_HISTORY_HOURS)
    parser.add_argument('--step-hours', type=int, default=6)
    args = parser.parse_args()
    from app.database_config import settings
    config = dict(settings(), STORAGE_BACKEND=args.storage, DATABASE_PATH=args.database)
    print(json.dumps(run(config, plot_id=args.plot_id, history_hours=args.history_hours,
                        step_hours=args.step_hours), ensure_ascii=False, indent=2, default=str))


if __name__ == '__main__':
    main()
