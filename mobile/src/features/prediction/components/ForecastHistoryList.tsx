import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { ApiError } from '../../../services/api';
import { useAuth } from '../../../state/AuthContext';
import { s } from '../../../styles/generated/styles';
import { useFarmData } from '../../farms/useFarmData';
import type { Page } from '../../followup/client';
import { forecastHistory, type Forecast } from '../client';
import { detailDate, forecastReason } from '../forecastDetail';
import { forecastNumber } from '../forecastFields';
import { DetailButton, DetailNotice, detailColors } from './ForecastDetailUI';

export function ForecastHistoryList({
  token,
  seasonId,
  initial,
}: {
  token: string;
  seasonId: string;
  initial?: Page<Forecast>;
}) {
  const { expireSession } = useAuth();
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string>();
  const loader = useCallback(async () => {
    try {
      return page === 1 && initial ? initial : await forecastHistory(seasonId, token, page);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401)
        void expireSession(token).catch(() => {});
      throw error;
    }
  }, [initial, page, seasonId, token, expireSession]);
  const history = useFarmData(loader);
  const items = history.data?.items.filter(
    item => item.scenario === 'source' || item.scenario === 'hourly',
  );
  return (
    <View style={s.forecastDetailHistoryList}>
      {history.loading && <ActivityIndicator color={detailColors.teal} />}
      {!!history.error && (
        <>
          <DetailNotice message={history.error} />
          <DetailButton title="Thử tải lại lịch sử" secondary onPress={history.reload} />
        </>
      )}
      {!history.loading && items?.length === 0 && (
        <Text style={s.forecastDetailMuted}>
          Chưa có dự báo từ nguồn dữ liệu của mùa vụ trong trang này.
        </Text>
      )}
      {items?.map(item => (
        <View key={item.id} style={s.forecastDetailHistoryItem}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: expanded === item.id }}
            accessibilityLabel={`Dự báo lúc ${detailDate(item.issued_at)}`}
            onPress={() => setExpanded(current => (current === item.id ? undefined : item.id))}
            style={s.forecastDetailHistoryRow}
          >
            <Icon name="clock" size={17} color={detailColors.muted} />
            <View style={s.forecastGrow}>
              <Text style={s.forecastDetailHistoryTitle}>{detailDate(item.issued_at)}</Text>
              <Text style={s.forecastDetailMuted}>
                {item.status === 'insufficient_data'
                  ? 'Chưa đủ dữ liệu'
                  : item.predicted_event === 1
                    ? 'Nguy cơ cao'
                    : 'Nguy cơ thấp'}
              </Text>
            </View>
            <Icon
              name={expanded === item.id ? 'chevron-up' : 'chevron-down'}
              size={17}
              color={detailColors.muted}
            />
          </Pressable>
          {expanded === item.id && (
            <View style={s.forecastDetailHistoryBody}>
              <Text style={s.forecastDetailMuted}>
                Dự báo {item.horizon_hours} giờ · đến {detailDate(item.target_window_end)}
              </Text>
              {item.score !== null && (
                <Text style={s.forecastDetailMuted}>
                  Điểm mô hình {forecastNumber(item.score, 3)} · chưa hiệu chuẩn.
                </Text>
              )}
              {item.reasons.map((reason, index) => (
                <Text key={index} style={s.forecastDetailMuted}>
                  {forecastReason(reason)}
                </Text>
              ))}
              <Text style={s.forecastDetailFootnote}>Lưu lúc {detailDate(item.created_at)}</Text>
            </View>
          )}
        </View>
      ))}
      {(page > 1 || history.data?.pagination.has_next) && (
        <View style={s.forecastDetailPagination}>
          <View style={s.forecastGrow}>
            <DetailButton
              title="Trang trước"
              secondary
              disabled={page <= 1 || history.loading}
              onPress={() => setPage(value => value - 1)}
            />
          </View>
          <View style={s.forecastGrow}>
            <DetailButton
              title="Trang sau"
              secondary
              disabled={!history.data?.pagination.has_next || history.loading}
              onPress={() => setPage(value => value + 1)}
            />
          </View>
        </View>
      )}
    </View>
  );
}
