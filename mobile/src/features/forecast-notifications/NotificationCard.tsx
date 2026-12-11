import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import type { FarmAlert } from './client';
import { useCompactLayout } from '../../components/useCompactLayout';

function timeLabel(value: string) {
  const date = new Date(value);
  // The list is grouped by day, so a card only needs the time.
  return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

/** Colours, icon and badge for one alert: connection state first, otherwise its risk level. */
function appearance({ alert_type, severity }: FarmAlert) {
  if (alert_type === 'device_online')
    return {
      label: 'Đã kết nối',
      icon: 'wifi' as const,
      color: '#15803d',
      card: s.noticeToneOnline,
      tile: s.noticeIconOnline,
      badge: s.noticeBadgeOnline,
    };
  if (alert_type === 'device_offline')
    return {
      label: 'Mất kết nối',
      icon: 'wifi-off' as const,
      color: '#ffffff',
      card: s.noticeToneOffline,
      tile: s.noticeIconOffline,
      badge: s.noticeBadgeOffline,
    };
  const risk = { icon: 'alert-triangle' as const };
  if (severity === 'high' || severity === 'critical')
    return {
      ...risk,
      label: severity === 'critical' ? 'Nguy cơ rất cao' : 'Nguy cơ cao',
      color: '#ffffff',
      card: s.noticeToneHigh,
      tile: s.noticeIconHigh,
      badge: s.noticeBadgeHigh,
    };
  if (severity === 'warning')
    return {
      ...risk,
      label: 'Nguy cơ trung bình',
      color: '#9a3412',
      card: s.noticeToneMedium,
      tile: s.noticeIconMedium,
      badge: s.noticeBadgeMedium,
    };
  return {
    ...risk,
    label: 'Nguy cơ thấp',
    color: '#854d0e',
    card: s.noticeToneLow,
    tile: s.noticeIconLow,
    badge: s.noticeBadgeLow,
  };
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
  const look = appearance(alert);
  const unread = alert.status === 'open';
  const compact = useCompactLayout();
  const icon = (
    <View style={[s.noticeIcon, look.tile, compact && s.noticeIconCompact]}>
      <Icon name={look.icon} size={compact ? 18 : 24} color={look.color} />
    </View>
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={unread ? 'Chưa đọc' : 'Đã đọc'}
      onPress={onOpen}
      disabled={busy}
      style={({ pressed }) => [
        s.noticeCard,
        compact && s.noticeCardCompact,
        look.card,
        pressed && s.noticePressed,
      ]}
    >
      {!compact && icon}
      <View style={s.noticeContent}>
        <View style={s.noticeTitleRow}>
          {compact && icon}
          <Text style={s.noticeTitle}>{alert.title}</Text>
          {unread && <View style={s.noticeDot} />}
          <Icon name="chevron-right" size={18} color="#6b7280" />
        </View>
        <Text style={s.noticeSource}>
          {[alert.farm_name, alert.plot_name].filter(Boolean).join(' · ')}
        </Text>
        <Text style={s.noticeMessage} numberOfLines={2}>
          {alert.message}
        </Text>
        <View style={s.noticeBadgeRow}>
          <View style={[s.noticeBadge, look.badge]}>
            <Text
              style={[
                s.noticeBadgeText,
                look.badge === s.noticeBadgeLow && s.noticeBadgeTextDark,
              ]}
            >
              {look.label}
            </Text>
          </View>
          <Text style={s.noticeMeta}>{timeLabel(alert.generated_at)}</Text>
        </View>
      </View>
    </Pressable>
  );
}
