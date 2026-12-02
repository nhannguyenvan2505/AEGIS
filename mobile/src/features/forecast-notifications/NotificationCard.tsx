import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import type { FarmAlert } from './client';

function timeLabel(value: string) {
  const date = new Date(value);
  return `${date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`;
}

export function NotificationCard({
  alert,
  busy,
  onOpen,
}: {
  alert: FarmAlert;
  busy: boolean;
  onOpen: () => void;
}) {
  const online = alert.alert_type === 'device_online';
  const connection = online || alert.alert_type === 'device_offline';
  const unread = alert.status === 'open';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      disabled={busy}
      style={({ pressed }) => [s.noticeCard, pressed && s.noticePressed]}
    >
      <View style={[s.noticeIcon, connection ? s.noticeIconData : s.noticeIconHigh]}>
        <Icon
          name={online ? 'wifi' : connection ? 'wifi-off' : 'alert-triangle'}
          size={18}
          color={connection ? '#0b7a54' : '#92400e'}
        />
      </View>
      <View style={s.noticeContent}>
        <View style={s.noticeTitleRow}>
          <Text style={s.noticeTitle}>{alert.title}</Text>
          {unread && <View style={s.noticeDot} />}
        </View>
        <Text style={s.noticeSource}>
          {[alert.farm_name, alert.plot_name].filter(Boolean).join(' · ')}
        </Text>
        <Text style={s.noticeMessage}>{alert.message}</Text>
        <Text style={s.noticeMeta}>
          {timeLabel(alert.generated_at)} · {unread ? 'Chưa đọc' : 'Đã đọc'}
        </Text>
      </View>
    </Pressable>
  );
}
