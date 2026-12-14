"""Opt-in MySQL core integration. Uses a newly created, disposable schema.

AEGIS_RUN_MYSQL_TESTS=1 enables provisioning with the Compose dev root user.
The test database name is generated here, never accepted from an environment.
"""
import copy
import io
import json
import logging
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from PIL import Image
from app import create_app
from app.repositories import repository
from app.storage import connect, save_analysis
from app.idempotency import reserve
from app.iot_mqtt import bind_device_to_plot, save_esp32_reading
from app.iot_alerts import sweep_offline_alerts
from app.infection_alerts import sweep_infection_alerts
from app.limits import consume
from app.risk_alerts import raise_risk_alerts, risk_level

DATABASE = Path(__file__).resolve().parents[1] / 'database'


@unittest.skipUnless(os.environ.get('AEGIS_RUN_MYSQL_TESTS') == '1', 'requires explicit MySQL dev integration opt-in')
class MySQLCoreTests(unittest.TestCase):
    preload_schema = True  # False: start from an empty database

    @classmethod
    def setUpClass(cls):
        values = dict(line.split('=',1) for line in (DATABASE/'.env').read_text().splitlines()
                      if line and not line.startswith('#'))
        cls.database = 'aegis_test_' + uuid.uuid4().hex
        cls.mysql = dict(host='127.0.0.1',port=int(values.get('AEGIS_MYSQL_PORT',3307)),
                         user='aegis_app',password=values['AEGIS_MYSQL_PASSWORD'],database=cls.database)
        cls.root_command = ['docker','compose','--env-file',str(DATABASE/'.env'),'-f',str(DATABASE/'compose.yaml'),
                            'exec','-T','mysql','sh','-c','MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -uroot']
        result = subprocess.run(cls.root_command,input=f"CREATE DATABASE `{cls.database}` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci; GRANT ALL ON `{cls.database}`.* TO 'aegis_app'@'%';",
                                text=True,capture_output=True,timeout=30)
        if result.returncode:
            raise RuntimeError(result.stderr)
        cls.addClassCleanup(cls.drop_database)
        if not cls.preload_schema:
            return
        sql = f'USE `{cls.database}`;\n' + '\n'.join(
            path.read_text(encoding='utf-8') for path in sorted((DATABASE/'mysql').glob('*.sql')))
        result = subprocess.run(cls.root_command,input=sql,text=True,capture_output=True,timeout=60)
        if result.returncode:
            raise RuntimeError(result.stderr)

    @classmethod
    def drop_database(cls):
        # Name is generated in setUpClass; only this test's database is removed.
        if not cls.database.startswith('aegis_test_') or len(cls.database) != 43:
            raise RuntimeError('Invalid test schema cleanup target')
        result = subprocess.run(cls.root_command,input=f"DROP DATABASE `{cls.database}`; REVOKE ALL ON `{cls.database}`.* FROM 'aegis_app'@'%';",
                                text=True,capture_output=True,timeout=30)
        if result.returncode:
            raise RuntimeError(result.stderr)

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.config = dict(TESTING=True,STORAGE_BACKEND='mysql',MYSQL=self.mysql,
                           DATABASE_PATH=Path(self.temp.name)/'must-not-exist.sqlite3',
                           UPLOAD_DIR=Path(self.temp.name)/'uploads',REGISTER_IP_LIMIT=10000,
                           LOGIN_IP_LIMIT=10000,LOGIN_ACCOUNT_LIMIT=1000,FARM_WRITE_LIMIT=1000,DETECT_USER_LIMIT=1000)
        self.app = create_app(self.config)
        self.app.logger.setLevel(logging.ERROR)
        self.client = self.app.test_client()
        self.identifiers = []
        self.headers = []
        self.emails = []
        for _ in range(2):
            email = uuid.uuid4().hex + '@example.invalid'
            self.emails.append(email)
            credentials = dict(email=email,password='test-password-123')
            response = self.client.post('/api/auth/register',json=credentials)
            self.assertEqual(response.status_code,201,response.json)
            self.identifiers.append(response.json['user']['id'])
            response = self.client.post('/api/auth/login',json=credentials)
            self.assertEqual(response.status_code,200,response.json)
            self.headers.append({'Authorization':'Bearer '+response.json['access_token']})
        self.end = datetime(2026,10,24,tzinfo=timezone.utc)
        clock = patch('app.farm.now',return_value=self.end+timedelta(minutes=30))
        clock.start(); self.addCleanup(clock.stop)

    def post(self, path, body, owner=0):
        return self.client.post('/api/farm'+path,headers=self.headers[owner],json=body)

    def chain(self):
        response = self.post('/plots',dict(name='Ruộng thử',location_text='Khu thử'))
        self.assertEqual(response.status_code,201,response.json)
        plot = response.json['item']
        response = self.post('/plots/'+plot['id']+'/seasons',dict(name='Vụ thử',start_date='2026-10-01',end_date='2026-12-31'))
        self.assertEqual(response.status_code,201,response.json)
        season = response.json['item']
        response = self.post('/seasons/'+season['id']+'/devices',dict(name='Mock',source='mock',device_code='D1'))
        self.assertEqual(response.status_code,201,response.json)
        return plot,season,response.json['item']

    @staticmethod
    def result(*args):
        return dict(success=True,model_version='test-model',model_sha256='a'*64,status='detection_found',
                    timings=dict(ai_processing_ms=1.,ai_roundtrip_ms=2.),image=dict(width=32,height=32,orientation='exif_corrected'),
                    detections=[dict(class_id=0,disease='rice_blast',confidence=0.87654321,
                                     bbox=dict(x1=1.25,y1=2.5,x2=20.75,y2=25.125))])

    def detect(self, key='operation', payload=b'\x89PNG\r\n\x1a\ntest', owner=0, client=None):
        headers = dict(self.headers[owner], **{'Idempotency-Key':key})
        return (client or self.client).post('/api/disease/detect',headers=headers,
            data={'image':(io.BytesIO(payload),'image.png')})

    def test_farmer_token_opens_no_admin_route(self):
        # NFR04: the role is checked on every request, not only the token.
        public = {'/api/admin/ping', '/api/admin/auth/login'}
        seen = 0
        for rule in self.app.url_map.iter_rules():
            if not rule.rule.startswith('/api/admin') or rule.rule in public:
                continue
            path = re.sub(r'<(?:(\w+):)?\w+>', lambda m: '1' if m[1] == 'int' else str(uuid.uuid4()), rule.rule)
            for method in sorted(rule.methods - {'HEAD', 'OPTIONS'}):
                seen += 1
                with self.subTest(method=method, rule=rule.rule):
                    status = self.client.open(path, method=method, headers=self.headers[0]).status_code
                    self.assertIn(status, (401, 403))
        self.assertGreater(seen, 60)
        # Signing out of the admin API must not have ended the farmer's session.
        self.assertEqual(self.client.get('/api/auth/me', headers=self.headers[0]).status_code, 200)

    def test_auth_restart_logout_and_inactive_user(self):
        duplicate = self.client.post('/api/auth/register',json=dict(email=self.emails[0],password='test-password-123'))
        self.assertEqual(duplicate.status_code,409,duplicate.json)
        self.assertEqual(self.client.post('/api/auth/login',json=dict(email=self.emails[0],password='wrong-password-123')).status_code,401)
        restarted = create_app(self.config).test_client()
        self.assertEqual(restarted.get('/api/auth/me',headers=self.headers[0]).json['user']['id'],self.identifiers[0])
        self.assertEqual(restarted.post('/api/auth/logout',headers=self.headers[0]).status_code,200)
        self.assertEqual(self.client.get('/api/auth/me',headers=self.headers[0]).status_code,401)
        with repository(self.config) as repo:
            repo.execute("UPDATE users SET status='locked' WHERE external_id=%s",(self.identifiers[1],))
        self.assertEqual(self.client.get('/api/auth/me',headers=self.headers[1]).status_code,401)
        self.assertFalse(self.config['DATABASE_PATH'].exists())
        with connect(self.config) as db:
            self.assertEqual(db.execute('SELECT id FROM users WHERE id=?',(self.identifiers[0],)).fetchone()[0],self.identifiers[0])

    def test_profile_uses_the_existing_user_columns(self):
        response = self.client.put('/api/auth/profile',headers=self.headers[0],json=dict(full_name='Nguyễn Văn Minh',phone='0912345678'))
        self.assertEqual(response.status_code,200,response.json)
        with repository(self.config) as repo:
            row = repo.one('SELECT full_name,phone FROM users WHERE external_id=%s',(self.identifiers[0],))
        self.assertEqual((row['full_name'],row['phone']),('Nguyễn Văn Minh','0912345678'))
        other = self.client.get('/api/auth/profile',headers=self.headers[1]).json['profile']
        self.assertEqual((other['id'],other['full_name'],other['phone']),(self.identifiers[1],None,None))

    def test_personal_tasks(self):
        response = self.post('/tasks', dict(description='Tưới cây', due_date='2027-01-01'))
        self.assertEqual(response.status_code, 201)
        path = '/api/farm/tasks/' + response.json['item']['id']
        self.assertEqual(self.client.patch(path, headers=self.headers[1], json={'done': True}).status_code, 404)
        for done in [True, True, False]:
            self.assertIs(self.client.patch(path, headers=self.headers[0], json={'done': done}).json['item']['done'], done)
            task = self.client.get('/api/farm/tasks', headers=self.headers[0]).json['items'][0]
            self.assertEqual(task['due_date'], '2027-01-01')
            self.assertIs(task['done'], done)
        changes = dict(description='Bón phân', due_date='2027-01-02')
        self.assertEqual(self.client.put(path, headers=self.headers[1], json=changes).status_code, 404)
        self.assertEqual(self.client.delete(path, headers=self.headers[1]).status_code, 404)
        self.assertEqual(self.client.put(path, headers=self.headers[0], json=changes).json['item']['due_date'], changes['due_date'])
        self.assertEqual(self.client.delete(path, headers=self.headers[0]).status_code, 204)
        self.assertEqual(self.client.get('/api/farm/tasks', headers=self.headers[0]).json['items'], [])

    def test_farm_roundtrip_owner_and_device_uniqueness(self):
        plot,season,device = self.chain()
        for route,expected in [('/plots/'+plot['id'],plot),('/seasons/'+season['id'],season),('/devices/'+device['id'],device)]:
            self.assertEqual(self.client.get('/api/farm'+route,headers=self.headers[0]).json['item'],expected)
            self.assertEqual(self.client.get('/api/farm'+route,headers=self.headers[1]).status_code,404)
        for route in ['/plots','/plots/'+plot['id']+'/seasons','/seasons/'+season['id']+'/devices']:
            response=self.client.get('/api/farm'+route,headers=self.headers[0])
            self.assertEqual(response.json['pagination']['total'],1,response.json)
        duplicate=self.post('/seasons/'+season['id']+'/devices',dict(name='Other',source='mock',device_code='D1'))
        self.assertEqual(duplicate.status_code,409)
        self.assertEqual(self.post('/plots/'+plot['id']+'/seasons',dict(name='Spoof',start_date='2026-10-01'),1).status_code,404)

    def admin_session(self, index=0):
        result = self.app.test_cli_runner().invoke(args=[
            'bootstrap-admin',self.identifiers[index],'--reason','MySQL integration acceptance'])
        self.assertEqual(result.exit_code,0,result.output)
        def demote():
            with repository(self.config) as repo:
                repo.execute("""UPDATE users SET role_id=(SELECT role_id FROM roles WHERE role_name='farmer')
                    WHERE external_id=%s""",(self.identifiers[index],))
        self.addCleanup(demote)
        response = self.client.post('/api/admin/auth/login',
            json=dict(email=self.emails[index],password='test-password-123'))
        self.assertEqual(response.status_code,200,response.json)
        return {'Authorization':'Bearer '+response.json['access_token']}

    def test_admin_sign_in_rules_and_session_end(self):
        def login(email, password='test-password-123'):
            return self.client.post('/api/admin/auth/login',json=dict(email=email,password=password))
        def refused(response):
            self.assertEqual((response.status_code,response.json['error']['code']),(401,'invalid_login'),response.json)
            self.assertNotIn('access_token',response.json)
        def me(headers):
            return self.client.get('/api/admin/auth/me',headers=headers).status_code
        refused(login(self.emails[1]))  # a farmer with the right password
        first = self.admin_session()
        second = {'Authorization':'Bearer '+login(self.emails[0]).json['access_token']}
        refused(login(self.emails[0],'wrong-password-123'))
        self.assertEqual(me(self.headers[1]),401)  # a mobile token is not an admin session
        # Changing the password needs the old one and ends the other admin sessions.
        def change(old):
            return self.client.post('/api/admin/auth/change-password',headers=first,
                                    json=dict(old_password=old,new_password='changed-password-123'))
        refused(change('wrong-password-123'))
        self.assertEqual(change('test-password-123').status_code,200)
        self.assertEqual((me(first),me(second)),(200,401))
        refused(login(self.emails[0]))
        self.assertEqual(login(self.emails[0],'changed-password-123').status_code,200)
        self.assertEqual(self.client.post('/api/admin/auth/logout',headers=first).status_code,200)
        self.assertEqual(me(first),401)
        with repository(self.config) as repo:
            repo.execute("UPDATE users SET status='locked' WHERE external_id=%s",(self.identifiers[0],))
        refused(login(self.emails[0],'changed-password-123'))
        with repository(self.config) as repo:
            actions = [row['action'] for row in repo.all('''SELECT a.action FROM audit_logs a
                JOIN users u ON u.user_id=a.user_id WHERE u.external_id=%s AND a.action LIKE 'admin.%%'
                ORDER BY a.action''',(self.identifiers[0],))]
        self.assertEqual(actions,['admin.change_password']+['admin.login']*3+['admin.logout'])
        # Attempts on one account are limited.
        with patch.dict(self.app.config,LOGIN_ACCOUNT_LIMIT=1):
            email = 'limit-'+uuid.uuid4().hex+'@example.com'
            refused(login(email))
            self.assertEqual(login(email).status_code,429)

    def bind(self, owner, uid, plot):
        return self.client.put('/api/iot/bindings',headers=self.headers[owner],json=dict(device_uid=uid,plot_id=plot))

    def test_only_admin_registered_devices_can_be_claimed(self):
        plot,season,mock = self.chain()
        response = self.post('/plots',dict(name='Ruộng khác',location_text='Khu khác'),1)
        self.assertEqual(response.status_code,201,response.json)
        other_plot = response.json['item']['id']
        uid = 'ESP32-'+uuid.uuid4().hex[:20]
        save_esp32_reading(self.config,dict(device_uid=uid,temperature=26.0,humidity=70.0))
        # Nobody has registered it yet, not even its future owner may claim it.
        for owner,target in ((0,plot['id']),(1,other_plot)):
            response = self.bind(owner,uid,target)
            self.assertEqual((response.status_code,response.json['error']['code']),(404,'device_not_registered'))
        admin = self.admin_session()
        def register(device_uid, code):
            return self.client.post('/api/admin/devices',headers=admin,json=dict(season_id=season['id'],
                device_code=code,sensor_type='temperature',protocol='MQTT',source='field',device_uid=device_uid))
        response = register(uid,'HW-1')
        self.assertEqual(response.status_code,201,response.json)
        for invalid,code in (('Unknown','invalid_device_uid'),('mock:x','invalid_device_uid'),
                             ('ÉSP32','invalid_device_uid'),(uid.lower(),'device_uid_exists')):
            response = register(invalid,'HW-2')
            self.assertEqual(response.json['error']['code'],code,(invalid,response.json))
        # Registration alone routes new readings to the owner; older ones stay hidden.
        save_esp32_reading(self.config,dict(device_uid=uid,temperature=27.0,humidity=71.0))
        def latest(owner):
            return self.client.get('/api/iot/latest?device_uid='+uid,headers=self.headers[owner]).json
        self.assertEqual([item['temperature'] for item in latest(0)['items']],[27.0])
        for variant in (uid,uid.lower()):
            self.assertEqual(self.bind(1,variant,other_plot).status_code,409)
        self.assertEqual(self.bind(0,uid,plot['id']).status_code,200)
        self.assertEqual(latest(1)['items'],[])
        # A user's own mock device stays unavailable to others.
        self.assertEqual(self.bind(1,('mock:'+mock['id']).upper(),other_plot).status_code,409)

    def test_registry_routes_readings_whatever_the_letter_case(self):
        plot,season,_ = self.chain()
        registered = 'esp32-'+uuid.uuid4().hex[:20]
        response = self.client.post('/api/admin/devices',headers=self.admin_session(),json=dict(season_id=season['id'],
            device_code='HW-CASE',sensor_type='temperature',protocol='MQTT',source='field',device_uid=registered))
        self.assertEqual(response.status_code,201,response.json)
        saved = self.reading(registered.upper(),24.0,90.0)
        self.assertEqual(saved['plot_id'],plot['id'])
        with repository(self.config) as repo:
            row = repo.one('SELECT status,device_id FROM iot_devices WHERE device_uid=%s',(registered,))
            alert = repo.one('SELECT device_id FROM alerts WHERE device_id=%s',(row['device_id'],))
        self.assertEqual(row['status'],'online')
        self.assertIsNotNone(alert)

    def register_device(self, admin, season, uid, code, **extra):
        body = dict(season_id=season['id'],device_code=code,sensor_type='temperature',device_uid=uid)
        body.update(extra)
        return self.client.post('/api/admin/devices',headers=admin,json=body)

    def test_season_lifecycle_sql(self):
        import pymysql
        plot = self.post('/plots',dict(name='Lifecycle plot',location_text='x')).json['item']
        seasons = '/plots/'+plot['id']+'/seasons'
        created = self.post(seasons,dict(name='Vụ Mùa',start_date='2026-01-01')).json['item']
        url = '/api/farm/seasons/'+created['id']
        device = self.post('/seasons/'+created['id']+'/devices',
                           dict(name='Test', source='mock', device_code='plot-history'))
        self.assertEqual(device.status_code, 201, device.json)
        self.assertEqual(self.client.get(url,headers=self.headers[0]).json['item'],created)
        following = dict(name='Vụ Hè Thu',start_date='2099-01-01')
        self.assertEqual(self.post(seasons,following).json['error']['code'],'season_still_open')
        saved = self.client.put(url,headers=self.headers[0],
            json=dict(name='Vụ Thu Đông',start_date='2026-02-01',end_date='2026-12-31'))
        self.assertEqual(saved.status_code,200)
        self.assertEqual(saved.json['item'],dict(created,name='Vụ Thu Đông',start_date='2026-02-01',end_date='2026-12-31'))
        ended = self.post('/seasons/'+created['id']+'/end',{}).json['item']
        self.assertEqual(ended['status'],'completed')
        self.assertRegex(ended['actual_end_date'],r'^\d{4}-\d{2}-\d{2}$')
        upcoming = self.post(seasons,following)
        self.assertEqual(upcoming.status_code,201)
        cancelled = self.post('/seasons/'+upcoming.json['item']['id']+'/end',{}).json['item']
        self.assertEqual((cancelled['status'],cancelled['actual_end_date']),('cancelled',None))
        self.assertEqual(self.client.put(url,headers=self.headers[0],
            json=dict(name='X',start_date='2026-02-01')).json['error']['code'],'season_ended_readonly')
        self.assertEqual(self.client.delete(url,json={},headers=self.headers[0]).status_code,200)
        self.assertEqual(self.client.get(url,headers=self.headers[0]).status_code,404)
        listing = self.client.get('/api/farm'+seasons,headers=self.headers[0]).json
        self.assertEqual([item['id'] for item in listing['items']],[upcoming.json['item']['id']])
        plot_url = '/api/farm/plots/' + plot['id']
        def remove(path):
            return self.client.delete(path, json={}, headers=self.headers[0])
        self.assertEqual(remove(plot_url).status_code, 409)
        self.assertEqual(remove('/api/farm/seasons/' + upcoming.json['item']['id']).status_code, 200)
        self.assertEqual(remove(plot_url).status_code, 200)
        self.assertEqual(self.client.get(plot_url, headers=self.headers[0]).status_code, 404)
        with pymysql.connect(**self.mysql) as connection, connection.cursor() as cursor:
            cursor.execute('''SELECT c.field_id, d.field_id FROM crop_cycles c
                JOIN iot_devices d ON d.crop_cycle_id=c.crop_cycle_id
                WHERE c.external_id=%s AND c.deleted_at IS NOT NULL''', (created['id'],))
            self.assertEqual(cursor.fetchone(), (None, None))

    def farmer_with_season(self, owner):
        plot = self.post('/plots',dict(name='Ruộng '+uuid.uuid4().hex[:6],location_text='x'),owner).json['item']
        season = self.post('/plots/'+plot['id']+'/seasons',
            dict(name='Vụ',start_date='2026-10-01',end_date='2026-12-31'),owner).json['item']
        return plot['id'],season

    def ingest(self, owner, uid, temperature):
        return self.client.post('/api/iot/ingest',headers=self.headers[owner],
            json=dict(device_uid=uid,temperature=temperature,humidity=60.0))

    def temperatures(self, owner, uid):
        response = self.client.get('/api/iot/latest?device_uid='+uid,headers=self.headers[owner])
        return sorted(item['temperature'] for item in response.json['items'])

    def test_owner_can_send_over_http_from_a_registered_device_without_binding(self):
        _,season = self.farmer_with_season(0)
        uid = 'ESP32-'+uuid.uuid4().hex[:20]
        self.assertEqual(self.register_device(self.admin_session(),season,uid,'HW-HTTP').status_code,201)
        response = self.ingest(0,uid,26.0)
        self.assertEqual(response.status_code,201,response.json)
        self.assertEqual(self.temperatures(0,uid),[26.0])
        for variant in (uid,'ESP32-NOT-REGISTERED','Unknown'):
            self.assertEqual(self.ingest(1,variant,30.0).status_code,404,variant)

    def test_unregistered_hardware_shows_the_newest_reading_of_each_board(self):
        plot,season = self.farmer_with_season(0)
        admin = self.admin_session()
        seen,silent,known = ('ESP32-'+uuid.uuid4().hex[:20] for _ in range(3))
        self.assertEqual(self.register_device(admin,season,known,'HW-KNOWN').status_code,201)
        for uid in (seen,silent):
            bind_device_to_plot(self.config,uid,plot)
        self.reading(seen,21.0,60.0)
        self.reading(known,30.0,60.0)
        self.reading(seen.lower(),22.0,61.0)
        response = self.client.get('/api/admin/devices/unregistered',headers=admin)
        self.assertEqual(response.status_code,200,response.json)
        items = {item['device_uid']:item for item in response.json['items']}
        self.assertNotIn(known,items)
        self.assertEqual((items[seen]['last_temperature'],items[seen]['connection_status']),(22.0,'online'))
        self.assertEqual((items[silent]['last_temperature'],items[silent]['last_reading_at'],
                          items[silent]['connection_status']),(None,None,'offline'))

    def test_admin_releases_a_device_so_another_farmer_can_have_it(self):
        plot_a,season_a = self.farmer_with_season(0)
        plot_b,season_b = self.farmer_with_season(1)
        admin = self.admin_session()
        uid = 'ESP32-'+uuid.uuid4().hex[:20]
        first = self.register_device(admin,season_a,uid,'HW-MOVE-A')
        self.assertEqual(first.status_code,201,first.json)
        record = first.json['id']
        self.assertEqual(self.bind(0,uid,plot_a).status_code,200)
        self.assertEqual(self.ingest(0,uid,21.0).status_code,201)
        release = '/api/admin/devices/'+record+'/release'
        self.assertEqual(self.client.post(release,headers=self.headers[0]).status_code,401)
        response = self.client.post(release,headers=admin)
        self.assertEqual(response.status_code,200,response.json)
        self.assertEqual(response.json['released_device_uid'],uid)
        # Nobody holds it now, and the placeholder cannot be used as an id.
        detail = self.client.get('/api/admin/devices/'+record,headers=admin).json['device']
        placeholder = 'released:'+record
        self.assertEqual((detail['device_uid'],detail['sensor_type'],detail['status']),
                         (placeholder,None,'inactive'))
        self.assertIsNone(self.reading(uid,22.0,60.0)['plot_id'])
        self.assertEqual(self.ingest(0,uid,23.0).status_code,404)
        self.assertIsNone(self.reading(placeholder,22.5,60.0)['plot_id'])
        self.assertEqual(self.ingest(0,placeholder,23.5).status_code,404)
        self.assertEqual(self.bind(0,placeholder,plot_a).status_code,400)
        rejected = self.register_device(admin,season_b,placeholder,'HW-BAD')
        self.assertEqual(rejected.json['error']['code'],'invalid_device_uid')
        self.assertEqual(self.client.post(release,headers=admin).json['error']['code'],'nothing_to_release')
        # The old field gets its sensor slot back, and farmer B receives the hardware.
        again = self.register_device(admin,season_a,'ESP32-'+uuid.uuid4().hex[:20],'HW-NEW-A')
        self.assertEqual(again.status_code,201,again.json)
        moved = self.register_device(admin,season_b,uid,'HW-MOVE-B')
        self.assertEqual(moved.status_code,201,moved.json)
        self.assertEqual(self.ingest(1,uid,31.0).status_code,201)
        second_plot,_ = self.farmer_with_season(1)
        self.assertEqual(self.bind(1,uid,second_plot).status_code,200)
        self.assertEqual(self.ingest(1,uid,32.0).status_code,201)
        self.assertEqual(self.bind(0,uid,plot_a).status_code,409)
        self.assertEqual(self.ingest(0,uid,40.0).status_code,404)
        # Each farmer keeps exactly their own history.
        self.assertEqual(self.temperatures(0,uid),[21.0])
        self.assertEqual(self.temperatures(1,uid),[31.0,32.0])
        with repository(self.config) as repo:
            logged = repo.one('''SELECT details_json FROM audit_logs WHERE action='device.release'
                AND entity_id=%s''',(record,))
        self.assertEqual(json.loads(logged['details_json'])['device_uid'],uid)

    def test_release_refuses_devices_without_a_hardware_id(self):
        _,_,mock = self.chain()
        admin = self.admin_session()
        response = self.client.post('/api/admin/devices/'+mock['id']+'/release',headers=admin)
        self.assertEqual((response.status_code,response.json['error']['code']),(409,'nothing_to_release'))
        self.assertEqual(self.client.post('/api/admin/devices/'+str(uuid.uuid4())+'/release',
                                          headers=admin).status_code,404)

    def test_release_wins_over_a_concurrent_owner_bind(self):
        plot,season = self.farmer_with_season(0)
        admin = self.admin_session()
        for attempt in range(8):
            uid = 'ESP32-'+uuid.uuid4().hex[:20]
            created = self.register_device(admin,season,uid,f'HW-RACE-{attempt}',sensor_type='humidity')
            self.assertEqual(created.status_code,201,created.json)
            with ThreadPoolExecutor(max_workers=2) as pool:
                owner = pool.submit(lambda: self.app.test_client().put('/api/iot/bindings',
                    headers=self.headers[0],json=dict(device_uid=uid,plot_id=plot)))
                release = pool.submit(lambda: self.app.test_client().post(
                    '/api/admin/devices/'+created.json['id']+'/release',headers=admin))
                owner,release = owner.result(),release.result()
            self.assertEqual(release.status_code,200,release.json)
            self.assertIn(owner.status_code,(200,404),owner.json)
            # Whatever the order, nothing keeps the released device on the plot.
            self.assertIsNone(self.reading(uid,20.0+attempt,60.0)['plot_id'],f'attempt {attempt}')

    def test_hardware_registration_defaults_to_a_field_source(self):
        _,season = self.farmer_with_season(0)
        admin = self.admin_session()
        created = self.register_device(admin,season,'ESP32-'+uuid.uuid4().hex[:20],'HW-SRC')
        self.assertEqual(created.status_code,201,created.json)
        detail = self.client.get('/api/admin/devices/'+created.json['id'],headers=admin).json['device']
        self.assertEqual((detail['source'],detail['is_simulated']),('field',False))

    def test_iot_audit_reads_mysql_without_changing_it(self):
        sys.path.insert(0,str(DATABASE.parents[1]/'tools'))
        from audit_iot_data import audit
        plot,uid = self.new_device()
        self.reading(uid,26.0,60.0)
        forged = 'ESP32-'+uuid.uuid4().hex[:20]
        save_esp32_reading(self.config,dict(device_uid=forged,temperature=26.0,humidity=60.0,plot_id=plot),
                           trust_plot_id=True)  # no assignment explains this plot
        def rows():
            with repository(self.config) as repo:
                return repo.all('SELECT * FROM esp32_telemetry_readings ORDER BY reading_id')
        before = rows()
        report = audit(self.config)
        self.assertEqual(rows(),before)
        self.assertEqual(report['missing_tables'],[])
        self.assertEqual([item['owner_id'] for item in report['bindings'] if item['device_uid']==uid],
                         [self.identifiers[0]])
        self.assertEqual([(item['kind'],item['device_uid'],item['count']) for item in report['findings']
                          if item['device_uid'] in (uid,forged)],
                         [('mqtt_plot_without_assignment',forged,1)])
        json.dumps(report,default=str)

    def root_options(self):
        if getattr(self,'admin',None):
            return {key:value for key,value in self.admin.items() if key!='database'}
        values = dict(line.split('=',1) for line in (DATABASE/'.env').read_text().splitlines()
                      if line and not line.startswith('#'))
        return dict(host='127.0.0.1',port=int(values.get('AEGIS_MYSQL_PORT',3307)),user='root',
                    password=values['AEGIS_MYSQL_ROOT_PASSWORD'])

    def root_connection(self, database=None):
        import pymysql
        from pymysql.constants import CLIENT
        return pymysql.connect(**self.root_options(),database=database,charset='utf8mb4',autocommit=True,
                               client_flag=CLIENT.MULTI_STATEMENTS)

    def query_root(self, sql, database=None):
        with self.root_connection(database) as connection, connection.cursor() as cursor:
            cursor.execute(sql)
            return list(cursor.fetchall())

    def deployment(self):
        """An empty database and a schema-owning account, as the MySQL container image creates them."""
        suffix = uuid.uuid4().hex[:12]
        database = 'aegis_test_'+suffix
        migration = dict(self.root_options(),database=database,user='aegis_mig_'+suffix,password=uuid.uuid4().hex)
        runtime = ('aegis_run_'+suffix,uuid.uuid4().hex)
        self.addCleanup(self.query_root,f"DROP DATABASE IF EXISTS `{database}`")
        for user in (migration['user'],runtime[0]):
            self.addCleanup(self.query_root,f"DROP USER IF EXISTS '{user}'@'%'")
        self.query_root(f"CREATE DATABASE `{database}` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci")
        self.query_root(f"CREATE USER '{migration['user']}'@'%' IDENTIFIED BY '{migration['password']}'")
        self.query_root(f"GRANT ALL ON `{database}`.* TO '{migration['user']}'@'%'")
        return database,migration,runtime

    def test_deploy_init_provisions_once_and_the_runtime_account_can_serve(self):
        sys.path.insert(0,str(DATABASE))
        from deploy_init import initialize
        database,migration,(user,password) = self.deployment()
        def grants():
            return ' / '.join(row[0] for row in self.query_root(f"SHOW GRANTS FOR '{user}'@'%'"))
        result = initialize(self.root_options(),migration,user,password,'%')
        self.assertEqual((result['state'],result['account'],result['pending']),('provisioned','created',[]))
        self.assertIn('SELECT, INSERT, UPDATE, DELETE',grants())
        self.assertNotIn('ALL PRIVILEGES',grants())
        # The backend runs with the row-only account, including the views the schema defines.
        config = dict(self.config,MYSQL=dict(migration,user=user,password=password))
        client = create_app(config).test_client()
        credentials = dict(email=f'deploy-{uuid.uuid4().hex}@example.test',password='test-password-123')
        self.assertEqual(client.post('/api/auth/register',json=credentials).status_code,201)
        token = client.post('/api/auth/login',json=credentials).json['access_token']
        headers = {'Authorization':'Bearer '+token}
        farm = client.post('/api/farm/farms',headers=headers,json=dict(name='F',address='A'))
        self.assertEqual(farm.status_code,201,farm.json)
        self.assertEqual(client.get('/api/farm/plots',headers=headers).status_code,200)
        # Running again changes nothing, not even the password of the existing account.
        again = initialize(self.root_options(),migration,user,uuid.uuid4().hex,'%')
        self.assertEqual((again['state'],again['account']),('ready','kept'))
        self.assertEqual(client.get('/api/auth/me',headers=headers).status_code,200)

    def test_deploy_init_never_migrates_an_existing_database(self):
        sys.path.insert(0,str(DATABASE))
        from deploy_init import initialize
        from migrate import apply_schema
        database,migration,(user,password) = self.deployment()
        with self.root_connection(database) as connection:
            apply_schema(connection,through=6)
        result = initialize(self.root_options(),migration,user,password,'%')
        self.assertEqual((result['state'],result['pending'][0],result['account']),('pending',7,None))
        versions = [row[0] for row in self.query_root('SELECT version FROM schema_versions ORDER BY version',database)]
        self.assertEqual(versions,[2,3,4,5,6])
        self.assertEqual(self.query_root(f"SELECT COUNT(*) FROM mysql.user WHERE user='{user}'")[0][0],0)
        with self.assertRaises(ValueError):
            initialize(self.root_options(),migration,migration['user'],password,'%')

    def test_setup_script_never_migrates_or_regrants_an_existing_database(self):
        sys.path.insert(0,str(DATABASE))
        from migrate import apply_schema
        from setup_native_mysql import prepare_database
        database = 'aegis_test_'+uuid.uuid4().hex
        user = 'aegis_setup_'+uuid.uuid4().hex[:10]
        config = dict(database=database,user=user,password=uuid.uuid4().hex)
        self.addCleanup(self.query_root,f"DROP DATABASE IF EXISTS `{database}`")
        self.addCleanup(self.query_root,f"DROP USER IF EXISTS '{user}'@'localhost'")
        def grants():
            return ' / '.join(row[0] for row in self.query_root(f"SHOW GRANTS FOR '{user}'@'localhost'"))
        def versions():
            return [row[0] for row in self.query_root('SELECT version FROM schema_versions ORDER BY version',database)]
        # A new database: provisioned completely, with schema rights for the configured account.
        with self.root_connection() as connection:
            result = prepare_database(connection,config,dict(config))
        self.assertEqual((result['provisioned'],result['pending']),(True,[]))
        self.assertEqual(versions(),list(range(2,versions()[-1]+1)))
        self.assertIn('ALL PRIVILEGES',grants())
        # The same account reduced to row access, and a database that is behind.
        self.query_root(f"DROP DATABASE `{database}`")
        self.query_root(f"CREATE DATABASE `{database}` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci")
        with self.root_connection(database) as connection:
            apply_schema(connection,through=6)
        self.query_root(f"REVOKE ALL PRIVILEGES, GRANT OPTION FROM '{user}'@'localhost'")
        self.query_root(f"GRANT SELECT, INSERT, UPDATE, DELETE ON `{database}`.* TO '{user}'@'localhost'")
        before = grants()
        with self.root_connection() as connection:
            result = prepare_database(connection,config,dict(config))
        self.assertEqual((result['provisioned'],result['pending'][0]),(False,7))
        self.assertEqual(versions(),[2,3,4,5,6])
        self.assertEqual(grants(),before)

    def test_setup_script_gives_schema_rights_to_the_migration_account_when_separated(self):
        sys.path.insert(0,str(DATABASE))
        from setup_native_mysql import prepare_database
        database = 'aegis_test_'+uuid.uuid4().hex
        suffix = uuid.uuid4().hex[:10]
        runtime = dict(database=database,user='aegis_run_'+suffix,password=uuid.uuid4().hex)
        migration = dict(database=database,user='aegis_mig_'+suffix,password=uuid.uuid4().hex)
        self.addCleanup(self.query_root,f"DROP DATABASE IF EXISTS `{database}`")
        for account in (runtime,migration):
            self.addCleanup(self.query_root,f"DROP USER IF EXISTS '{account['user']}'@'localhost'")
        with self.root_connection() as connection:
            prepare_database(connection,runtime,migration)
        rows = self.query_root(f"SHOW GRANTS FOR '{migration['user']}'@'localhost'")
        self.assertIn('ALL PRIVILEGES',' / '.join(row[0] for row in rows))
        accounts = [row[0] for row in self.query_root('SELECT user FROM mysql.user')]
        self.assertNotIn(runtime['user'],accounts)  # create_runtime_user.py owns that account

    def alerts(self, owner, query=''):
        return self.client.get('/api/alerts'+query,headers=self.headers[owner])

    def acknowledge(self, owner, alert_id):
        return self.client.post(f'/api/alerts/{alert_id}/acknowledge',headers=self.headers[owner])

    def test_owner_reads_filters_and_acknowledges_alerts(self):
        plot,uid = self.connected_device()
        second,_ = self.farmer_with_season(0)
        self.reading(uid,24.0,90.0)   # rice blast, high
        self.reading(uid,30.0,90.0)   # sheath blight, warning
        response = self.alerts(0,'?plot_id='+plot)
        self.assertEqual(response.status_code,200,response.json)
        self.assertEqual(response.headers['Cache-Control'],'private, no-store')
        body = response.json
        newest,oldest = body['items']
        self.assertEqual((newest['severity'],oldest['severity']),('warning','high'))
        self.assertEqual(set(newest),{'id','plot_id','plot_name','farm_name','alert_type','severity','title',
                                      'message','status','generated_at','resolved_at'})
        self.assertTrue(newest['farm_name'])
        # A time range narrows the list; the badge still counts every unread alert.
        def at(hours):
            return (datetime.now(timezone.utc)+timedelta(hours=hours)).strftime('%Y-%m-%dT%H:%M:%SZ')
        inside = self.alerts(0,f'?plot_id={plot}&from={at(-1)}&to={at(1)}').json
        self.assertEqual([item['id'] for item in inside['items']],[newest['id'],oldest['id']])
        outside = self.alerts(0,f'?plot_id={plot}&from={at(1)}').json
        self.assertEqual((outside['items'],outside['pagination']['total'],outside['open_count']),([],0,2))
        self.assertEqual(self.alerts(0,f'?plot_id={plot}&to={at(-1)}').json['items'],[])
        for bad in ('from=yesterday','from=2026-12-02T00:00:00',f'from={at(1)}&to={at(-1)}',
                    f'from={at(-1)}&from={at(-1)}'):
            refused = self.alerts(0,'?'+bad)
            self.assertEqual((refused.status_code,refused.json['error']['code']),(400,'invalid_time_range'),bad)
        self.assertEqual((newest['plot_id'],newest['status'],newest['alert_type'],newest['resolved_at']),
                         (plot,'open','environment_anomaly',None))
        self.assertTrue(newest['generated_at'].endswith('+00:00'),newest['generated_at'])
        age = datetime.now(timezone.utc)-datetime.fromisoformat(newest['generated_at'])
        self.assertLess(abs(age.total_seconds()),120)
        self.assertEqual(body['pagination'],dict(page=1,page_size=20,total=2,total_pages=1,has_next=False))
        self.assertEqual(body['open_count'],2)
        # The id is the one the push notification carries.
        self.assertIn(newest['id'],[row['alert_id'] for row in self.push_rows()])
        one = self.client.get(f"/api/alerts/{newest['id']}",headers=self.headers[0])
        self.assertEqual((one.status_code,one.json['item']),(200,newest))
        paged = self.alerts(0,'?plot_id='+plot+'&page=2&page_size=1').json
        self.assertEqual(([item['id'] for item in paged['items']],paged['pagination']['has_next']),
                         ([oldest['id']],False))
        self.assertEqual(self.alerts(0,'?plot_id='+second).json['items'],[])
        for expected_open in (1,1):  # acknowledging twice is harmless
            done = self.acknowledge(0,newest['id'])
            self.assertEqual((done.status_code,done.json['item']['status']),(200,'acknowledged'),done.json)
            listed = self.alerts(0,'?plot_id='+plot+'&status=open').json
            self.assertEqual(([item['id'] for item in listed['items']],listed['open_count']),
                             ([oldest['id']],expected_open))
        with repository(self.config) as repo:
            repo.execute("UPDATE alerts SET status='resolved',resolved_at=UTC_TIMESTAMP() WHERE alert_id=%s",
                         (oldest['id'],))
        closed = self.acknowledge(0,oldest['id'])
        self.assertEqual((closed.status_code,closed.json['error']['code']),(409,'alert_resolved'))
        resolved = self.alerts(0,'?plot_id='+plot+'&status=resolved').json
        self.assertTrue(resolved['items'][0]['resolved_at'].endswith('+00:00'))
        self.assertEqual(resolved['open_count'],0)

    def test_alerts_are_private_to_the_plot_owner(self):
        plot,uid = self.new_device()
        self.reading(uid,24.0,90.0)
        alert = self.alerts(0,'?plot_id='+plot).json['items'][0]['id']
        stranger = self.alerts(1)
        self.assertEqual(stranger.status_code,200,stranger.json)
        self.assertNotIn(alert,[item['id'] for item in stranger.json['items']])
        foreign = self.alerts(1,'?plot_id='+plot)
        self.assertEqual((foreign.status_code,foreign.json['error']['code']),(404,'resource_not_found'))
        for response in (self.client.get(f'/api/alerts/{alert}',headers=self.headers[1]),
                         self.acknowledge(1,alert),self.acknowledge(0,987654321)):
            self.assertEqual((response.status_code,response.json['error']['code']),(404,'alert_not_found'))
        self.assertEqual(self.alerts(0,'?plot_id='+plot).json['items'][0]['status'],'open')
        self.assertEqual(self.client.get('/api/alerts').status_code,401)
        for query,code in (('?status=bad','invalid_status'),('?plot_id=nope','invalid_plot_id'),
                           ('?page=0','invalid_pagination'),('?page_size=101','invalid_pagination'),
                           ('?page=1&page=2','invalid_pagination')):
            response = self.alerts(0,query)
            self.assertEqual((response.status_code,response.json['error']['code']),(400,code),query)

    def alert_rows(self, plot):
        with repository(self.config) as repo:
            return list(repo.all("""SELECT a.alert_id,a.severity,a.source_key,a.alert_type FROM alerts a
                JOIN farm_fields f ON f.field_id=a.field_id WHERE f.external_id=%s ORDER BY a.alert_id""",(plot,)))

    def push_rows(self, user=0):
        with repository(self.config) as repo:
            return repo.all("""SELECT n.notification_id,n.delivery_status,n.attempts,n.last_error,n.alert_id
                FROM notifications n JOIN users u ON u.user_id=n.user_id
                WHERE u.external_id=%s AND n.channel='push' ORDER BY n.notification_id""",(self.identifiers[user],))

    def new_device(self):
        plot = self.chain()[0]['id']
        uid = 'ESP32-'+uuid.uuid4().hex[:20]
        bind_device_to_plot(self.config,uid,plot)
        return plot,uid

    def connected_device(self):
        """A device already seen by the account: its first-contact alert is removed, so a test sees only later ones."""
        plot,uid = self.new_device()
        # Values no test sends: an identical reading within the same second counts as a redelivery.
        self.reading(uid,25.0,55.0)
        with repository(self.config) as repo:
            repo.execute("""DELETE a FROM alerts a JOIN farm_fields f ON f.field_id=a.field_id
                WHERE f.external_id=%s AND a.alert_type='device_online'""",(plot,))
        return plot,uid

    def drain_push_queue(self):
        with repository(self.config) as repo:
            repo.execute("""UPDATE notifications SET delivery_status='failed' WHERE channel='push'
                AND delivery_status='pending'""")
            repo.execute("UPDATE push_deliveries SET receipt_checked_at=UTC_TIMESTAMP(6)")

    def reading(self, uid, temperature, humidity, **extra):
        return save_esp32_reading(self.config,dict(device_uid=uid,temperature=temperature,humidity=humidity,**extra))

    def test_a_device_going_silent_and_returning_is_listed(self):
        plot,uid = self.new_device()
        def kinds():
            return [(r['alert_type'],r['severity']) for r in self.alert_rows(plot)]
        def silence(seconds):
            with repository(self.config) as repo:
                repo.execute('''UPDATE esp32_telemetry_readings SET created_at=created_at-INTERVAL %s SECOND
                    WHERE plot_id=%s''',(seconds,plot))
                # Alerts age with the readings; the extra minute keeps them older than the last reading.
                repo.execute('''UPDATE alerts a JOIN farm_fields f ON f.field_id=a.field_id
                    SET a.generated_at=a.generated_at-INTERVAL %s SECOND WHERE f.external_id=%s''',(seconds+60,plot))
        # The first reading the account receives from a device is listed once.
        self.reading(uid,26.0,60.0)
        self.reading(uid,26.0,61.0)
        self.assertEqual(kinds(),[('device_online','info')])
        # A gap shorter than the 30 s limit, such as one lost packet, is not an outage.
        silence(10)
        self.reading(uid,26.0,61.5)
        self.assertEqual(kinds(),[('device_online','info')])
        # Nobody opened the list during the outage, so it is added with the return.
        silence(30*60)
        self.reading(uid,26.0,62.0)
        self.assertEqual(kinds(),[('device_online','info'),('device_offline','warning'),('device_online','info')])
        self.reading(uid,26.0,63.0)
        self.assertEqual(len(kinds()),3)
        # An outage the list already reported is not added twice.
        with repository(self.config) as repo:
            repo.execute('''UPDATE alerts a JOIN farm_fields f ON f.field_id=a.field_id
                SET a.generated_at=a.generated_at-INTERVAL 2 HOUR WHERE f.external_id=%s''',(plot,))
        silence(30*60)
        listed = self.alerts(0,'?plot_id='+plot).json['items']
        self.assertEqual(listed[0]['alert_type'],'device_offline')
        self.reading(uid,26.0,64.0)
        self.assertEqual([kind for kind,_ in kinds()][3:],['device_offline','device_online'])
        self.assertEqual(len(self.push_rows()),0)

    def test_push_worker_sweep_pushes_a_fresh_outage_once(self):
        plot,uid = self.new_device()
        # A second plot of the same owner; chain() would reuse device code D1.
        old_plot = self.post('/plots',dict(name='Ruộng cũ',location_text='Khu thử')).json['item']['id']
        old_uid = 'ESP32-'+uuid.uuid4().hex[:20]
        bind_device_to_plot(self.config,old_uid,old_plot)
        def silence(target, minutes):
            with repository(self.config) as repo:
                repo.execute('''UPDATE esp32_telemetry_readings SET created_at=created_at-INTERVAL %s MINUTE
                    WHERE plot_id=%s''',(minutes,target))
        # The first reading also lists device_online; only the outages matter here.
        def outages(target):
            return [r for r in self.alert_rows(target) if r['alert_type']=='device_offline']
        self.reading(uid,26.0,60.0)
        self.reading(old_uid,26.0,60.0)
        self.drain_push_queue()
        sweep_offline_alerts(self.config)  # both devices are still online
        self.assertEqual(outages(plot)+outages(old_plot),[])
        silence(plot,30)
        silence(old_plot,25*60)  # silent for more than a day before anyone noticed
        created = sweep_offline_alerts(self.config)
        rows,old_rows = outages(plot),outages(old_plot)
        self.assertEqual([(r['alert_type'],r['severity']) for r in rows+old_rows],
                         [('device_offline','warning'),('device_offline','warning')])
        self.assertLessEqual({rows[0]['alert_id'],old_rows[0]['alert_id']},set(created))
        # Only the fresh outage is pushed; the day-old one is listed only.
        self.assertEqual([r['alert_id'] for r in self.push_rows()],[rows[0]['alert_id']])
        with repository(self.config) as repo:
            pushed = repo.one('SELECT title,message FROM notifications WHERE alert_id=%s',(rows[0]['alert_id'],))
        self.assertEqual(pushed['title'],'Thiết bị IoT mất kết nối')
        self.assertIn('không gửi số đo từ',pushed['message'])
        # The next pass, and the alert list, do not report the same outage again.
        again = sweep_offline_alerts(self.config)
        self.assertFalse(set(again) & {r['alert_id'] for r in outages(plot)+outages(old_plot)})
        self.assertEqual(len(outages(plot)),1)
        self.alerts(0,'?plot_id='+plot)
        self.assertEqual(len(outages(plot)),1)
        self.assertEqual(len(self.push_rows()),1)

    def test_infection_sweep_assesses_keeps_and_pushes_a_high_risk_once_per_cooldown(self):
        plot,uid = self.new_device()
        end = datetime.now(timezone.utc).replace(minute=0,second=0,microsecond=0)
        for index in range(168):   # seven days; a 24-hour very humid, mild spell that ended 12 hours ago
            wet = 168-36 <= index < 168-12
            self.reading(uid,25.5 if wet else 31.0,98.0 if wet else 75.0,
                         observed_at=(end-timedelta(hours=168-index)+timedelta(minutes=20)).isoformat())
        self.drain_push_queue()
        created = sweep_infection_alerts(self.config)
        rows = [r for r in self.alert_rows(plot) if r['alert_type']=='high_risk']
        # Brown spot stays "medium" (its best band is warmer), so it is listed in the assessment but not pushed.
        self.assertEqual(sorted(r['source_key'] for r in rows),
                         ['infection:rice_blast:high','infection:sheath_blight:high'])
        self.assertEqual({r['severity'] for r in rows},{'high'})
        self.assertLessEqual({r['alert_id'] for r in rows},set(created))
        pushed = [r['alert_id'] for r in self.push_rows()]
        self.assertEqual(sorted(pushed),sorted(r['alert_id'] for r in rows))
        with repository(self.config) as repo:
            kept = repo.one('SELECT COUNT(*) n FROM esp32_infection_forecasts WHERE plot_id=%s',(plot,))['n']
            projections = repo.one('SELECT COUNT(*) n FROM esp32_projection_records WHERE plot_id=%s',(plot,))['n']
            message = repo.one('SELECT message FROM alerts WHERE source_key=%s',('infection:rice_blast:high',))['message']
        self.assertEqual((kept,projections),(1,1))
        self.assertIn('không phải chẩn đoán',message)
        # A second pass in the same hour and the 48-hour wait: nothing new, and nothing is stored twice.
        self.assertEqual(sweep_infection_alerts(self.config),[])
        self.assertEqual(len([r for r in self.alert_rows(plot) if r['alert_type']=='high_risk']),2)
        with repository(self.config) as repo:
            self.assertEqual(repo.one('SELECT COUNT(*) n FROM esp32_infection_forecasts WHERE plot_id=%s',(plot,))['n'],1)
        # The same assessment is served to the owner, kept for history, and a recorded disease is matched to it.
        data = self.client.get(f'/api/iot/infection-risk?plot_id={plot}',headers=self.headers[0]).json
        self.assertEqual(data['status'],'forecast_ready')
        today = (datetime.now(timezone.utc)+timedelta(hours=7)).date().isoformat()
        saved = self.client.post('/api/iot/observations',headers=self.headers[0],
                                 json=dict(plot_id=plot,disease='rice_blast',observed_on=today))
        self.assertEqual((saved.status_code,saved.json['created']),(201,True))
        history = self.client.get(f'/api/iot/infection-history?plot_id={plot}',headers=self.headers[0]).json
        self.assertEqual((len(history['items']),len(history['observations'])),(1,1))
        # Another owner sees neither.
        self.assertEqual(self.client.get(f'/api/iot/infection-history?plot_id={plot}',headers=self.headers[1]).status_code,404)

    def test_plot_report_reads_mysql_readings_alerts_and_diagnoses(self):
        plot,uid = self.new_device()
        self.reading(uid,24.0,90.0)   # rice blast, high
        self.reading(uid,26.0,70.0)
        with patch('app.routes.predict_image',side_effect=lambda payload,config,request_id:
                   dict(self.result(),request_id=request_id)):
            self.assertEqual(self.detect(key='report').status_code,200)
        today = datetime.now(timezone(timedelta(hours=7))).date()
        url = f'/api/farm/plots/{plot}/report?from={today-timedelta(days=1)}&to={today}'
        response = self.client.get(url,headers=self.headers[0])
        self.assertEqual(response.status_code,200,response.json)
        report = response.json['report']
        environment = report['environment']
        self.assertEqual(environment['total_readings'],2)
        self.assertEqual(sum(day['readings'] for day in environment['days']),2)
        self.assertEqual(min(day['temperature']['minimum'] for day in environment['days']),24.0)
        self.assertEqual(max(day['humidity']['maximum'] for day in environment['days']),90.0)
        self.assertEqual(([d.upper() for d in environment['devices']],[s['readings'] for s in environment['sources']]),([uid.upper()],[2]))
        self.assertTrue(environment['latest_observed_at'].endswith('+00:00'),environment['latest_observed_at'])
        listed = self.alerts(0,'?plot_id='+plot).json
        self.assertEqual((report['alerts']['total'],report['alerts']['unread']),
                         (listed['pagination']['total'],listed['open_count']))
        self.assertEqual([item['id'] for item in report['alerts']['items']],[item['id'] for item in listed['items']])
        self.assertEqual(report['diagnoses'],dict(scope='account',total=1,suspected=1,uncertain=0,no_sign=0,
            models=[dict(model_version='test-model',model_sha256='a'*64,analyses=1)]))
        before = f'/api/farm/plots/{plot}/report?from={today-timedelta(days=9)}&to={today-timedelta(days=2)}'
        empty = self.client.get(before,headers=self.headers[0]).json['report']
        self.assertEqual((empty['environment']['total_readings'],empty['alerts']['total'],empty['diagnoses']['total']),(0,0,0))
        self.assertEqual(self.client.get(url,headers=self.headers[1]).status_code,404)

    def test_microclimate_alerts_follow_levels_and_cooldown(self):
        plot,uid = self.connected_device()
        self.reading(uid,26.0,60.0)   # safe
        self.reading(uid,24.0,90.0,observed_at=(datetime.now(timezone.utc)-timedelta(hours=7)).isoformat())
        self.assertEqual(self.alert_rows(plot),[])
        # Warnings without a push: brown spot, then humidity that no disease rule covers.
        self.reading(uid,27.0,80.0)
        self.reading(uid,27.0,81.0)  # same warning inside the cooldown
        self.reading(uid,27.0,90.0)
        self.assertEqual([(r['severity'],r['source_key']) for r in self.alert_rows(plot)],
                         [('info','esp32:brown_spot'),('info','esp32:high_humidity')])
        self.assertEqual(len(self.push_rows()),0)
        self.reading(uid,24.0,90.0)   # high
        self.reading(uid,24.5,91.0)   # same disease within the cooldown
        self.reading(uid,30.0,90.0)   # medium, another disease
        rows = self.alert_rows(plot)[2:]
        self.assertEqual([(r['severity'],r['source_key'],r['alert_type']) for r in rows],
            [('high','esp32:rice_blast','environment_anomaly'),
             ('warning','esp32:sheath_blight','environment_anomaly')])
        self.assertEqual([r['alert_id'] for r in self.push_rows()],[r['alert_id'] for r in rows])
        def age(minutes):
            with repository(self.config) as repo:
                repo.execute('UPDATE alerts SET generated_at=generated_at-INTERVAL %s MINUTE WHERE alert_id=%s',
                             (minutes,rows[1]['alert_id']))
        age(23*60)    # still inside the 24 hour microclimate cooldown for the current disease
        self.reading(uid,30.5,91.0)
        self.assertEqual(len(self.alert_rows(plot)),4)
        age(61)       # past 24 hours
        self.reading(uid,31.0,92.0)
        self.assertEqual(len(self.alert_rows(plot)),5)
        self.reading(uid,23.5,93.0)   # transition back to rice_blast raises immediately
        self.assertEqual(len(self.alert_rows(plot)),6)

    def test_admin_thresholds_raise_their_own_alerts(self):
        plot,uid = self.connected_device()
        other = self.post('/plots',dict(name='Ruộng khác',location_text='x'),1).json['item']['id']
        admin = self.admin_session()
        def threshold(**data):
            response = self.client.post('/api/admin/thresholds',headers=admin,json=data)
            self.assertEqual(response.status_code,201,response.json)
            self.addCleanup(self.client.delete,'/api/admin/thresholds/'+str(response.json['id']),headers=admin)
            return response.json['id']
        with repository(self.config) as repo:
            repo.execute('DELETE FROM alert_thresholds')
        hot = threshold(metric='temperature',operator='gt',threshold_value=34,severity='critical',plot_id=plot)
        note = threshold(metric='humidity',operator='between',threshold_value=40,threshold_value_2=50,
                         severity='info',plot_id=plot)
        threshold(metric='temperature',operator='gt',threshold_value=10,severity='warning',plot_id=other)
        threshold(metric='temperature',operator='gt',threshold_value=10,severity='warning',plot_id=plot,is_active=False)
        threshold(metric='soil_ph',operator='gt',threshold_value=1,severity='warning',plot_id=plot)
        self.reading(uid,34.0,60.0)
        self.assertEqual(self.alert_rows(plot),[])
        self.reading(uid,35.5,45.0)
        self.reading(uid,36.0,45.5)  # same thresholds inside the cooldown
        rows = self.alert_rows(plot)
        self.assertEqual([(r['severity'],r['source_key']) for r in rows],
            [('critical',f'threshold:{hot}'),('info',f'threshold:{note}')])
        # 'info' is listed but never pushed.
        self.assertEqual([r['alert_id'] for r in self.push_rows()],[rows[0]['alert_id']])
        # A global threshold reaches every field, next to the built-in disease rule.
        wide = threshold(metric='humidity',operator='gte',threshold_value=90,severity='high')
        self.reading(uid,24.0,92.0)
        self.assertEqual([r['source_key'] for r in self.alert_rows(plot)][2:],['esp32:rice_blast',f'threshold:{wide}'])
        # Admin thresholds keep the 6 hour cooldown; the built-in rule waits 24 hours.
        with repository(self.config) as repo:
            repo.execute('''UPDATE alerts a JOIN farm_fields f ON f.field_id=a.field_id
                SET a.generated_at=a.generated_at-INTERVAL 361 MINUTE WHERE f.external_id=%s''',(plot,))
        self.reading(uid,24.0,93.0)
        self.assertEqual([r['source_key'] for r in self.alert_rows(plot)][4:],[f'threshold:{wide}'])

    def test_forecast_scores_raise_admin_risk_thresholds(self):
        plot = self.post('/plots',dict(name='Ruộng dự báo',location_text='x')).json['item']['id']
        season = self.post('/plots/'+plot+'/seasons',dict(name='Vụ thử',start_date='2026-10-01')).json['item']['id']
        admin = self.admin_session()
        def threshold(**data):
            response = self.client.post('/api/admin/thresholds',headers=admin,json=data)
            self.assertEqual(response.status_code,201,response.json)
            self.addCleanup(self.client.delete,'/api/admin/thresholds/'+str(response.json['id']),headers=admin)
            return response.json['id']
        with repository(self.config) as repo:
            repo.execute('DELETE FROM alert_thresholds')
        high = threshold(metric='risk_probability',operator='gte',threshold_value=.7,severity='high',plot_id=plot)
        note = threshold(metric='risk_probability',operator='between',threshold_value=.4,threshold_value_2=.8,severity='info')
        threshold(metric='risk_probability',operator='gte',threshold_value=.1,severity='high',plot_id=plot,is_active=False)
        threshold(metric='humidity',operator='gte',threshold_value=0,severity='high',plot_id=plot)
        def forecast(score, status='forecast_ready'):
            with repository(self.config) as repo:
                field = repo.one('SELECT field_id FROM farm_fields WHERE external_id=%s',(plot,))['field_id']
                cycle = repo.pk('farm_seasons',season)
                model = repo.one("SELECT model_version_id FROM model_versions WHERE artifact_sha256='risk-test'")
                model = model['model_version_id'] if model else repo.execute('''INSERT INTO model_versions(model_type,version_name,
                    algorithm,artifact_path,artifact_sha256) VALUES ('risk_prediction','risk-test','test','test','risk-test')''').lastrowid
                return raise_risk_alerts(repo,field_id=field,crop_cycle_id=cycle,model_version_id=model,result=dict(
                    status=status,score=score,disease='leaf_blast',issued_at='2026-12-03T07:00:00+07:00',
                    target_window_end='2026-12-06T07:00:00+07:00'))
        self.assertEqual(forecast(None,'insufficient_data'),(None,[]))
        prediction,created = forecast(.3)
        self.assertIsNotNone(prediction); self.assertEqual(created,[])
        forecast(.75)
        forecast(.9)  # inside the cooldown: the high threshold stays at one alert; the 0.4-0.8 band does not match
        rows = self.alert_rows(plot)
        self.assertEqual([(r['alert_type'],r['severity'],r['source_key']) for r in rows],
            [('high_risk','high',f'risk_threshold:{high}'),('high_risk','info',f'risk_threshold:{note}')])
        self.assertEqual([r['alert_id'] for r in self.push_rows()],[rows[0]['alert_id']])
        with repository(self.config) as repo:
            stored = repo.all('''SELECT p.probability,p.risk_level,p.window_start,d.disease_name FROM risk_predictions p
                JOIN diseases d ON d.disease_id=p.disease_id JOIN farm_fields f ON f.field_id=p.field_id
                WHERE f.external_id=%s ORDER BY p.prediction_id''',(plot,))
            linked = repo.one('SELECT prediction_id FROM alerts WHERE alert_id=%s',(rows[0]['alert_id'],))['prediction_id']
        self.assertEqual([(float(r['probability']),r['risk_level']) for r in stored],[(.3,'medium'),(.75,'critical'),(.9,'critical')])
        self.assertEqual({r['disease_name'] for r in stored},{'rice_blast'})
        self.assertEqual(stored[0]['window_start'],datetime(2026,12,3,0,0))
        self.assertIsNotNone(linked)
        self.assertEqual([risk_level(x) for x in (0,.25,.5,.75)],['low','medium','high','critical'])
        detail = self.client.get('/api/alerts/'+str(rows[0]['alert_id']),headers=self.headers[0])
        self.assertEqual(detail.status_code,200,detail.json)
        self.assertIn('chưa hiệu chỉnh',detail.json['item']['message'])

    def test_concurrent_readings_raise_one_alert(self):
        plot,uid = self.connected_device()
        with ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(lambda n: self.reading(uid,24.0,90.0+n/10),range(6)))
        self.assertEqual(len(self.alert_rows(plot)),1)
        self.assertEqual(len(self.push_rows()),1)

    def token(self, owner=0, method='post', **body):
        return getattr(self.client,method)('/api/notifications/push-tokens',headers=self.headers[owner],json=body)

    def test_push_tokens_queue_delivery_and_receipts(self):
        from app.push import PushTransportError, check_receipts, deliver
        self.drain_push_queue()
        first,second = (f'ExponentPushToken[{uuid.uuid4().hex}]' for _ in range(2))
        for bad in (dict(token='nope',platform='android'),dict(token=first,platform='web'),dict(token=first)):
            self.assertEqual(self.token(**bad).status_code,400,bad)
        self.assertEqual(self.token(token=first,platform='android').status_code,200)
        self.assertEqual(self.token(token=second,platform='ios').status_code,200)
        # Another account cannot delete a token it does not own.
        self.assertEqual(self.token(1,'delete',token=first).status_code,200)
        plot,uid = self.new_device()
        self.reading(uid,24.0,90.0)
        sent = []
        class Transport:
            fail = PushTransportError('http_503',True)
            def send(self, messages):
                if self.fail:
                    error, self.fail = self.fail, None
                    raise error
                sent.extend(messages)
                return [dict(status='ok',id='ticket-'+m['to'][-9:]) if m['to']==first else
                        dict(status='error',message='gone',details=dict(error='DeviceNotRegistered'))
                        for m in messages]
            def receipts(self, ids):
                return {i:dict(status='error',details=dict(error='DeviceNotRegistered')) for i in ids}
        transport = Transport()
        self.assertEqual(deliver(self.config,transport),dict(sent=0,failed=0,retry=1))
        row = self.push_rows()[0]
        self.assertEqual((row['delivery_status'],row['attempts'],row['last_error']),('pending',1,'http_503'))
        self.assertEqual(deliver(self.config,transport),dict(sent=0,failed=0,retry=0))  # backing off
        with repository(self.config) as repo:
            repo.execute('UPDATE notifications SET next_attempt_at=UTC_TIMESTAMP(6) WHERE notification_id=%s',
                         (row['notification_id'],))
        self.assertEqual(deliver(self.config,transport),dict(sent=1,failed=0,retry=0))
        self.assertEqual({m['to'] for m in sent},{first,second})
        self.assertEqual(sent[0]['data'],dict(alert_id=row['alert_id'],plot_id=plot))
        self.assertEqual(self.push_rows()[0]['delivery_status'],'sent')
        def active():
            with repository(self.config) as repo:
                return {r['expo_token'] for r in repo.all('''SELECT t.expo_token FROM push_tokens t
                    JOIN users u ON u.user_id=t.user_id WHERE u.external_id=%s AND t.disabled_at IS NULL''',
                    (self.identifiers[0],))}
        self.assertEqual(active(),{first})
        self.assertEqual(check_receipts(self.config,transport),dict(delivered=0,failed=0,waiting=0))  # too early
        self.assertEqual(check_receipts(self.config,transport,after_seconds=0),dict(delivered=0,failed=1,waiting=0))
        self.assertEqual(active(),set())
        # The same phone signing in as another account moves the token there.
        self.assertEqual(self.token(token=first,platform='android').status_code,200)
        self.assertEqual(self.token(1,token=first,platform='android').status_code,200)
        self.assertEqual(active(),set())

    def test_old_or_unreachable_notifications_are_not_sent(self):
        from app.push import deliver
        self.drain_push_queue()
        plot,uid = self.new_device()
        self.reading(uid,24.0,90.0)
        class Never:
            def send(self, messages):
                raise AssertionError('must not send')
        self.assertEqual(deliver(self.config,Never()),dict(sent=0,failed=1,retry=0))
        self.assertEqual(self.push_rows()[0]['last_error'],'no_active_token')
        self.reading(uid,30.0,90.0)
        with repository(self.config) as repo:
            repo.execute("UPDATE notifications SET created_at=created_at-INTERVAL 25 HOUR WHERE delivery_status='pending'")
        self.assertEqual(deliver(self.config,Never()),dict(sent=0,failed=1,retry=0))
        self.assertEqual(self.push_rows()[-1]['last_error'],'expired')

    def test_abandoned_idempotency_reservation_expires(self):
        user = self.identifiers[0]
        key_hash,state,_ = reserve(self.config,user,'abandoned',b'payload')
        self.assertEqual(state,'new')
        self.assertEqual(reserve(self.config,user,'abandoned',b'payload')[1],'running')
        def age(seconds):
            with repository(self.config) as repo:
                repo.execute('UPDATE inference_requests SET created_at=created_at-%s WHERE key_hash=%s',
                             (seconds,key_hash))
        age(240)  # inside the 300 s window, with room for a slow runner
        self.assertEqual(reserve(self.config,user,'abandoned',b'payload')[1],'running')
        age(61)
        self.assertEqual(reserve(self.config,user,'abandoned',b'other')[1],'conflict')
        self.assertEqual(reserve(self.config,user,'abandoned',b'payload')[1],'uncertain')
        with patch('app.routes.predict_image') as ai:
            response = self.detect(key='abandoned',payload=b'payload')
        self.assertEqual((response.status_code,response.json['error']['code']),(409,'idempotency_uncertain'))
        ai.assert_not_called()

    grant_host = '%'  # host of the application account that receives test grants

    def root_sql(self, sql):
        if getattr(self,'admin',None):  # native fixtures hold an administrator connection
            import pymysql
            from pymysql.constants import CLIENT
            with pymysql.connect(**self.admin,autocommit=True,client_flag=CLIENT.MULTI_STATEMENTS) as connection:
                with connection.cursor() as cursor:
                    cursor.execute(sql)
                    while cursor.nextset():
                        pass
            return
        result = subprocess.run(self.root_command,input=sql,text=True,capture_output=True,timeout=60)
        self.assertEqual(result.returncode,0,result.stderr)

    def test_runtime_account_reads_and_writes_but_cannot_change_schema(self):
        sys.path.insert(0,str(DATABASE))
        from create_runtime_user import runtime_account_statements
        user,password = 'aegis_rt_'+uuid.uuid4().hex[:12], uuid.uuid4().hex
        statements = runtime_account_statements(self.database,user,'%',password)
        self.addCleanup(self.root_sql,f"DROP USER IF EXISTS '{user}'@'%';")
        self.root_sql(';'.join(statements)+';')
        config = dict(self.config,MYSQL=dict(self.mysql,user=user,password=password))
        client = create_app(config).test_client()
        email = uuid.uuid4().hex+'@example.invalid'
        credentials = dict(email=email,password='test-password-123')
        self.assertEqual(client.post('/api/auth/register',json=credentials).status_code,201)
        token = client.post('/api/auth/login',json=credentials).json['access_token']
        headers = {'Authorization':'Bearer '+token}
        response = client.post('/api/farm/plots',headers=headers,json=dict(name='Runtime',location_text='x'))
        self.assertEqual(response.status_code,201,response.json)
        plot = response.json['item']['id']
        uid = 'ESP32-'+uuid.uuid4().hex[:20]
        bind_device_to_plot(config,uid,plot)
        self.assertIsNotNone(save_esp32_reading(config,dict(device_uid=uid,temperature=24.0,humidity=90.0))['id'])
        self.assertEqual(len(client.get('/api/iot/latest',headers=headers).json['items']),1)
        for statement in ('CREATE TABLE forbidden(x INT)','ALTER TABLE alerts ADD x INT','DROP TABLE alerts'):
            with self.assertRaisesRegex(sqlite3.OperationalError,'1142'):
                with repository(config) as repo:
                    repo.execute(statement)

    @unittest.skipUnless(shutil.which('mysqldump') or sys.platform == 'win32','needs the MySQL client tools')
    def test_deployment_backup_restores_into_an_empty_database(self):
        sys.path.insert(0,str(DATABASE))
        from backup_deploy import BackupError, backup, restore, verify
        plot,uid = self.new_device()
        self.reading(uid,24.0,90.0)
        with patch('app.routes.predict_image',side_effect=lambda payload,config,request_id:
                   dict(self.result(),request_id=request_id)):
            response = self.detect(key='backup')
        self.assertEqual(response.status_code,200,response.json)
        work = Path(self.temp.name)/'drill'
        # Earlier tests of this class stored images in their own temporary folders.
        with repository(self.config) as repo:
            stored = repo.all('SELECT i.image_url FROM crop_images i JOIN analysis_runs a ON a.image_id=i.image_id')
        for row in stored:
            path = Path(self.config['UPLOAD_DIR'])/row['image_url']
            if not path.is_file():
                path.write_bytes(b'earlier-test')
        admin = dict(self.mysql)
        record = backup(work/'backup',self.config['UPLOAD_DIR'],mysql=admin)
        self.assertEqual((record['mongo_database'],record['schema_versions'][-1]),(None,29))
        target = 'aegis_test_'+uuid.uuid4().hex
        self.root_sql(f"CREATE DATABASE `{target}` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci; "
                      f"GRANT ALL ON `{target}`.* TO '{admin['user']}'@'{self.grant_host}';")
        self.addCleanup(self.root_sql,f"DROP DATABASE `{target}`; REVOKE ALL ON `{target}`.* FROM '{admin['user']}'@'{self.grant_host}';")
        with self.assertRaisesRegex(BackupError,'must be empty'):
            restore(work/'backup',mysql=admin,uploads=work/'refused')
        result = restore(work/'backup',mysql=dict(admin,database=target),uploads=work/'uploads')
        self.assertGreaterEqual(result['images_checked'],1)
        self.assertGreaterEqual(result['views_checked'],1)
        # The signing key is a secret, not part of the backup: sessions survive only if it is provided.
        restored = dict(self.config,MYSQL=dict(admin,database=target),UPLOAD_DIR=work/'uploads',
                        JWT_SECRET=self.app.config['JWT_SECRET'])
        client = create_app(restored).test_client()
        detail = client.get('/api/disease/analyses/'+response.json['analysis_id']+'/image',headers=self.headers[0])
        self.assertEqual(detail.status_code,200)
        detail.close()
        from app.iot_mqtt import query_esp32_telemetry
        self.assertEqual(len(query_esp32_telemetry(restored,plot_ids=[plot])['items']),1)
        with (work/'backup'/'mysql.sql').open('ab') as stream:
            stream.write(b'-- tampered')
        with self.assertRaisesRegex(BackupError,'hash verification'):
            verify(work/'backup')

    def test_diagnosis_outcome_is_stored(self):
        region = dict(class_id=1,disease='brown_spot',confidence=0.2,bbox=dict(x1=1,y1=2,x2=10,y2=12))
        record = dict(diagnosis_status='uncertain_lesion',rice_probability=0.97,gatekeeper_method='yolo_cls',
                      gatekeeper_version='best.pt',gatekeeper_sha256='e'*64,uncertain_regions=[region])
        with patch('app.routes.predict_image',side_effect=lambda payload,config,request_id:
                   dict(self.result(),request_id=request_id,diagnosis_record=dict(record))):
            response = self.detect(key='diagnosis')
        self.assertEqual(response.status_code,200,response.json)
        self.assertNotIn('diagnosis_record',response.json)
        with repository(self.config) as repo:
            row = repo.one('''SELECT diagnosis_status,rice_probability,gatekeeper_method,gatekeeper_version,
                gatekeeper_sha256,uncertain_regions FROM analysis_runs WHERE external_id=%s''',
                (response.json['analysis_id'],))
        self.assertEqual(json.loads(row.pop('uncertain_regions')),[region])
        self.assertEqual(row,{k:v for k,v in record.items() if k!='uncertain_regions'})

    def model_rows(self, kind, sha):
        with repository(self.config) as repo:
            return list(repo.all('''SELECT model_version_id,version_name,metrics_json,is_active,artifact_path
                FROM model_versions WHERE model_type=%s AND artifact_sha256=%s''',(kind,sha)))

    def test_models_are_registered_once_with_documented_metrics(self):
        sys.path.insert(0,str(DATABASE))
        from register_models import load_entries, register
        entries = load_entries()
        detector,gate = entries
        record = dict(diagnosis_status='healthy',rice_probability=0.99,gatekeeper_method='yolo_cls',
                      gatekeeper_version='best.pt',gatekeeper_sha256=gate['sha256'],uncertain_regions=[])
        with patch('app.routes.predict_image',side_effect=lambda payload,config,request_id:
                   dict(self.result(),request_id=request_id,model_sha256=detector['sha256'],
                        diagnosis_record=dict(record))):
            for key in ('registry-1','registry-2'):
                self.assertEqual(self.detect(key=key).status_code,200)
        # Inference alone records both artifacts, once each.
        for entry in entries:
            self.assertEqual(len(self.model_rows(entry['model_type'],entry['sha256'])),1,entry['model_type'])
        self.assertEqual([r['action'] for r in register(self.mysql,entries,activate=True)],['updated','updated'])
        self.assertEqual([r['action'] for r in register(self.mysql,entries,activate=True)],['updated','updated'])
        for entry in entries:
            rows = self.model_rows(entry['model_type'],entry['sha256'])
            self.assertEqual((len(rows),rows[0]['version_name'],bool(rows[0]['is_active'])),
                             (1,entry['version_name'],True))
            self.assertEqual(json.loads(rows[0]['metrics_json']),entry['metrics'])
        admin = self.admin_session()
        response = self.client.get('/api/admin/models?type=rice_gatekeeper',headers=admin)
        self.assertEqual(response.status_code,200,response.json)
        self.assertIn('gate_v4s',[item['version_name'] for item in response.json['items']])

    def test_retention_removes_only_old_delivered_outbox_events(self):
        sys.path.insert(0,str(DATABASE))
        from retention import purge_outbox
        marker = 'retention-'+uuid.uuid4().hex
        with repository(self.config) as repo:
            repo.execute('DELETE FROM mongo_outbox')
            for name,status,age in (('old','delivered',31),('fresh','delivered',29),
                                    ('pending','pending',90),('failed','failed',90)):
                repo.execute('''INSERT INTO mongo_outbox(event_key,collection_name,document_json,document_sha256,
                    status,delivered_at,created_at) VALUES (%s,'ai_inference_logs','{}',%s,%s,
                    IF(%s='delivered',UTC_TIMESTAMP(6)-INTERVAL %s DAY,NULL),UTC_TIMESTAMP(6)-INTERVAL %s DAY)''',
                    (marker+name,'a'*64,status,status,age,age))
        self.assertEqual(purge_outbox(self.config)['matched'],1)
        self.assertEqual(purge_outbox(self.config)['deleted'],0)  # counting never deletes
        self.assertEqual(purge_outbox(self.config,apply=True,batch=1)['deleted'],1)
        with repository(self.config) as repo:
            left = {row['event_key'][len(marker):] for row in repo.all('SELECT event_key FROM mongo_outbox')}
            repo.execute('DELETE FROM mongo_outbox')
        self.assertEqual(left,{'fresh','pending','failed'})
        with self.assertRaises(ValueError):
            purge_outbox(self.config,0)

    def test_image_reconciliation_reports_missing_and_orphan_files(self):
        sys.path.insert(0,str(DATABASE))
        from reconcile_images import reconcile
        with patch('app.routes.predict_image',side_effect=lambda payload,config,request_id:
                   dict(self.result(),request_id=request_id)):
            response = self.detect(key='reconcile')
        self.assertEqual(response.status_code,200,response.json)
        uploads = Path(self.config['UPLOAD_DIR'])
        kept = response.json['image_path']
        (uploads/'orphan.bin').write_bytes(b'12345')
        os.utime(uploads/'orphan.bin',(time.time()-7200,)*2)
        (uploads/'uploading.bin').write_bytes(b'1')
        result = reconcile(self.mysql,uploads)
        self.assertEqual((result['orphans'],result['orphan_bytes'],result['skipped_recent']),(['orphan.bin'],5,1))
        self.assertNotIn(kept,result['missing'])
        (uploads/kept).unlink()
        self.assertIn(kept,reconcile(self.mysql,uploads)['missing'])
        self.assertTrue((uploads/'orphan.bin').is_file())  # read-only

    def test_every_admin_read_route_works_on_a_fresh_database(self):
        plot,season,device = self.chain()
        response = self.post('/farms',dict(name='Trại thử',address='Cần Thơ'))
        self.assertEqual(response.status_code,201,response.json)
        response = self.client.put('/api/auth/image-consent',headers=self.headers[0],json={'consented':True})
        self.assertEqual(response.status_code,200,response.json)
        picture = io.BytesIO()
        Image.new('RGB',(32,32)).save(picture,'PNG')
        with patch('app.routes.predict_image',side_effect=lambda payload,config,request_id:
                   dict(self.result(),request_id=request_id)):
            response = self.detect(key='admin-smoke',payload=picture.getvalue())
        self.assertEqual(response.status_code,200,response.json)
        analysis = response.json
        result = self.app.test_cli_runner().invoke(args=[
            'bootstrap-admin',self.identifiers[0],'--reason','Fresh database admin smoke'])
        self.assertEqual(result.exit_code,0,result.output)
        try:
            response = self.client.post('/api/admin/auth/login',
                json=dict(email=self.emails[0],password='test-password-123'))
            self.assertEqual(response.status_code,200,response.json)
            headers = {'Authorization':'Bearer '+response.json['access_token']}
            farm = self.client.get('/api/admin/farms',headers=headers).json
            self.assertTrue(farm and farm.get('items'),farm)
            identifiers = {
                '/api/admin/detections/':analysis['detections'][0]['detection_id'],
                '/api/admin/devices/':device['id'],'/api/admin/farms/':farm['items'][0]['id'],
                '/api/admin/plots/':plot['id'],'/api/admin/seasons/':season['id'],
                '/api/admin/users/':self.identifiers[1],
                '/api/admin/training-images/':analysis['analysis_id']}
            with repository(self.config) as repo:
                repo.execute("""INSERT INTO notifications(user_id,channel,title,message)
                    SELECT user_id,'in_app','Smoke','Smoke' FROM users WHERE external_id=%s""",(self.identifiers[0],))
                notification = repo.one('SELECT MAX(notification_id) id FROM notifications')['id']
            failures = []
            for rule in sorted(self.app.url_map.iter_rules(),key=str):
                path = str(rule)
                # RBAC routes use the mobile JWT and are covered by their own test.
                if not path.startswith('/api/admin') or path.startswith('/api/admin/rbac') or 'GET' not in rule.methods:
                    continue
                for prefix,value in identifiers.items():
                    if path.startswith(prefix+'<identifier>'):
                        path = path.replace('<identifier>',str(value))
                path = path.replace('<int:notification_id>',str(notification))
                self.assertNotIn('<',path,'Add a fixture identifier for this route')
                if path == '/api/admin/iot/hourly':
                    path += '?plot_id='+plot['id']
                if path == '/api/admin/models/compare':
                    continue
                response = self.client.get(path,headers=headers)
                if response.status_code != 200:
                    failures.append((path,response.status_code,(response.get_json(silent=True) or {}).get('error')))
            self.assertEqual(failures,[],' | '.join(path+' '+str(status) for path,status,_ in failures))
            names = {item['disease_name'] for item in
                     self.client.get('/api/admin/diseases',headers=headers).json['items']}
            self.assertLessEqual({'rice_blast','brown_spot','sheath_blight'},names)
        finally:
            with repository(self.config) as repo:
                repo.execute("""UPDATE users SET role_id=(SELECT role_id FROM roles WHERE role_name='farmer')
                    WHERE external_id=%s""",(self.identifiers[0],))

    def test_cultivation_revision_replay_and_conflict(self):
        _,season,_=self.chain()
        url='/api/farm/seasons/'+season['id']+'/cultivation-profile'
        profile=dict(region='central',province_or_city='Demo',locality=None,rice_variety='Rice',
                     planting_method='direct_seeded',sown_on='2026-10-01',transplanted_on=None,season_status='active')
        body=dict(base_revision=0,profile=profile,change_reason='Test declaration')
        first=self.client.put(url,headers=self.headers[0],json=body)
        self.assertEqual(first.status_code,201,first.json)
        replay=self.client.put(url,headers=self.headers[0],json=body)
        self.assertEqual(replay.json,first.json)
        self.assertEqual(replay.headers['Idempotency-Replayed'],'true')
        self.assertEqual(self.client.get(url+'/revisions',headers=self.headers[0]).json['pagination']['total'],1)
        profile['rice_variety']='Changed'
        self.assertEqual(self.client.put(url,headers=self.headers[0],json=body).status_code,409)
        self.assertEqual(self.client.get(url,headers=self.headers[1]).status_code,404)

    def test_telemetry_snapshot_and_analysis_link(self):
        _,_,device=self.chain()
        url='/devices/'+device['id']
        readings=[dict(start_at=(self.end-timedelta(hours=i)).isoformat(),air_temperature_c=25,
                       relative_humidity_pct=95,leaf_wet=True) for i in range(24,0,-1)]
        payload=dict(source='mock',records=readings)
        self.assertEqual(self.post(url+'/telemetry',payload).json['inserted'],24)
        self.assertEqual(self.post(url+'/telemetry',payload).json['replayed'],24)
        read=self.client.get('/api/farm'+url+'/telemetry',headers=self.headers[0])
        self.assertEqual(read.json['pagination']['total'],24,read.json)
        first=self.post(url+'/assessments',{})
        self.assertEqual(first.status_code,201,first.json)
        self.assertEqual(self.post(url+'/assessments',{}).json,first.json)
        assessment=first.json['item']
        with patch('app.routes.predict_image',side_effect=self.result):
            detection=self.detect()
            self.assertEqual(detection.status_code,200,detection.json)
        link='/assessments/'+assessment['id']+'/analyses'
        self.assertEqual(self.post(link,dict(analysis_id=detection.json['analysis_id'])).status_code,201)
        self.assertEqual(self.post(link,dict(analysis_id=detection.json['analysis_id'])).status_code,200)
        self.assertEqual(self.client.get('/api/farm'+link,headers=self.headers[0]).json['pagination']['total'],1)
        conflict=copy.deepcopy(payload); conflict['records'][0]['relative_humidity_pct']=90
        self.assertEqual(self.post(url+'/telemetry',conflict).status_code,409)
        self.assertEqual(self.client.get('/api/farm/assessments/'+assessment['id'],headers=self.headers[0]).json['item'],assessment)

    def test_detection_history_image_precision_and_idempotency(self):
        with patch('app.routes.predict_image',side_effect=self.result) as infer:
            first=self.detect(); self.assertEqual(first.status_code,200,first.json)
            replay=self.detect(client=create_app(self.config).test_client())
            self.assertEqual(replay.json,first.json)
            self.assertEqual(infer.call_count,1)
            self.assertEqual(self.detect(payload=b'changed').status_code,409)
        path='/api/disease/analyses/'+first.json['analysis_id']
        detail=self.client.get(path,headers=self.headers[0])
        self.assertEqual(detail.json,first.json)
        history=self.client.get('/api/disease/analyses',headers=self.headers[0])
        self.assertEqual(history.json['items'][0]['detection_count'],1,history.json)
        self.assertEqual(self.client.get(path,headers=self.headers[1]).status_code,404)
        self.assertEqual(self.client.get(path+'/image',headers=self.headers[1]).status_code,404)
        response=self.client.get(path+'/image',headers=self.headers[0])
        self.assertEqual(response.status_code,200)
        self.assertEqual(response.data,b'\x89PNG\r\n\x1a\ntest'); response.close()

    def test_saved_diagnosis_is_returned_by_replay_detail_and_history(self):
        message = 'Có dấu hiệu bất thường nhưng độ tin cậy chưa đạt ngưỡng kết luận bệnh. Cần kiểm tra thực địa hoặc chụp lại cận cảnh. Hệ thống chỉ nhận diện 3 bệnh: đạo ôn, đốm nâu, khô vằn; các bệnh khác có thể bị nhận nhầm.'
        def uncertain(*args):
            return dict(self.result(), status='no_detection', detections=[], ai_status='uncertain_lesion',
                        is_rice=True, ai_message=message, diagnosis_record=dict(
                            diagnosis_status='uncertain_lesion', rice_probability=0.97, gatekeeper_method='yolo_cls',
                            gatekeeper_version='gate', gatekeeper_sha256='b'*64, uncertain_regions=[]))
        with patch('app.routes.predict_image',side_effect=uncertain):
            first=self.detect(key='diagnosis-history'); self.assertEqual(first.status_code,200,first.json)
            replay=self.detect(key='diagnosis-history')
        expected=dict(status='uncertain_lesion',is_rice=True,message=message)
        self.assertEqual(first.json['diagnosis'],expected)
        self.assertEqual(replay.json.get('diagnosis'),expected,replay.json)
        detail=self.client.get('/api/disease/analyses/'+first.json['analysis_id'],headers=self.headers[0])
        self.assertEqual(detail.json.get('diagnosis'),expected,detail.json)
        history=self.client.get('/api/disease/analyses',headers=self.headers[0])
        self.assertEqual(history.json['items'][0].get('diagnosis'),expected,history.json)

    def test_failed_completion_rolls_back_all_rows_and_image(self):
        result=self.result(); result['request_id']=str(uuid.uuid4())
        with self.assertRaises(sqlite3.IntegrityError):
            save_analysis(b'image',result,self.config,self.identifiers[0],key_hash='f'*64)
        with repository(self.config) as repo:
            self.assertEqual(repo.analysis_page(self.identifiers[0],20,0)[0],0)
            self.assertEqual(repo.one('SELECT COUNT(*) total FROM crop_images WHERE uploaded_by=%s',(repo.uid(self.identifiers[0]),))['total'],0)
        self.assertEqual(list(self.config['UPLOAD_DIR'].iterdir()),[])

    def test_concurrent_reservation_and_rate_limit(self):
        barrier=threading.Barrier(4)
        def claim(_):
            barrier.wait()
            return reserve(self.config,self.identifiers[0],'same-key',b'payload')[1]
        with ThreadPoolExecutor(max_workers=4) as pool:
            states=list(pool.map(claim,range(4)))
        self.assertEqual(states.count('new'),1)
        self.assertEqual(states.count('running'),3)
        identity=uuid.uuid4().hex
        def limited(_):
            return consume(dict(self.config,RATE_WINDOW_SECONDS=60,RATE_MAX_BUCKETS=10000),'test',identity,2,now=1000)[0]
        with ThreadPoolExecutor(max_workers=4) as pool:
            results=list(pool.map(limited,range(4)))
        self.assertEqual(results.count(True),2)

    def test_cross_owner_foreign_keys(self):
        _,season,device=self.chain()
        with self.assertRaises(sqlite3.IntegrityError),repository(self.config) as repo:
            repo.execute('''INSERT INTO cultivation_revisions VALUES (%s,%s,%s,1,'{}',%s,'spoof',%s,'request')''',
                         (str(uuid.uuid4()),repo.pk('farm_seasons',season['id']),repo.uid(self.identifiers[1]),'a'*64,self.end.isoformat()))
        with self.assertRaises(sqlite3.IntegrityError),repository(self.config) as repo:
            repo.execute('INSERT INTO mock_hourly_readings VALUES (%s,%s,%s,25,90,1,%s)',
                         (repo.pk('farm_devices',device['id']),repo.uid(self.identifiers[1]),self.end.isoformat(),self.end.isoformat()))

    def test_concurrent_http_duplicate_calls_ai_once(self):
        import requests
        from werkzeug.serving import make_server
        entered,release=threading.Event(),threading.Event()
        def predict(*args):
            entered.set()
            if not release.wait(10): raise RuntimeError('Inference test timed out')
            return self.result()
        server=make_server('127.0.0.1',0,self.app,threaded=True)
        thread=threading.Thread(target=server.serve_forever)
        thread.start()
        url=f'http://127.0.0.1:{server.server_port}/api/disease/detect'
        def post():
            return requests.post(url,headers=dict(self.headers[0],**{'Idempotency-Key':'http-duplicate'}),
                                 files={'image':('image.png',b'\x89PNG\r\n\x1a\ntest')},timeout=15)
        try:
            with patch('app.routes.predict_image',side_effect=predict) as infer,ThreadPoolExecutor(max_workers=1) as pool:
                original=pool.submit(post)
                try:
                    self.assertTrue(entered.wait(5))
                    duplicate=post()
                    self.assertEqual(duplicate.status_code,409,duplicate.text)
                    self.assertEqual(duplicate.json()['error']['code'],'idempotency_in_progress')
                finally:
                    release.set()
                first=original.result(timeout=15)
                self.assertEqual(first.status_code,200,first.text)
                self.assertEqual(post().json(),first.json())
                self.assertEqual(infer.call_count,1)
        finally:
            release.set(); server.shutdown(); thread.join(5); server.server_close()

    def test_mysql_launcher_http_health(self):
        import socket
        import requests
        root=Path(self.temp.name)
        env_file=root/'.env'
        env_file.write_text('\n'.join([
            'AEGIS_MYSQL_PASSWORD='+self.mysql['password'],
            'AEGIS_MYSQL_PORT='+str(self.mysql['port']),
            'AEGIS_MYSQL_DATABASE='+self.database,
        ]),encoding='utf-8')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
        environment=dict(os.environ)
        environment['AEGIS_MONGO_DELIVERY_ENABLED']='0'
        for key in ('AEGIS_MYSQL_HOST','AEGIS_MYSQL_PORT','AEGIS_MYSQL_USER','AEGIS_MYSQL_PASSWORD','AEGIS_MYSQL_DATABASE'):
            environment.pop(key,None)
        with (root/'launcher.log').open('w',encoding='utf-8') as log:
            process=subprocess.Popen([sys.executable,str(DATABASE.parent/'serve_mysql.py'),
                '--env-file',str(env_file),'--port',str(port),'--uploads',str(root/'launcher-uploads')],
                stdout=log,stderr=subprocess.STDOUT,env=environment,
                creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            try:
                deadline=time.monotonic()+15
                while time.monotonic()<deadline:
                    if process.poll() is not None:
                        self.fail('MySQL launcher exited during startup')
                    try:
                        response=requests.get(f'http://127.0.0.1:{port}/health',timeout=1)
                        break
                    except requests.ConnectionError:
                        time.sleep(0.1)
                else:
                    self.fail('MySQL launcher did not become ready')
                self.assertEqual(response.status_code,200)
                self.assertEqual(response.json()['service'],'aegis-backend')
                self.assertEqual(requests.get(f'http://127.0.0.1:{port}/api/farm/plots',timeout=2).status_code,401)
            finally:
                process.terminate()
                try: process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill(); process.wait(timeout=5)

    def test_missing_farmer_seed_is_storage_failure(self):
        with self.assertRaises(sqlite3.OperationalError),repository(self.config) as repo:
            repo.execute("UPDATE roles SET role_name='temporarily-missing' WHERE role_name='farmer'")
            repo.add_user(str(uuid.uuid4()),'uncreated@example.invalid','hash',int(time.time()))
        with repository(self.config) as repo:
            self.assertIsNotNone(repo.one("SELECT role_id FROM roles WHERE role_name='farmer'"))

    def test_email_accents_preserve_normalized_identity(self):
        prefix=uuid.uuid4().hex
        for suffix in ('tést','test'):
            response=self.client.post('/api/auth/register',json=dict(email=prefix+suffix+'@example.invalid',password='test-password-123'))
            self.assertEqual(response.status_code,201,response.json)

    def test_history_filters_by_disease_result_and_time(self):
        empty = dict(self.result(),status='no_detection',detections=[])
        ids = {}
        for key,answer in (('history-blast',self.result()),('history-empty',empty)):
            with patch('app.routes.predict_image',side_effect=lambda payload,config,request_id,answer=answer:
                       dict(answer,request_id=request_id)):
                response = self.detect(key=key)
            self.assertEqual(response.status_code,200,response.json)
            ids[key] = response.json['analysis_id']
        with repository(self.config) as repo:
            repo.execute("UPDATE analysis_runs SET created_at='2026-12-01T10:00:00+00:00' WHERE external_id=%s",
                         (ids['history-blast'],))
        def listed(query):
            response = self.client.get('/api/disease/analyses'+query,headers=self.headers[0])
            self.assertEqual(response.status_code,200,response.json)
            self.assertEqual(response.json['pagination']['total'],len(response.json['items']))
            return {item['analysis_id'] for item in response.json['items']} & set(ids.values())
        self.assertEqual(listed('?disease=rice_blast'),{ids['history-blast']})
        self.assertEqual(listed('?disease=brown_spot'),set())
        self.assertEqual(listed('?result=none'),{ids['history-empty']})
        self.assertEqual(listed('?result=detected'),{ids['history-blast']})
        self.assertEqual(listed('?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z'),{ids['history-blast']})
        bad = self.client.get('/api/disease/analyses?result=maybe',headers=self.headers[0])
        self.assertEqual((bad.status_code,bad.json['error']['code']),(400,'invalid_filter'))
        self.assertEqual(self.client.get('/api/disease/analyses?disease=rice_blast',headers=self.headers[1])
                         .json['pagination']['total'],0)

    def test_plot_can_be_deactivated_without_losing_history(self):
        plot,season,_ = self.chain()
        path = '/api/farm/plots/'+plot['id']
        def act(action, owner=0):
            return self.client.post(path+'/'+action,headers=self.headers[owner],json={})
        self.assertEqual(act('deactivate').json['error']['code'],'season_still_open')
        self.assertEqual(self.client.post('/api/farm/seasons/'+season['id']+'/end',headers=self.headers[0],
                                          json={}).status_code,200)
        self.assertEqual(act('deactivate',1).status_code,404)
        self.assertEqual(act('deactivate').json['item']['status'],'inactive')
        with repository(self.config) as repo:
            self.assertEqual(repo.one('SELECT status FROM farm_fields WHERE external_id=%s',
                                      (plot['id'],))['status'],'inactive')
        self.assertEqual(self.client.get('/api/farm/plots',headers=self.headers[0]).json['items'][0]['status'],'inactive')
        refused = self.post('/plots/'+plot['id']+'/seasons',dict(name='Vụ mới',start_date='2026-10-01'))
        self.assertEqual(refused.json['error']['code'],'plot_inactive',refused.json)
        self.assertEqual(self.client.get(path+'/seasons',headers=self.headers[0]).json['pagination']['total'],1)
        self.assertEqual(act('activate').json['item']['status'],'active')

    def test_app_sign_ins_are_audited_without_secrets(self):
        def entries():
            with repository(self.config) as repo:
                return repo.all('''SELECT a.action,a.entity_type,a.entity_id,a.ip_address,a.user_agent,a.details_json
                    FROM audit_logs a JOIN users u ON u.user_id=a.user_id
                    WHERE u.external_id=%s ORDER BY a.audit_id''', (self.identifiers[0],))
        before = len(entries())  # setUp signed this farmer in once
        self.assertEqual(before, 1)
        wrong = dict(email=self.emails[0], password='wrong-password-123')
        self.assertEqual(self.client.post('/api/auth/login', json=wrong).status_code, 401)
        self.assertEqual(len(entries()), before)
        credentials = dict(email=self.emails[0], password='test-password-123')
        response = self.client.post('/api/auth/login', json=credentials, headers={'User-Agent': 'A' * 600})
        self.assertEqual(response.status_code, 200, response.json)
        rows = entries()
        self.assertEqual(len(rows), before + 1)
        row = rows[-1]
        self.assertEqual((row['action'], row['entity_type'], row['entity_id'], row['ip_address']),
                         ('auth.login', 'user', self.identifiers[0], '127.0.0.1'))
        self.assertEqual(row['user_agent'], 'A' * 500)
        self.assertEqual(json.loads(row['details_json']), {'role': 'farmer'})
        stored = repr(rows)
        self.assertNotIn('test-password-123', stored)
        self.assertNotIn(response.json['access_token'], stored)
        listed = self.client.get('/api/admin/audit-logs?action=auth.login&user_id=' + self.identifiers[0],
                                 headers=self.admin_session(1))
        self.assertEqual(listed.status_code, 200, listed.json)
        self.assertEqual(listed.json['total'], before + 1)
        self.assertEqual(listed.json['items'][0]['user_email'], self.emails[0])
        self.assertEqual(listed.json['items'][0]['target_email'], self.emails[0])

    def test_jwt_admin_roles_audit_and_last_admin(self):
        import jwt
        token = self.headers[0]['Authorization'].split()[1]
        claims = jwt.decode(token, self.app.config['JWT_SECRET'], algorithms=['HS256'],
                            issuer='aegis-backend', audience='aegis-api')
        self.assertEqual(claims['sub'], self.identifiers[0])
        self.assertEqual(self.client.get('/api/admin/rbac/users',headers=self.headers[0]).status_code,403)
        result = self.app.test_cli_runner().invoke(args=[
            'bootstrap-admin',self.identifiers[0],'--reason','MySQL integration acceptance'])
        self.assertEqual(result.exit_code,0,result.output)
        try:
            response=self.client.get('/api/admin/rbac/users?page_size=1',headers=self.headers[0])
            self.assertEqual(response.status_code,200,response.json)
            self.assertEqual(set(response.json['items'][0]),{'id','email','role','status'})
            def change(owner,target,role):
                return self.client.put('/api/admin/rbac/users/'+self.identifiers[target]+'/role',
                    headers=self.headers[owner],json=dict(role=role,reason='MySQL acceptance'))
            self.assertEqual(change(0,0,'farmer').status_code,409)
            self.assertEqual(change(0,1,'admin').status_code,200)
            def demote(index):
                return self.app.test_client().put('/api/admin/rbac/users/'+self.identifiers[index]+'/role',
                    headers=self.headers[index],json=dict(role='farmer',reason='Concurrent demotion')).status_code
            with ThreadPoolExecutor(max_workers=2) as pool:
                statuses=list(pool.map(demote,[0,1]))
            self.assertEqual(sorted(statuses),[200,409])
            demoted=statuses.index(200)
            survivor=1-demoted
            self.assertEqual(self.client.get('/api/admin/rbac/users',headers=self.headers[demoted]).status_code,403)
            self.assertEqual(change(survivor,survivor,'farmer').status_code,409)
            with repository(self.config) as repo:
                count=repo.one("SELECT COUNT(*) n FROM audit_logs WHERE action='user_role_changed' AND entity_id IN (%s,%s)",tuple(self.identifiers))['n']
                self.assertEqual(count,3)
        finally:
            # This suite shares its disposable schema across tests.
            with repository(self.config) as repo:
                for identifier in self.identifiers:
                    repo.execute("UPDATE users SET role_id=(SELECT role_id FROM roles WHERE role_name='farmer') WHERE external_id=%s",(identifier,))


# Tables as the backend used to create them at runtime, before migration 007.
LEGACY_IOT = (
    '''CREATE TABLE esp32_telemetry_readings (reading_id BIGINT PRIMARY KEY AUTO_INCREMENT,
        device_uid VARCHAR(100) NOT NULL, plot_id CHAR(36) NULL, temperature DOUBLE NOT NULL,
        humidity DOUBLE NOT NULL, alert_level VARCHAR(20) NOT NULL DEFAULT 'safe', alert_disease VARCHAR(50) NULL,
        alert_message TEXT NULL, topic VARCHAR(200) NOT NULL DEFAULT 'old/topic',
        source VARCHAR(30) NOT NULL DEFAULT 'esp32_mqtt', observed_at VARCHAR(40) NOT NULL,
        created_at VARCHAR(40) NOT NULL) ENGINE=InnoDB''',
    '''CREATE TABLE esp32_device_bindings (device_uid VARCHAR(100) PRIMARY KEY, plot_id CHAR(36) NULL,
        device_name VARCHAR(150) NULL, updated_at VARCHAR(40) NOT NULL) ENGINE=InnoDB''',
)


@unittest.skipUnless(os.environ.get('AEGIS_RUN_MYSQL_TESTS') == '1', 'requires explicit MySQL dev integration opt-in')
class MySQLUpgradeTests(unittest.TestCase):
    """A populated version-6 database, hand-patched the old way, upgrades without losing rows."""
    preload_schema = False
    setUpClass = classmethod(MySQLCoreTests.setUpClass.__func__)
    drop_database = classmethod(MySQLCoreTests.drop_database.__func__)

    def connection(self):
        import pymysql
        from pymysql.constants import CLIENT
        return pymysql.connect(**self.mysql,charset='utf8mb4',autocommit=True,client_flag=CLIENT.MULTI_STATEMENTS)

    def test_upgrade_from_version_6_keeps_data(self):
        sys.path.insert(0,str(DATABASE))
        from migrate import apply_schema
        from app.repositories.mysql import check_schema
        from app.iot_mqtt import query_esp32_telemetry
        config = dict(STORAGE_BACKEND='mysql',MYSQL=self.mysql)
        with self.connection() as connection, connection.cursor() as cursor:
            apply_schema(connection,through=6)
            with self.assertRaisesRegex(RuntimeError,r'\[7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29\] are not applied'):
                check_schema(config)
            cursor.execute("ALTER TABLE iot_devices ADD COLUMN sensor_type "
                           "ENUM('temperature','humidity','soil_ph','rainfall') NULL, "
                           "ADD UNIQUE KEY uq_field_sensor (field_id, sensor_type)")
            cursor.execute("INSERT INTO diseases(disease_name,crop_type) VALUES ('rice_blast','rice')")
            for statement in LEGACY_IOT:
                cursor.execute(statement)
            plot = str(uuid.uuid4())
            for _ in range(2):  # duplicates that already exist must survive
                cursor.execute("""INSERT INTO esp32_telemetry_readings(device_uid,plot_id,temperature,humidity,
                    observed_at,created_at) VALUES ('ESP32-LEGACY',%s,25.0,70.0,
                    '2026-11-20T01:02:03+00:00','2026-11-20T01:02:04+00:00')""",(plot,))
            cursor.execute("INSERT INTO esp32_device_bindings VALUES ('ESP32-LEGACY',%s,'Old',"
                           "'2026-11-20T01:00:00+00:00')",(plot,))
            self.assertEqual(apply_schema(connection),list(range(7,30)))
            self.assertEqual(apply_schema(connection),[])
            cursor.execute('SELECT disease_name, COUNT(*) FROM diseases GROUP BY disease_name')
            self.assertEqual(dict(cursor.fetchall()),{'rice_blast':1,'brown_spot':1,'sheath_blight':1})
        check_schema(config)
        items = query_esp32_telemetry(config,plot_ids=[plot])['items']
        self.assertEqual([(i['observed_at'],i['created_at']) for i in items],
                         [('2026-11-20T01:02:03+00:00','2026-11-20T01:02:04+00:00')]*2)
        packet = dict(device_uid='ESP32-LEGACY',temperature=26.0,humidity=71.0,observed_at='2026-11-25T08:00:00+07:00')
        first, again = save_esp32_reading(config,packet), save_esp32_reading(config,packet)
        self.assertEqual((again['id'],again['created_at'],again['plot_id']),(first['id'],first['created_at'],plot))
        self.assertEqual(len(query_esp32_telemetry(config,plot_ids=[plot])['items']),3)
        from purge_iot_telemetry import purge
        later = datetime(2027,6,1,tzinfo=timezone.utc)
        self.assertEqual(purge(config,30,now=later)['matched'],3)
        self.assertEqual(purge(config,30,apply=True,batch=2,now=later)['deleted'],3)


if __name__ == '__main__':
    unittest.main()
