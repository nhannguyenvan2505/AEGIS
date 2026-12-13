import { Fragment, useCallback, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNavigation } from '../../components/BottomNavigation';
import { AppHeader, HeaderIconButton } from '../../components/AppHeader';
import { PageBackdrop } from '../../components/PageBackdrop';
import { Icon } from '../../components/Design';
import { useAuth } from '../../state/AuthContext';
import { ApiError } from '../../services/api';
import { s } from '../../styles/generated/styles';
import { keepSize } from '../../styles/scale';
import { AdminNoticeCard } from './AdminNoticeCard';
import { useAdminMessages } from './useAdminMessages';
import type { AdminMessage } from './adminClient';
import { acknowledgeAlert, farmAlerts, type FarmAlert } from './client';
import { NotificationCard } from './NotificationCard';
import { DateFilterSheet } from './DateFilterSheet';
import { dayLabel, dayRange, groupLabel } from './dateFilter';
import { useCompactLayout } from '../../components/useCompactLayout';
import { DeleteButton, SelectableNotice } from './SelectionControls';
import { adminKey, alertKey, useHiddenNotices } from './useHiddenNotices';

function ConnectedNotifications({ token, userId }: { token: string; userId: string }) {
  const { expireSession } = useAuth();
  const { hidden, hide } = useHiddenNotices(userId);
  // Keys of the ticked notices; undefined outside delete mode.
  const [selected, setSelected] = useState<Set<string>>();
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
  const compact = useCompactLayout();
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

  // Picks up new alerts while the screen stays open, without the spinner or an error message.
  const refreshQuietly = useCallback(async () => {
    const requestId = latestRequest.current;
    try {
      const list = await farmAlerts(token, day ? dayRange(day) : undefined);
      if (requestId !== latestRequest.current) return;
      setAlerts(list.items);
      setUnreadCount(list.open_count);
    } catch {
      // The list already shown stays; a manual reload reports the problem.
    }
  }, [token, day]);

  useFocusEffect(
    useCallback(() => {
      void reload();
      const timer = setInterval(() => void refreshQuietly(), 20 * 1000);
      return () => clearInterval(timer);
    }, [reload, refreshQuietly]),
  );

  const items = (alerts ?? []).filter(alert => !hidden?.has(alertKey(alert.id)));
  const unread = items.filter(alert => alert.status === 'open');
  // Thông báo quản trị dùng chung bộ lọc ngày (theo múi giờ máy) và tab với cảnh báo.
  const range = day ? dayRange(day) : undefined;
  const adminItems = (admin.items ?? []).filter(m => {
    if (hidden?.has(adminKey(m.id))) return false;
    const at = Date.parse(m.created_at);
    return !range || (at >= Date.parse(range.from) && at < Date.parse(range.to));
  });
  const adminUnread = adminItems.filter(m => !m.is_read);
  const feed: (
    | { kind: 'alert'; at: string; alert: FarmAlert }
    | { kind: 'admin'; at: string; msg: AdminMessage }
  )[] = [
    ...(filter === 'unread' ? unread : items).map(alert => ({
      kind: 'alert' as const,
      at: alert.generated_at,
      alert,
    })),
    ...(filter === 'unread' ? adminUnread : adminItems).map(msg => ({
      kind: 'admin' as const,
      at: msg.created_at,
      msg,
    })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const totalUnread = (day ? unread.length : unreadCount) + adminUnread.length;
  // Admin notices arrive first; hold the whole list until the farm alerts are in too.
  const waiting = (loading && !alerts) || !hidden;
  const shown = waiting ? [] : feed;
  const anyUnread = unread.length > 0 || adminUnread.length > 0;

  function showDay(next: Date | null) {
    setPickingDay(false);
    if (next?.getTime() === day?.getTime()) return;
    // The old list belongs to another day; the focus effect reloads for the new one.
    setSelected(undefined);
    setAlerts(undefined);
    setDay(next);
  }

  function applySaved(saved: FarmAlert[]) {
    setAlerts(current => current?.map(item => saved.find(next => next.id === item.id) ?? item));
    setUnreadCount(count => Math.max(0, count - saved.length));
  }

  // Every alert opens its own page: the readings that raised it, why, and what to do.
  async function openAlert(alert: FarmAlert) {
    if (busy !== undefined) return;
    setBusy(alert.id);
    setError('');
    if (alert.status === 'open') {
      // A failed receipt must not stop the farmer from opening the alert.
      try {
        applySaved([await acknowledgeAlert(alert.id, token)]);
      } catch (reason) {
        fail(reason, 'Chưa đánh dấu đã đọc được.');
      }
    }
    setBusy(undefined);
    router.push({ pathname: '/notifications/[alertId]', params: { alertId: String(alert.id) } });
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

  // Only what the current tab and day show can be ticked, so nothing unseen is deleted.
  const keys = shown.map(entry =>
    entry.kind === 'admin' ? adminKey(entry.msg.id) : alertKey(entry.alert.id),
  );
  const chosen = keys.filter(key => selected?.has(key));

  function toggle(key: string) {
    setSelected(current => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  async function deleteNotices(targets: string[]) {
    setBusy('all');
    setError('');
    // Unread ones are marked read first, or the bell would keep its dot for notices no longer listed.
    const openAlerts = unread.filter(alert => targets.includes(alertKey(alert.id)));
    const results = await Promise.allSettled(
      openAlerts.map(alert => acknowledgeAlert(alert.id, token)),
    );
    applySaved(results.flatMap(result => (result.status === 'fulfilled' ? [result.value] : [])));
    for (const msg of adminUnread)
      if (targets.includes(adminKey(msg.id))) await admin.markRead(msg);
    const kept = new Set(
      openAlerts
        .filter((_, index) => results[index].status === 'rejected')
        .map(alert => alertKey(alert.id)),
    );
    const saved = hide(targets.filter(key => !kept.has(key)));
    if (kept.size) setError('Một số thông báo chưa xoá được. Hãy thử lại.');
    else if (!saved) setError('Chưa lưu được, thông báo có thể hiện lại khi mở app lần sau.');
    setSelected(undefined);
    setBusy(undefined);
  }

  function confirmDelete() {
    if (!chosen.length || busy !== undefined) return;
    Alert.alert(
      'Xoá thông báo',
      `Xoá ${chosen.length} thông báo khỏi điện thoại này?`,
      [
        { text: 'Huỷ', style: 'cancel' },
        { text: 'Xoá', style: 'destructive', onPress: () => void deleteNotices(chosen) },
      ],
    );
  }

  return (
    <SafeAreaView style={[s.noticePage, s.pageDim]}>
      <PageBackdrop dim />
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
      {/* Hai tab cố định phía trên, ngoài ScrollView. */}
      <View
        style={[
          s.noticeColumn,
          { paddingHorizontal: compact ? 10 : 16, paddingTop: 4, paddingBottom: 6 },
        ]}
      >
        <View style={[s.noticeTabs, { marginTop: 0 }]}>
          {(['all', 'unread'] as const).map(tab => {
            const selected = filter === tab;
            return (
              <Pressable
                key={tab}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  setFilter(tab);
                  setSelected(current => current && new Set());
                }}
                style={[s.noticeTab, selected && s.noticeTabSelected]}
              >
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={keepSize(1.2)}
                  style={[s.noticeTabText, selected && s.noticeTabTextSelected]}
                >
                  {tab === 'all'
                    ? `Tất cả${waiting ? '' : ` (${items.length + adminItems.length})`}`
                    : `Chưa đọc${waiting ? '' : ` (${totalUnread})`}`}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <ScrollView
        contentContainerStyle={[s.noticeScroll, compact && s.noticeScrollCompact]}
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
          {!!(error || admin.error) && (
            <View accessibilityRole="alert" style={s.noticeError}>
              <Text style={s.noticeErrorText}>{error || admin.error}</Text>
              <Pressable accessibilityRole="button" onPress={() => void reload()}>
                <Text style={s.noticeMarkAll}>Thử lại</Text>
              </Pressable>
            </View>
          )}
          {waiting && (
            <View style={s.noticeLoading}>
              <ActivityIndicator color="#0b7a54" />
              <Text style={s.noticeEmptyText}>Đang tải thông báo…</Text>
            </View>
          )}
          {shown.map((entry, index) => {
            const label = groupLabel(entry.at);
            const startsGroup = index === 0 || groupLabel(shown[index - 1].at) !== label;
            return (
              <Fragment key={entry.kind === 'admin' ? `admin-${entry.msg.id}` : entry.alert.id}>
                {startsGroup && (
                  <View style={s.noticeSubheader}>
                    <Text accessibilityRole="header" style={s.noticeNewest}>
                      {label}
                    </Text>
                    {/* Delete mode reuses the same two buttons, so nothing moves. */}
                    {index === 0 && (
                      <View style={s.noticeActions}>
                        <Pressable
                          accessibilityRole="button"
                          disabled={busy !== undefined || (!selected && !anyUnread)}
                          onPress={() =>
                            selected
                              ? setSelected(new Set(chosen.length === keys.length ? [] : keys))
                              : void markAllRead()
                          }
                          style={s.noticeReadAll}
                        >
                          <Text
                            style={[
                              s.noticeMarkAll,
                              (busy !== undefined || (!selected && !anyUnread)) &&
                                s.noticeMarkAllDisabled,
                            ]}
                          >
                            {!selected
                              ? 'Đọc tất cả'
                              : chosen.length === keys.length
                                ? 'Bỏ chọn'
                                : 'Chọn tất cả'}
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={selected ? 'Huỷ chọn' : 'Xoá thông báo'}
                          disabled={busy !== undefined}
                          onPress={() => setSelected(selected ? undefined : new Set())}
                          style={s.noticeReadAll}
                        >
                          <Text style={s.noticeMarkAll}>{selected ? 'Huỷ' : 'Xoá'}</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                )}
                <SelectableNotice
                  selecting={!!selected}
                  selected={!!selected?.has(keys[index])}
                  onToggle={() => toggle(keys[index])}
                >
                  {entry.kind === 'admin' ? (
                    <AdminNoticeCard
                      item={entry.msg}
                      expanded={openAdmin === entry.msg.id}
                      onPress={() => {
                        if (selected) return toggle(keys[index]);
                        setOpenAdmin(current =>
                          current === entry.msg.id ? undefined : entry.msg.id,
                        );
                        void admin.markRead(entry.msg);
                      }}
                    />
                  ) : (
                    <NotificationCard
                      alert={entry.alert}
                      busy={busy === entry.alert.id}
                      onOpen={() =>
                        selected ? toggle(keys[index]) : void openAlert(entry.alert)
                      }
                    />
                  )}
                </SelectableNotice>
              </Fragment>
            );
          })}
          {!waiting && alerts && !feed.length && (
            <View style={s.noticeEmpty}>
              <Icon name="bell" color="#0b7a54" size={23} />
              <Text style={s.noticeEmptyTitle}>
                {day ? 'Không có thông báo trong ngày này' : 'Chưa có thông báo'}
              </Text>
            </View>
          )}
          {!!shown.length && (
            <Text style={s.noticeFootnote}>
              Cảnh báo giúp ưu tiên kiểm tra, không khẳng định ruộng đã nhiễm bệnh.
            </Text>
          )}
        </View>
      </ScrollView>
      <DeleteButton count={chosen.length} busy={busy === 'all'} onPress={confirmDelete} />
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
    return (
      <ConnectedNotifications
        key={session.access_token}
        token={session.access_token}
        userId={session.user.id}
      />
    );
  return (
    <SafeAreaView style={[s.noticePage, s.pageDim]}>
      <PageBackdrop dim />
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
