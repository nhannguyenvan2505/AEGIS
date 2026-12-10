import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import { CATEGORY_LABEL, type AdminMessage } from './adminClient';
import { useCompactLayout } from '../../components/useCompactLayout';

function timeLabel(value: string) {
  const d = new Date(value);
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

/** Thẻ thông báo của quản trị viên: cùng khung với thẻ cảnh báo, thêm ô icon đậm và nhãn. Chạm để mở rộng. */
export function AdminNoticeCard({ item, expanded, onPress }: { item: AdminMessage; expanded: boolean; onPress: () => void }) {
  const compact = useCompactLayout();
  const icon = (
    <View style={[s.noticeIcon, s.noticeAdminIcon, compact && s.noticeIconCompact]}>
      <Icon name="bell" size={compact ? 18 : 24} color="#ffffff" />
    </View>
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityHint={item.is_read ? 'Đã đọc' : 'Chưa đọc'}
      onPress={onPress}
      style={({ pressed }) => [
        s.noticeCard,
        compact && s.noticeCardCompact,
        s.noticeAdminTone,
        pressed && s.noticePressed,
      ]}
    >
      {!compact && icon}
      <View style={s.noticeContent}>
        <View style={s.noticeTitleRow}>
          {compact && icon}
          <Text style={s.noticeTitle}>{item.title}</Text>
          {!item.is_read && <View style={s.noticeDot} />}
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color="#9ca3af" />
        </View>
        <View style={s.noticeBadgeRow}>
          <View style={s.noticeBadge}>
            <Text style={s.noticeBadgeText}>QUẢN TRỊ VIÊN</Text>
          </View>
          <Text style={s.noticeSource}>{CATEGORY_LABEL[item.category] ?? 'Thông báo'}</Text>
        </View>
        <Text style={s.noticeMessage} numberOfLines={expanded ? undefined : 2}>
          {item.message}
        </Text>
        <Text style={s.noticeMeta}>{timeLabel(item.created_at)}</Text>
      </View>
    </Pressable>
  );
}
