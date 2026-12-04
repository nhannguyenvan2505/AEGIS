"""Create demo plots with synthetic hourly data and one forecast each, through the API.

Run inside the deployed backend container. The account is registered when it does not
exist; running again reuses its plots. The data is synthetic, never a field reading.

    docker compose exec backend python database/seed_forecast_demo.py --email demo@example.com

The password is asked for, or read from AEGIS_DEMO_PASSWORD.
"""
import argparse
import getpass
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools'))
from forecast_demo import seed  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--email', required=True)
    parser.add_argument('--base', default='http://127.0.0.1:5000', help='API of this deployment')
    args = parser.parse_args()
    password = os.environ.get('AEGIS_DEMO_PASSWORD') or getpass.getpass('Demo account password: ')
    print(json.dumps(seed(args.base, args.email, password)))


if __name__ == '__main__':
    main()
