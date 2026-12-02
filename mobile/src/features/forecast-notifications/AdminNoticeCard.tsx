import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import { CATEGORY_LABEL, type AdminMessage } from './adminClient';

function timeLabel(value: string) {
  const d = new Date(value);
  return `${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`;
}

/** Thẻ thông báo của quản trị viên: cùng khung với thẻ cảnh báo nhưng nổi bật hơn (nền xanh nhạt, viền trái đậm, nhãn). Chạm để mở rộng. */
export function AdminNoticeCard({ item, expanded, onPress }: { item: AdminMessage; expanded: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={({ pressed }) => [s.noticeCard, { backgroundColor: '#eaf6ef', borderLeftWidth: 5, borderLeftColor: '#0b7a54' }, pressed && s.noticePressed]}
    >
      <View style={[s.noticeIcon, { backgroundColor: '#0b7a54' }]}>
        <Icon name="bell" size={18} color="#ffffff" />
      </View>
      <View style={s.noticeContent}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 }}>
          <View style={{ backgroundColor: '#12332b', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
            <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '700', letterSpacing: 0.6 }}>QUẢN TRỊ VIÊN</Text>
          </View>
          <Text style={s.noticeSource}>{CATEGORY_LABEL[item.category] ?? 'Thông báo'}</Text>
        </View>
        <View style={s.noticeTitleRow}>
          <Text style={s.noticeTitle}>{item.title}</Text>
          {!item.is_read && <View style={s.noticeDot} />}
        </View>
        <Text style={s.noticeMessage} numberOfLines={expanded ? undefined : 3}>{item.message}</Text>
        <Text style={s.noticeMeta}>{timeLabel(item.created_at)} · {item.is_read ? 'Đã đọc' : 'Chưa đọc'}</Text>
      </View>
    </Pressable>
  );
}
