import { Fragment, useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { ActivityIndicator, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { HeaderIconButton } from '../../components/AppHeader';
import { Icon } from '../../components/Design';
import { useAuth } from '../../state/AuthContext';
import { ApiError, history } from '../../services/api';
import type { HistoryFilters, HistoryPage } from '../../types/domain';
import { DateFilterSheet } from '../forecast-notifications/DateFilterSheet';
import { dayLabel, dayRange, groupLabel } from '../forecast-notifications/dateFilter';
import { useCompactLayout } from '../../components/useCompactLayout';
import { ScanButton, ScanEmpty, ScanNotice, ScanPage } from './components/ScanUI';
import { analysisImageSource, scanColors, scanDate } from './scanHelpers';
import { useAuthenticatedImage } from './useAuthenticatedImage';
import { s } from '../../styles/generated/styles';

export function HistoryScreen() {
  const { session, ready } = useAuth();
  return (
    <HistorySession key={session?.user.id ?? 'guest'} token={session?.access_token} ready={ready} />
  );
}
export function ScanThumbnail({
  id,
  token,
  large = false,
}: {
  id: string;
  token: string;
  large?: boolean;
}) {
  const compact = useCompactLayout();
  const rawSource = analysisImageSource(id, token);
  const { source, loading, failed } = useAuthenticatedImage(rawSource);
  const [failedUri, setFailedUri] = useState<string>();
  const resolvedUri = source?.uri;
  const renderFailed = !!resolvedUri && failedUri === resolvedUri;
  return (
    <View
      style={
        large ? s.scanStoredImageBox : [s.scanThumbnail, compact && s.scanThumbnailCompact]
      }
    >
      {!rawSource || failed || renderFailed ? (
        <View style={s.scanImageFallback}>
          <Icon name="image" size={large ? 32 : 23} color={scanColors.muted} />
          {large && <Text style={s.scanSmall}>Chưa tải được ảnh gốc</Text>}
        </View>
      ) : loading || !source ? (
        <View style={s.scanImageFallback}>
          <ActivityIndicator size="small" color={scanColors.green} />
        </View>
      ) : (
        <Image
          source={source}
          style={large ? s.scanStoredImage : s.scanThumbnailImage}
          accessibilityLabel={large ? 'Ảnh gốc của lần quét đã lưu' : 'Ảnh của lần quét'}
          resizeMode={large ? 'contain' : 'cover'}
          onError={() => setFailedUri(resolvedUri)}
        />
      )}
    </View>
  );
}
type Kind = 'all' | NonNullable<HistoryFilters['disease']> | 'none';
const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'all', label: 'Tất cả' },
  { kind: 'rice_blast', label: 'Đạo ôn lá' },
  { kind: 'brown_spot', label: 'Đốm nâu' },
  { kind: 'sheath_blight', label: 'Khô vằn' },
  { kind: 'none', label: 'Chưa có kết luận' },
];
/** What the server is asked for; the day covers 00:00 to 24:00 in the phone's time zone. */
export function historyFilters(kind: Kind, day: Date | null): HistoryFilters {
  return {
    ...(kind === 'none' ? { result: 'none' } : kind === 'all' ? {} : { disease: kind }),
    ...(day ? dayRange(day) : {}),
  };
}
function HistorySession({ token, ready }: { token?: string; ready: boolean }) {
  const { expireSession } = useAuth();
  const compact = useCompactLayout();
  const [data, setData] = useState<HistoryPage>();
  const [query, setQuery] = useState({ page: 1, revision: 0 });
  const [kind, setKind] = useState<Kind>('all');
  const [day, setDay] = useState<Date | null>(null);
  const [pickingDay, setPickingDay] = useState(false);
  const filtered = kind !== 'all' || !!day;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      let active = true;
      void history(token, query.page, historyFilters(kind, day))
        .then(value => {
          if (active) {
            setData(value);
            setError('');
          }
        })
        .catch(err => {
          if (!active) return;
          if (err instanceof ApiError && err.status === 401) {
            void expireSession(token).catch(() => {});
            return;
          }
          setError(err instanceof Error ? err.message : 'Chưa tải được lịch sử. Hãy thử lại.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, [token, query, kind, day, expireSession]),
  );
  function load(page: number) {
    setLoading(true);
    setError('');
    setQuery(current => ({ page, revision: current.revision + 1 }));
  }
  function filter(nextKind: Kind, nextDay: Date | null) {
    setPickingDay(false);
    if (nextKind === kind && nextDay?.getTime() === day?.getTime()) return;
    setKind(nextKind);
    setDay(nextDay);
    load(1);
  }
  return (
    <ScanPage
      title="Lịch sử quét"
      eyebrow="ẢNH VÀ GỢI Ý AI"
      dim
      action={
        token ? (
          <>
            <HeaderIconButton
              icon="refresh-cw"
              label="Tải lại lịch sử"
              onPress={() => {
                if (!loading) load(1);
              }}
            />
            <HeaderIconButton
              icon="calendar"
              label="Lọc lịch sử theo ngày"
              badge={!!day}
              onPress={() => setPickingDay(true)}
            />
          </>
        ) : undefined
      }
    >
      {!ready ? (
        <ActivityIndicator color={scanColors.green} />
      ) : !token ? (
        <View style={s.scanResult}>
          <ScanEmpty
            title="Lịch sử của riêng bạn"
            description="Đăng nhập để xem lại các ảnh và kết quả quét đã lưu."
            icon="clock"
          />
          <ScanButton title="Đăng nhập" icon="log-in" onPress={() => router.push('/login')} />
        </View>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.historyFilterChips}
          >
            {KINDS.map(option => (
              <Pressable
                key={option.kind}
                accessibilityRole="button"
                accessibilityState={{ selected: kind === option.kind }}
                onPress={() => filter(option.kind, day)}
                style={[s.historyFilterChip, kind === option.kind && s.noticeTabSelected]}
              >
                <Text style={[s.noticeTabText, kind === option.kind && s.noticeTabTextSelected]}>
                  {option.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          {!!day && (
            <View style={s.noticeFilterRow}>
              <Icon name="calendar" color={scanColors.green} size={16} />
              <Text style={s.noticeFilterText}>Ngày {dayLabel(day)}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => filter(kind, null)}
                style={s.noticeFilterClear}
              >
                <Text style={s.noticeMarkAll}>✕ Bỏ lọc ngày</Text>
              </Pressable>
            </View>
          )}
          {!!error && <ScanNotice message={error} />}
          {loading ? (
            <View style={s.scanLoading}>
              <ActivityIndicator color={scanColors.green} />
              <Text style={s.scanSmall}>Đang lấy các lần quét đã lưu…</Text>
            </View>
          ) : (
            !error &&
            data &&
            (data.items.length === 0 && filtered ? (
              <View style={s.scanResult}>
                <ScanEmpty
                  title="Không có lần quét phù hợp"
                  description="Thử chọn loại khác hoặc bỏ lọc ngày."
                  icon="search"
                />
                <ScanButton
                  title="Bỏ tất cả bộ lọc"
                  secondary
                  icon="x"
                  onPress={() => filter('all', null)}
                />
              </View>
            ) : data.items.length === 0 ? (
              <View style={s.scanResult}>
                <ScanEmpty
                  title="Chưa có lần quét nào"
                  description="Chụp hoặc tải ảnh lá lúa. Các kết quả quét thành công sẽ được lưu tại đây."
                  icon="clock"
                />
                <ScanButton
                  title="Khám lúa ngay"
                  icon="camera"
                  onPress={() => router.navigate('/diagnosis')}
                />
              </View>
            ) : (
              <>
                {data.items.map((item, index) => {
                  const group = groupLabel(item.created_at);
                  const startsGroup =
                    index === 0 || groupLabel(data.items[index - 1].created_at) !== group;
                  const found = item.detection_count > 0;
                  return (
                    <Fragment key={item.analysis_id}>
                      {startsGroup && (
                        <Text accessibilityRole="header" style={s.noticeNewest}>
                          {group}
                        </Text>
                      )}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Xem lần quét ${scanDate(item.created_at)}`}
                        onPress={() => router.push(`/history/${item.analysis_id}`)}
                        style={({ pressed }) => [
                          s.scanHistoryCard,
                          compact && s.scanHistoryCardCompact,
                          found && s.scanHistoryCardFound,
                          pressed && s.scanPressed,
                        ]}
                      >
                        <ScanThumbnail id={item.analysis_id} token={token} />
                        <View style={s.scanHistoryCardBody}>
                          <Text style={s.scanHistoryCardTitle}>
                            {found
                              ? `Có ${item.detection_count} vùng dấu hiệu`
                              : 'Chưa có kết luận bệnh'}
                          </Text>
                          <View
                            style={[s.scanHistoryBadge, found && s.scanHistoryBadgeFound]}
                          >
                            <Text
                              style={[
                                s.scanHistoryBadgeText,
                                found && s.scanHistoryBadgeTextFound,
                              ]}
                            >
                              {found ? 'Cần kiểm tra' : 'Không rõ dấu hiệu'}
                            </Text>
                          </View>
                          <Text style={s.scanSmall}>
                            {new Date(item.created_at).toLocaleTimeString('vi-VN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </Text>
                        </View>
                        <Icon name="chevron-right" size={18} color={scanColors.muted} />
                      </Pressable>
                    </Fragment>
                  );
                })}
                <View style={s.scanPagination}>
                  <View style={s.scanActionItem}>
                    <ScanButton
                      title="Trước"
                      secondary
                      icon="chevron-left"
                      disabled={data.pagination.page <= 1}
                      onPress={() => load(data.pagination.page - 1)}
                    />
                  </View>
                  <Text style={s.scanSmall}>Trang {data.pagination.page}</Text>
                  <View style={s.scanActionItem}>
                    <ScanButton
                      title="Sau"
                      secondary
                      icon="chevron-right"
                      disabled={!data.pagination.has_next}
                      onPress={() => load(data.pagination.page + 1)}
                    />
                  </View>
                </View>
              </>
            ))
          )}
        </>
      )}
      {pickingDay && (
        <DateFilterSheet
          title="Lọc lịch sử theo ngày"
          value={day}
          onApply={next => filter(kind, next)}
          onClear={() => filter(kind, null)}
          onClose={() => setPickingDay(false)}
        />
      )}
    </ScanPage>
  );
}
