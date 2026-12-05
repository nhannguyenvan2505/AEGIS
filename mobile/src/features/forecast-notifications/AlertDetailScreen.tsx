import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppHeader } from '../../components/AppHeader';
import { BottomNavigation } from '../../components/BottomNavigation';
import { Icon, type IconName } from '../../components/Design';
import { PageBackdrop } from '../../components/PageBackdrop';
import { ApiError } from '../../services/api';
import { useAuth } from '../../state/AuthContext';
import { s } from '../../styles/generated/styles';
import { acknowledgeAlert, alertDetail, type AlertDetail, type AlertReading } from './client';

const SEVERITY: Record<AlertDetail['severity'], string> = {
  info: 'Thông tin',
  warning: 'Cảnh báo',
  high: 'Nguy cơ cao',
  critical: 'Rất nghiêm trọng',
};

function fullTime(value: string) {
  const date = new Date(value);
  return `${date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${date.toLocaleDateString('vi-VN')}`;
}

function readingValue(reading: AlertReading) {
  const value =
    typeof reading.value === 'number' ? reading.value.toLocaleString('vi-VN') : reading.value;
  return reading.unit ? `${value} ${reading.unit}` : value;
}

function Section({ icon, title, children }: { icon: IconName; title: string; children: React.ReactNode }) {
  return (
    <View style={s.alertDetailCard}>
      <View style={s.alertDetailSectionTitle}>
        <Icon name={icon} size={17} color="#0b7a54" />
        <Text style={s.alertDetailSectionText}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

function SeverityChip({ alert }: { alert: AlertDetail }) {
  const calm = alert.alert_type === 'device_online' || alert.severity === 'info';
  const danger = alert.severity === 'high' || alert.severity === 'critical';
  return (
    <View
      style={[
        s.alertDetailChip,
        calm && s.alertDetailChipCalm,
        danger && s.alertDetailChipDanger,
      ]}
    >
      <Text
        style={[
          s.alertDetailChipText,
          calm && s.alertDetailChipTextCalm,
          danger && s.alertDetailChipTextDanger,
        ]}
      >
        {SEVERITY[alert.severity]}
      </Text>
    </View>
  );
}

function AlertContent({ alert }: { alert: AlertDetail }) {
  const details = alert.details;
  const readings = details?.readings ?? [];
  return (
    <>
      <View style={s.alertDetailCard}>
        <SeverityChip alert={alert} />
        <Text style={s.alertDetailTitle}>{alert.title}</Text>
        <Text style={s.noticeSource}>
          {[alert.farm_name, alert.plot_name].filter(Boolean).join(' · ')}
        </Text>
        <Text style={s.alertDetailMeta}>
          {fullTime(alert.generated_at)}
          {details?.device ? ` · ${details.device}` : ''}
        </Text>
        <Text style={s.alertDetailMessage}>{alert.message}</Text>
      </View>

      <Section icon="bar-chart-2" title="Thông số lúc cảnh báo">
        {readings.length ? (
          readings.map((reading, index) => (
            <View
              key={reading.key}
              style={[s.alertDetailRow, index === readings.length - 1 && s.alertDetailRowLast]}
            >
              <Text style={s.alertDetailRowLabel}>{reading.label}</Text>
              <Text style={s.alertDetailRowValue}>{readingValue(reading)}</Text>
            </View>
          ))
        ) : (
          <Text style={s.alertDetailBody}>Cảnh báo này không kèm số đo.</Text>
        )}
        {!!details?.measured_at && (
          <Text style={s.alertDetailNote}>
            {details.readings_note} Đo lúc {fullTime(details.measured_at)}.
          </Text>
        )}
      </Section>

      <Section icon="help-circle" title="Vì sao có cảnh báo này">
        <Text style={s.alertDetailBody}>{details?.reason || alert.message}</Text>
      </Section>

      {!!details?.advice.length && (
        <Section icon="check-square" title="Nên làm gì">
          {details.advice.map((line, index) => (
            <View key={line} style={s.alertDetailAdvice}>
              <View style={s.alertDetailBullet}>
                <Text style={s.alertDetailBulletText}>{index + 1}</Text>
              </View>
              <Text style={[s.alertDetailBody, s.noticeContent]}>{line}</Text>
            </View>
          ))}
          <Text style={s.alertDetailNote}>{details.advice_note}</Text>
        </Section>
      )}

      {!!details && (
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            router.push({
              pathname: '/analysis/[plotId]',
              params: { plotId: details.plot_id, farmId: details.farm_id },
            })
          }
          style={s.noticeForecastAction}
        >
          <Text style={s.noticeForecastActionText}>Xem dự báo hiện tại của ruộng</Text>
        </Pressable>
      )}
    </>
  );
}

function ConnectedAlertDetail({ token, alertId }: { token: string; alertId: number }) {
  const { expireSession } = useAuth();
  const [alert, setAlert] = useState<AlertDetail>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    setError('');
    try {
      let item = await alertDetail(alertId, token);
      // Opened from a push, the alert may still be unread; a failed receipt must not hide it.
      if (item.status === 'open')
        item = await acknowledgeAlert(alertId, token)
          .then(saved => ({ ...item, status: saved.status }))
          .catch(() => item);
      if (request === latest.current) setAlert(item);
    } catch (reason) {
      if (request !== latest.current) return;
      if (reason instanceof ApiError && reason.status === 401)
        void expireSession(token).catch(() => {});
      setError(reason instanceof Error ? reason.message : 'Chưa tải được chi tiết cảnh báo.');
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [alertId, token, expireSession]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <ScrollView contentContainerStyle={s.noticeScroll}>
      <View style={s.noticeColumn}>
        {loading && !alert ? (
          <View style={s.noticeLoading}>
            <ActivityIndicator color="#0b7a54" />
            <Text style={s.noticeEmptyText}>Đang tải chi tiết cảnh báo…</Text>
          </View>
        ) : error ? (
          <View style={s.noticeEmpty}>
            <Icon name="alert-circle" color="#b42318" size={23} />
            <Text style={s.noticeEmptyTitle}>Chưa mở được cảnh báo</Text>
            <Text style={s.noticeEmptyText}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => void load()} style={s.noticeForecastAction}>
              <Text style={s.noticeForecastActionText}>Thử lại</Text>
            </Pressable>
          </View>
        ) : alert ? (
          <AlertContent alert={alert} />
        ) : null}
      </View>
    </ScrollView>
  );
}

export function AlertDetailScreen() {
  const { alertId } = useLocalSearchParams<{ alertId: string }>();
  const { session, ready } = useAuth();
  const id = Number(alertId);
  const valid = Number.isInteger(id) && id > 0;
  return (
    <SafeAreaView style={s.noticePage}>
      <PageBackdrop />
      <AppHeader title="Chi tiết cảnh báo" onBack={() => router.back()} />
      {session && valid ? (
        <ConnectedAlertDetail key={`${session.access_token}-${id}`} token={session.access_token} alertId={id} />
      ) : (
        <View style={[s.noticeScroll, s.noticeColumn]}>
          <View style={s.noticeEmpty}>
            <Icon name="bell" color="#0b7a54" size={23} />
            <Text style={s.noticeEmptyText}>
              {!valid
                ? 'Không tìm thấy cảnh báo này.'
                : ready
                  ? 'Đăng nhập để xem chi tiết cảnh báo.'
                  : 'Đang khôi phục phiên…'}
            </Text>
          </View>
        </View>
      )}
      <BottomNavigation />
    </SafeAreaView>
  );
}
