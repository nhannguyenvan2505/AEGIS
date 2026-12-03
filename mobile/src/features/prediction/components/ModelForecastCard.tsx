import { useCallback, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { ApiError } from '../../../services/api';
import { useAuth } from '../../../state/AuthContext';
import { s } from '../../../styles/generated/styles';
import type { FarmPlot, FarmSeason } from '../../farms/client';
import { useFarmActionFocus, useFarmData } from '../../farms/useFarmData';
import { issueForecast } from '../client';
import {
  loadModelForecast,
  modelForecastSummary,
  MODEL_FORECAST_NOTE,
  MODEL_FORECAST_TITLE,
} from '../modelForecast';
import { DetailButton, DetailCard, DetailNotice, detailColors } from './ForecastDetailUI';
import { ForecastHistoryList } from './ForecastHistoryList';

// The model's saved forecast, kept apart from the sensor's microclimate warning.
export function ModelForecastCard({
  token,
  plot,
  season,
}: {
  token: string;
  plot: FarmPlot;
  season: FarmSeason | null;
}) {
  const { expireSession } = useAuth();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const stillHere = useFarmActionFocus();
  const [actionError, setActionError] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const loader = useCallback(async () => {
    try {
      return await loadModelForecast(token, plot, season);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401)
        void expireSession(token).catch(() => {});
      throw error;
    }
  }, [token, plot, season, expireSession]);
  const resource = useFarmData(loader);
  const data = resource.data;

  async function update() {
    if (sending.current || !season) return;
    sending.current = true;
    setBusy(true);
    setActionError('');
    try {
      await issueForecast(season.id, token, 'source');
      if (stillHere()) resource.reload();
    } catch (error) {
      if (!stillHere()) return;
      if (error instanceof ApiError && error.status === 401) {
        void expireSession(token).catch(() => {});
        return;
      }
      if (error instanceof ApiError && error.status === 409) resource.reload();
      setActionError(
        error instanceof Error ? error.message : 'Chưa cập nhật được dự báo. Vui lòng thử lại.',
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  // Nothing while the first answer is pending or when this backend has no forecast service.
  if (!data)
    return resource.error ? (
      <DetailCard title={MODEL_FORECAST_TITLE}>
        <DetailNotice message={resource.error} />
        <DetailButton title="Thử tải lại dự báo" secondary onPress={resource.reload} />
      </DetailCard>
    ) : null;

  const { field } = data;
  const summary = modelForecastSummary(field);
  return (
    <View testID="forecast-model">
      <DetailCard title={MODEL_FORECAST_TITLE}>
        <Text style={[s.forecastDetailHeading, { color: detailColors[summary.tone] }]}>
          {summary.title}
        </Text>
        {summary.lines.map(line => (
          <Text key={line} style={s.forecastDetailBody}>
            {line}
          </Text>
        ))}
        <Text style={s.forecastDetailFootnote}>{MODEL_FORECAST_NOTE}</Text>
        {!!actionError && <DetailNotice message={actionError} />}
        {field.error ? (
          <DetailButton title="Thử tải lại dự báo" secondary onPress={resource.reload} />
        ) : (
          <DetailButton
            title={busy ? 'Đang cập nhật dự báo…' : 'Cập nhật dự báo'}
            icon="activity"
            testID="forecast-update"
            secondary
            disabled={!season || !field.source || resource.loading}
            busy={busy}
            onPress={() => void update()}
          />
        )}
      </DetailCard>
      {season && (
        <View style={s.forecastDetailHistory}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Lịch sử dự báo"
            accessibilityState={{ expanded: historyOpen }}
            onPress={() => setHistoryOpen(value => !value)}
            style={s.forecastDetailHistoryToggle}
          >
            <Icon name="clock" size={18} color={detailColors.muted} />
            <Text style={[s.forecastDetailHeading, s.forecastGrow]}>Lịch sử dự báo</Text>
            <Icon
              name={historyOpen ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={detailColors.muted}
            />
          </Pressable>
          {historyOpen && (
            <ForecastHistoryList
              key={`${token}:${season.id}:${field.forecast?.id ?? 'none'}`}
              token={token}
              seasonId={season.id}
              initial={data.history}
            />
          )}
        </View>
      )}
    </View>
  );
}
