"""Gửi số đo của mọi thiết bị ảo qua MQTT như mạch thật. Backend nhận và lưu như bình thường.

  backend\\.venv\\Scripts\\python.exe tools\\virtual_nodes\\simulator.py [--interval 60] [--device PH_NODE_01] [--once]
"""
import argparse
import json
import os
import time
from datetime import datetime, timezone

import common
import paho.mqtt.client as mqtt

from app.mqtt_settings import load_mqtt_settings, secure_client


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--interval', type=int, default=60, help='giây giữa hai lần gửi (10..240)')
    parser.add_argument('--device', action='append', default=[], help='chỉ chạy device_uid này (lặp lại được)')
    parser.add_argument('--once', action='store_true', help='gửi một lượt rồi thoát')
    args = parser.parse_args()
    if not 10 <= args.interval <= 240:  # quá 5 phút thì thiết bị bị coi là mất kết nối
        parser.error('--interval phải từ 10 đến 240')

    common.load_mqtt_env()
    config = load_mqtt_settings(os.environ)
    if config.error:
        raise SystemExit(f'Cấu hình MQTT chưa dùng được: {config.error}')
    if '+' in config.topic:
        topic_of = lambda uid: config.topic.replace('+', uid)  # noqa: E731
    else:
        topic_of = lambda uid: config.topic  # noqa: E731
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    secure_client(client, config)
    client.connect(config.broker, config.port, keepalive=60)
    client.loop_start()
    database = common.connect()
    try:
        while True:
            # Đọc lại mỗi chu kỳ: thiết bị mới đăng ký được nhận ngay, không cần khởi động lại.
            database.ping(reconnect=True)
            devices = common.virtual_devices(database, args.device)
            now = datetime.now(timezone.utc).replace(microsecond=0)
            for device in devices:
                payload = {'device_uid': device['device_uid'], 'observed_at': now.isoformat(),
                           **common.sample(device, now, args.interval)}
                client.publish(topic_of(device['device_uid']), json.dumps(payload), qos=1).wait_for_publish(timeout=10)
                print(now.astimezone(common.VN).strftime('%H:%M:%S'), device['field_name'], json.dumps(payload), flush=True)
            if not devices:
                print('Không có thiết bị ảo nào đang chạy.', flush=True)
            if args.once:
                return
            time.sleep(args.interval)
    except KeyboardInterrupt:
        pass
    finally:
        database.close()
        client.loop_stop()
        client.disconnect()


if __name__ == '__main__':
    main()
