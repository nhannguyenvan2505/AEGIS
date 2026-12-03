"""Tạo (hoặc xoá) lịch sử số đo cho thiết bị ảo, ghi thẳng vào MySQL, mỗi 5 phút một số đo.

  backend\\.venv\\Scripts\\python.exe tools\\virtual_nodes\\seed_history.py [--days 30] [--device PH_NODE_01] [--delete]

Chạy lại không bị trùng: dòng do script này tạo được xoá trước khi ghi. Không sinh cảnh báo.
"""
import argparse
from datetime import datetime, timedelta, timezone

import common

from app.iot_mqtt import evaluate_microclimate

SEED_SOURCE = 'virtual_seed'
STEP = 300


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--days', type=int, default=30)
    parser.add_argument('--device', action='append', default=[], help='chỉ device_uid này (lặp lại được)')
    parser.add_argument('--delete', action='store_true', help='xoá mọi số đo ảo (cả từ simulator) rồi thoát')
    args = parser.parse_args()
    if not 1 <= args.days <= 90:
        parser.error('--days phải từ 1 đến 90')

    connection = common.connect()
    try:
        devices = common.virtual_devices(connection, args.device)  # chỉ thiết bị ảo, không đụng mạch thật
        if not devices:
            raise SystemExit('Không có thiết bị ảo phù hợp.')
        end = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        end -= timedelta(minutes=end.minute % 5)
        moments = [end - timedelta(seconds=STEP * i) for i in range(args.days * 86400 // STEP, 0, -1)]
        for device in devices:
            uid, plot = device['device_uid'], device['plot_id']
            table = 'esp32_telemetry_readings' if device['sensor_type'] == 'air_climate' else 'iot_sensor_readings'
            with connection.cursor() as cur:
                if args.delete:
                    cur.execute(f'DELETE FROM {table} WHERE device_uid=%s', (uid,))
                    print(uid, 'đã xoá', cur.rowcount, 'số đo')
                else:
                    cur.execute(f'DELETE FROM {table} WHERE device_uid=%s AND source=%s', (uid, SEED_SOURCE))
                    # Không ghi đè khoảng đã có số đo nhận qua MQTT.
                    cur.execute(f'SELECT MIN(observed_at) first FROM {table} WHERE device_uid=%s', (uid,))
                    first = cur.fetchone()['first']
                    first = datetime.fromisoformat(str(first)).replace(tzinfo=timezone.utc) if first else None
                    wanted = [m for m in moments if first is None or m < first]
                    _insert(cur, device, plot, wanted)
                    print(uid, device['field_name'], 'đã ghi', len(wanted), 'số đo')
            connection.commit()
    except BaseException:
        connection.rollback()
        raise
    finally:
        connection.close()


def _insert(cur, device, plot, moments):
    uid = device['device_uid']
    rows = []
    if device['sensor_type'] == 'air_climate':
        for moment in moments:
            data = common.sample(device, moment, STEP)
            alert = evaluate_microclimate(data['temperature'], data['humidity'])
            stamp = moment.isoformat(timespec='seconds')
            rows.append((uid, plot, data['temperature'], data['humidity'], alert['level'], alert['disease'],
                         alert['message'], '', SEED_SOURCE, stamp, stamp))
        columns = ('device_uid,plot_id,temperature,humidity,alert_level,alert_disease,alert_message,'
                   'topic,source,observed_at,created_at')
        table = 'esp32_telemetry_readings'
    else:
        metric = device['sensor_type']
        for moment in moments:
            stamp = moment.replace(tzinfo=None)
            rows.append((uid, plot, metric, common.sample(device, moment, STEP)[metric], '', SEED_SOURCE, stamp, stamp))
        columns = 'device_uid,plot_id,metric,value,topic,source,observed_at,created_at'
        table = 'iot_sensor_readings'
    if rows:
        marks = ','.join(['%s'] * len(rows[0]))
        cur.executemany(f'INSERT INTO {table} ({columns}) VALUES ({marks})', rows)


if __name__ == '__main__':
    main()
