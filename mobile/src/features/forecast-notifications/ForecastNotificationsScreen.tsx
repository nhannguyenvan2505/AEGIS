import { useCallback, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNavigation } from '../../components/BottomNavigation';
import { AppHeader, HeaderIconButton } from '../../components/AppHeader';
import { PageBackdrop } from '../../components/PageBackdrop';
import { Icon } from '../../components/Design';
import { farmClient } from '../farms/client';
import { useAuth } from '../../state/AuthContext';
import { ApiError } from '../../services/api';
import { s } from '../../styles/generated/styles';
import { AdminNoticeCard } from './AdminNoticeCard';
import { useAdminMessages } from './useAdminMessages';
import type { AdminMessage } from './adminClient';
import { acknowledgeAlert, farmAlerts, type FarmAlert } from './client';
import { NotificationCard } from './NotificationCard';
import { DateFilterSheet } from './DateFilterSheet';
import { dayLabel, dayRange } from './dateFilter';

function ConnectedNotifications({ token }: { token: string }) {
  const { expireSession } = useAuth();
  const [alerts, setAlerts] = useState<FarmAlert[]>();
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busy, setBusy] = useState<number | 'all'>();
  const [day, setDay] = useState<Date | null>(null);
  const [pickingDay, setPickingDay] = useState(false);
  // Only the latest request may update the list, so a slow one cannot undo a new day.
  const latestRequest = useRef(0);
  const admin = useAdminMessages(token);
  const reloadAdmin = admin.reload;
  const [openAdmin, setOpenAdmin] = useState<number>();

  const fail = useCallback(
    (reason: unknown, fallback: string) => {
      if (reason instanceof ApiError && reason.status === 401)
        void expireSession(token).catch(() => {});
      setError(reason instanceof Error ? reason.message : fallback);
    },
    [token, expireSession],
  );

  const reload = useCallback(async () => {
    const requestId = ++latestRequest.current;
    setLoading(true);
    setError('');
    void reloadAdmin();
    try {
      const list = await farmAlerts(token, day ? dayRange(day) : undefined);
      if (requestId !== latestRequest.current) return;
      setAlerts(list.items);
      setUnreadCount(list.open_count);
    } catch (reason) {
      if (requestId === latestRequest.current) fail(reason, 'Chưa tải được thông báo.');
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, [token, day, fail, reloadAdmin]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const items = alerts ?? [];
  const unread = items.filter(alert => alert.status === 'open');
  // Thông báo quản trị dùng chung bộ lọc ngày (theo múi giờ máy) và tab với cảnh báo.
  const range = day ? dayRange(day) : undefined;
  const adminItems = (admin.items ?? []).filter(m => {
    const at = Date.parse(m.created_at);
    return !range || (at >= Date.parse(range.from) && at < Date.parse(range.to));
  });
  const adminUnread = adminItems.filter(m => !m.is_read);
  const feed: ({ kind: 'alert'; at: string; alert: FarmAlert } | { kind: 'admin'; at: string; msg: AdminMessage })[] = [
    ...(filter === 'unread' ? unread : items).map(alert => ({ kind: 'alert' as const, at: alert.generated_at, alert })),
    ...(filter === 'unread' ? adminUnread : adminItems).map(msg => ({ kind: 'admin' as const, at: msg.created_at, msg })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const totalUnread = (day ? unread.length : unreadCount) + adminUnread.length;
  const anyUnread = unread.length > 0 || adminUnread.length > 0;

  function showDay(next: Date | null) {
    setPickingDay(false);
    if (next?.getTime() === day?.getTime()) return;
    // The old list belongs to another day; the focus effect reloads for the new one.
    setAlerts(undefined);
    setDay(next);
  }

  function applySaved(saved: FarmAlert[]) {
    setAlerts(current => current?.map(item => saved.find(next => next.id === item.id) ?? item));
    setUnreadCount(count => Math.max(0, count - saved.length));
  }

  // Alerts carry the plot only; the forecast page also needs the farm that holds it.
  async function openPlotForecast(plotId: string) {
    for (const farm of await farmClient.farms(token)) {
      const plots = await farmClient.plots(token, farm.id);
      if (plots.some(plot => plot.id === plotId)) {
        router.push({ pathname: '/analysis/[plotId]', params: { plotId, farmId: farm.id } });
        return;
      }
    }
    setError('Không tìm thấy ruộng của thông báo này.');
  }

  async function openAlert(alert: FarmAlert) {
    if (busy !== undefined) return;
    setBusy(alert.id);
    setError('');
    try {
      if (alert.status === 'open') {
        // A failed receipt must not stop the farmer from seeing the forecast.
        try {
          applySaved([await acknowledgeAlert(alert.id, token)]);
        } catch (reason) {
          fail(reason, 'Chưa đánh dấu đã đọc được.');
        }
      }
      // Thông báo IoT (mất/khôi phục kết nối) chỉ đánh dấu đã đọc, không chuyển sang trang chi tiết dự báo.
      if (alert.alert_type === 'device_online' || alert.alert_type === 'device_offline') return;
      await openPlotForecast(alert.plot_id);
    } catch (reason) {
      fail(reason, 'Chưa mở được dự báo của ruộng.');
    } finally {
      setBusy(undefined);
    }
  }

  async function markAllRead() {
    if (!anyUnread || busy !== undefined) return;
    setBusy('all');
    setError('');
    if (adminUnread.length) await admin.markAllRead();
    const results = await Promise.allSettled(
      unread.map(alert => acknowledgeAlert(alert.id, token)),
    );
    applySaved(results.flatMap(result => (result.status === 'fulfilled' ? [result.value] : [])));
    if (results.some(result => result.status === 'rejected'))
      setError('Một số thông báo chưa được đánh dấu đã đọc. Hãy tải lại để đồng bộ.');
    setBusy(undefined);
  }

  return (
    <SafeAreaView style={s.noticePage}>
      <PageBackdrop />
      <AppHeader
        title="Thông báo"
        onBack={() => router.back()}
        avatar
        right={
          <HeaderIconButton
            icon="calendar"
            label="Lọc thông báo theo ngày"
            badge={!!day}
            onPress={() => setPickingDay(true)}
          />
        }
      />
      {/* Hai tab cố định phía trên, ngoài ScrollView; nền mờ nhẹ để thấy ảnh nền phía sau. */}
      <View style={[s.noticeColumn, { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 6 }]}>
        <View style={[s.noticeTabs, { marginTop: 0 }]}>
          {(['all', 'unread'] as const).map(tab => {
            const selected = filter === tab;
            return (
              <Pressable
                key={tab}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setFilter(tab)}
                style={[
                  s.noticeTab,
                  { backgroundColor: 'rgba(255,255,255,0.7)' },
                  selected && { backgroundColor: 'rgba(18,51,43,0.9)' },
                ]}
              >
                <Text style={[s.noticeTabText, selected && s.noticeTabTextSelected]}>
                  {tab === 'all'
                    ? `Tất cả (${items.length + adminItems.length})`
                    : `Chưa đọc (${totalUnread})`}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <ScrollView
        contentContainerStyle={s.noticeScroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={loading && !!alerts}
            onRefresh={() => void reload()}
            tintColor="#0b7a54"
          />
        }
      >
        <View style={s.noticeColumn}>
          {!!day && (
            <View style={s.noticeFilterRow}>
              <Icon name="calendar" color="#0b7a54" size={16} />
              <Text style={s.noticeFilterText}>Ngày {dayLabel(day)}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => showDay(null)}
                style={s.noticeFilterClear}
              >
                <Text style={s.noticeMarkAll}>✕ Bỏ lọc</Text>
              </Pressable>
            </View>
          )}
          <View style={s.noticeSubheader}>
            <Text style={s.noticeNewest}>Mới nhất</Text>
            <Pressable
              accessibilityRole="button"
              disabled={!anyUnread || busy !== undefined}
              onPress={() => void markAllRead()}
            >
              <Text
                style={[
                  s.noticeMarkAll,
                  (!anyUnread || busy !== undefined) && s.noticeMarkAllDisabled,
                ]}
              >
                Đọc tất cả
              </Text>
            </Pressable>
          </View>
          {!!(error || admin.error) && (
            <View accessibilityRole="alert" style={s.noticeError}>
              <Text style={s.noticeErrorText}>{error || admin.error}</Text>
              <Pressable accessibilityRole="button" onPress={() => void reload()}>
                <Text style={s.noticeMarkAll}>Thử lại</Text>
              </Pressable>
            </View>
          )}
          {loading && !alerts && (
            <View style={s.noticeLoading}>
              <ActivityIndicator color="#0b7a54" />
              <Text style={s.noticeEmptyText}>Đang tải thông báo…</Text>
            </View>
          )}
          {feed.map(entry =>
            entry.kind === 'admin' ? (
              <AdminNoticeCard
                key={`admin-${entry.msg.id}`}
                item={entry.msg}
                expanded={openAdmin === entry.msg.id}
                onPress={() => {
                  setOpenAdmin(current => (current === entry.msg.id ? undefined : entry.msg.id));
                  void admin.markRead(entry.msg);
                }}
              />
            ) : (
              <NotificationCard
                key={entry.alert.id}
                alert={entry.alert}
                busy={busy === entry.alert.id}
                onOpen={() => void openAlert(entry.alert)}
              />
            ),
          )}
          {alerts && !feed.length && (
            <View style={s.noticeEmpty}>
              <Icon name="bell" color="#0b7a54" size={23} />
              <Text style={s.noticeEmptyTitle}>
                {day ? 'Không có thông báo trong ngày này' : 'Chưa có thông báo'}
              </Text>
            </View>
          )}
          {!!feed.length && (
            <Text style={s.noticeFootnote}>
              Cảnh báo giúp ưu tiên kiểm tra, không khẳng định ruộng đã nhiễm bệnh.
            </Text>
          )}
        </View>
      </ScrollView>
      <BottomNavigation />
      {pickingDay && (
        <DateFilterSheet
          value={day}
          onApply={showDay}
          onClear={() => showDay(null)}
          onClose={() => setPickingDay(false)}
        />
      )}
    </SafeAreaView>
  );
}

export function ForecastNotificationsScreen() {
  const { session, ready, error } = useAuth();
  if (session)
    return <ConnectedNotifications key={session.access_token} token={session.access_token} />;
  return (
    <SafeAreaView style={s.noticePage}>
      <PageBackdrop />
      <AppHeader title="Thông báo" onBack={() => router.back()} avatar />
      <View style={s.noticeColumn}>
        <View style={s.noticeEmpty}>
          <Icon name="bell" color="#0b7a54" size={23} />
          <Text style={s.noticeEmptyTitle}>Thông báo</Text>
          <Text style={s.noticeEmptyText}>
            {ready
              ? error || 'Đăng nhập để xem thông báo của các ruộng bạn đang theo dõi.'
              : 'Đang khôi phục phiên…'}
          </Text>
          {ready && (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/login')}
              style={s.noticeForecastAction}
            >
              <Text style={s.noticeForecastActionText}>Đăng nhập</Text>
            </Pressable>
          )}
        </View>
      </View>
      <BottomNavigation />
    </SafeAreaView>
  );
}
