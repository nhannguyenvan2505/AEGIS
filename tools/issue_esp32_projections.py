"""Issue and keep the 72-hour projection of every plot that sent readings recently.

    python tools/issue_esp32_projections.py                       # MySQL from backend/database/.env
    python tools/issue_esp32_projections.py --storage sqlite --database path/to/aegis.sqlite3

Run it once an hour (Windows Task Scheduler, cron, or a Railway cron job). A plot gets at most one kept
projection per issue hour, so running it twice in an hour changes nothing. Plots with too little history
are skipped and reported, never stored. Later, `GET /api/iot/projection-history` checks each kept
projection against the readings measured after it.
"""
import argparse
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'backend'))

from app.iot_mqtt import _db_cursor, _param, query_esp32_projection  # noqa: E402

RECENT_HOURS = 6   # a plot needs a reading this recent to be projected


def run(config):
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=RECENT_HOURS)).isoformat()
    with _db_cursor(config) as (cur, is_mysql):
        cur.execute(_param('SELECT DISTINCT plot_id FROM esp32_telemetry_readings '
                           'WHERE plot_id IS NOT NULL AND observed_at >= %s', is_mysql), (cutoff,))
        plots = sorted(str(row['plot_id']) for row in cur.fetchall())
    report = {'plots_seen': len(plots), 'kept': [], 'skipped': []}
    for plot_id in plots:
        result = query_esp32_projection(config, plot_ids=None, plot_id=plot_id)
        if result['status'] == 'forecast_ready':
            report['kept'].append(plot_id)
        else:
            report['skipped'].append({'plot_id': plot_id, 'reason': result.get('reason')})
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--storage', choices=('mysql', 'sqlite'), default='mysql')
    parser.add_argument('--database', type=Path, default=ROOT / 'backend/instance/aegis.sqlite3',
                        help='SQLite file (only with --storage sqlite)')
    args = parser.parse_args()
    from app.database_config import settings
    config = dict(settings(), STORAGE_BACKEND=args.storage, DATABASE_PATH=args.database)
    print(json.dumps(run(config), ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
