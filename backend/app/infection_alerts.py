"""List and push the infection-risk warning of each plot (MySQL only, like the other IoT alerts).

A disease is announced when its level is "high" or "critical" and it has a symptom window. The rules
(decided 13/12/2026):
- "high": at most one alert per plot and disease every 48 hours, and none while a "critical" one is that young;
- "critical": always allowed, but at most one per plot and disease per 24 hours.
The window of symptoms lasts days, so repeating the same warning every day adds nothing. The message
says it is an estimate from air temperature and humidity, not a diagnosis.
"""
from datetime import date, datetime, timezone

from .esp32_infection_risk import ALERT_LEVELS, LOCAL_TZ
from .iot_mqtt import query_esp32_infection_risk
from .push import enqueue

HIGH_COOLDOWN_SECONDS = 48 * 3600
CRITICAL_COOLDOWN_SECONDS = 24 * 3600
RECENT_READING_HOURS = 6        # a plot is assessed only if it sent a reading this recently
LEVEL_LABELS = {'high': 'Cao', 'critical': 'Rất cao'}
_RECENT_PLOTS = f'''SELECT DISTINCT f.external_id plot_id, f.field_id, f.field_name, f.user_id owner
    FROM esp32_telemetry_readings r JOIN farm_fields f ON f.external_id=r.plot_id
    WHERE r.created_at>=UTC_TIMESTAMP()-INTERVAL {RECENT_READING_HOURS} HOUR'''
_RECENT_ALERT = '''SELECT alert_id FROM alerts WHERE field_id=%s AND source_key=%s
    AND generated_at > UTC_TIMESTAMP() - INTERVAL %s SECOND LIMIT 1 FOR UPDATE'''


class _Cursor:
    """push.enqueue expects a cursor; the repository closes each statement itself."""
    def __init__(self, repo):
        self.repo = repo

    def execute(self, sql, params=()):
        self.repo.execute(sql, params).close()


def _day(text):
    return f'{date.fromisoformat(text):%d/%m}'


def _message(field_name, label, level, info):
    window = info['symptom_window']
    return (f"Ruộng {field_name}: nguy cơ {label.lower()} mức {LEVEL_LABELS[level].lower()}, "
            f"triệu chứng có thể hiện từ {_day(window['from'])} đến {_day(window['to'])}. {info['reasons'][0]} "
            'Đây là ước lượng từ nhiệt độ và độ ẩm không khí, chưa kiểm chứng ngoài đồng, không phải chẩn đoán; '
            'hãy ra kiểm tra ruộng.')


def raise_infection_alerts(repo, *, field_id, owner, field_name, result):
    """Create the alerts one plot's assessment calls for and queue their push; return the alert ids."""
    if result.get('status') != 'forecast_ready':
        return []
    due = [(name, info) for name, info in result['diseases'].items()
           if info['risk_level'] in ALERT_LEVELS and info['symptom_window']]
    if not due:
        return []
    # The field row lock serializes two sweeps of one plot, as readings do.
    repo.one('SELECT field_id FROM farm_fields WHERE field_id=%s FOR UPDATE', (field_id,))
    created = []
    for name, info in due:
        level = info['risk_level']
        key = f'infection:{name}:{level}'
        if repo.one(_RECENT_ALERT, (field_id, key, CRITICAL_COOLDOWN_SECONDS if level == 'critical'
                                    else HIGH_COOLDOWN_SECONDS)):
            continue
        if level == 'high' and repo.one(_RECENT_ALERT, (field_id, f'infection:{name}:critical', HIGH_COOLDOWN_SECONDS)):
            continue
        window = info['symptom_window']
        title = f"Nguy cơ {info['label'].lower()} · triệu chứng có thể hiện {_day(window['from'])}–{_day(window['to'])}"
        message = _message(field_name, info['label'], level, info)
        cursor = repo.execute('''INSERT INTO alerts(field_id,alert_type,severity,title,message,generated_at,source_key)
                                 VALUES (%s,'high_risk',%s,%s,%s,UTC_TIMESTAMP(),%s)''',
                              (field_id, level, title[:200], message, key))
        created.append(cursor.lastrowid)
        cursor.close()
        enqueue(_Cursor(repo), owner, created[-1], title, message)
    return created


def sweep_infection_alerts(config):
    """Assess every plot that sent a reading recently, keep the assessment, and raise its alerts."""
    from .repositories.mysql import mysql_repository
    with mysql_repository(config) as repo:
        plots = repo.all(_RECENT_PLOTS)
    created = []
    for plot in plots:
        result = query_esp32_infection_risk(config, plot_ids=None, plot_id=str(plot['plot_id']))
        with mysql_repository(config) as repo:
            created += raise_infection_alerts(repo, field_id=plot['field_id'], owner=plot['owner'],
                                              field_name=plot['field_name'], result=result)
    return created
