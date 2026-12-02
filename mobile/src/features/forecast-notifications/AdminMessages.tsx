import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { useAuth } from '../../state/AuthContext';
import { ApiError } from '../../services/api';
import { s } from '../../styles/generated/styles';
import { adminMessages, CATEGORY_LABEL, markAdminMessageRead, markAllAdminMessagesRead, type AdminMessage } from './adminClient';

function timeLabel(value: string) {
  const d = new Date(value);
  return `${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`;
}

/** Mục "Từ quản trị viên": dữ liệu thật từ GET /api/notifications, có Loading / Empty / Error; chạm để mở rộng và đánh dấu đã đọc. */
export function AdminMessages({ token }: { token: string }) {
  const { expireSession } = useAuth();
  const [items, setItems] = useState<AdminMessage[]>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number>();

  const reload = useCallback(async () => {
    setLoading(true); setError('');
    try { setItems((await adminMessages(token)).items); }
    catch (reason) {
      if (reason instanceof ApiError && reason.status === 401) void expireSession(token).catch(() => {});
      setError(reason instanceof Error ? reason.message : 'Chưa tải được thông báo từ quản trị.');
    } finally { setLoading(false); }
  }, [token, expireSession]);
  useFocusEffect(useCallback(() => { void reload(); }, [reload]));

  async function toggle(item: AdminMessage) {
    setOpen(current => (current === item.id ? undefined : item.id));
    if (item.is_read) return;
    try {
      const saved = await markAdminMessageRead(item.id, token);
      setItems(current => current?.map(i => (i.id === saved.id ? saved : i)));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Chưa đánh dấu đã đọc được.'); }
  }

  async function readAll() {
    try {
      await markAllAdminMessagesRead(token);
      setItems(current => current?.map(i => ({ ...i, is_read: true })));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Chưa đánh dấu đã đọc được.'); }
  }

  const unread = items?.filter(i => !i.is_read).length ?? 0;
  return <View style={{ gap: 10 }}>
    <View style={s.noticeSubheader}><Text style={s.noticeNewest}>Từ quản trị viên{unread ? ` (${unread} chưa đọc)` : ''}</Text>
      <Pressable accessibilityRole="button" disabled={!unread} onPress={() => void readAll()}>
        <Text style={[s.noticeMarkAll, !unread && s.noticeMarkAllDisabled]}>Đọc tất cả</Text></Pressable>
    </View>
    {!!error && <View accessibilityRole="alert" style={s.noticeError}><Text style={s.noticeErrorText}>{error}</Text>
      <Pressable accessibilityRole="button" onPress={() => void reload()}><Text style={s.noticeMarkAll}>Thử lại</Text></Pressable></View>}
    {loading && !items && <View style={s.noticeLoading}><ActivityIndicator color="#0b7a54" /><Text style={s.noticeEmptyText}>Đang tải thông báo từ quản trị…</Text></View>}
    {items && !items.length && !error && <Text style={s.noticeEmptyText}>Chưa có thông báo nào từ quản trị viên.</Text>}
    {items?.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ expanded: open === item.id }}
      onPress={() => void toggle(item)} style={({ pressed }) => [s.noticeCard, pressed && s.noticePressed]}>
      <View style={[s.noticeIcon, s.noticeIconData]}><Icon name="bell" size={18} color="#0b7a54" /></View>
      <View style={s.noticeContent}>
        <View style={s.noticeTitleRow}><Text style={s.noticeTitle}>{item.title}</Text>{!item.is_read && <View style={s.noticeDot} />}</View>
        <Text style={s.noticeMessage} numberOfLines={open === item.id ? undefined : 2}>{item.message}</Text>
        <Text style={s.noticeMeta}>{CATEGORY_LABEL[item.category] ?? 'Thông báo'} · {timeLabel(item.created_at)} · {item.is_read ? 'Đã đọc' : 'Chưa đọc'}</Text>
      </View>
    </Pressable>)}
  </View>;
}
