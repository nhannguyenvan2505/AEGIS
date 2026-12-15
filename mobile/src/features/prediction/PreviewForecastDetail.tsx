import { useCallback, useMemo } from 'react';
import { router } from 'expo-router';
import { Pressable, Text } from 'react-native';
import { Icon } from '../../components/Design';
import { ApiError } from '../../services/api';
import { useAuth } from '../../state/AuthContext';
import { s } from '../../styles/generated/styles';
import type { Farm, FarmPlot, FarmSeason } from '../farms/client';
import { useFarmData } from '../farms/useFarmData';
import { usePlotLive } from '../farms/usePlotLive';
import { currentSeason } from './forecastFields';
import { buildDemoForecastSnapshot, isDemoForecastPlot } from './demoForecast72h';
import {
  fetchEsp32HourlyProjection,
  fetchEsp32InfectionHistory,
  fetchEsp32InfectionRisk,
} from './iotClient';
import { ForecastDetailPage } from './components/ForecastDetailUI';
import { ForecastAdvice } from './components/ForecastAdvice';
import { ForecastPlotCard } from './components/ForecastPlotCard';
import { Projection72hCard } from './components/Projection72hCard';
import { RealForecastHistoryCard } from './components/RealForecastHistoryCard';

// Real ESP32 72-hour forward projection & infection risk flow.
export function PreviewForecastDetail({
  token,
  farm,
  plot,
  seasons,
}: {
  token: string;
  farm: Farm;
  plot: FarmPlot;
  seasons: FarmSeason[];
}) {
  const { expireSession } = useAuth();
  const { reading, status, online, measuredAt, simulated, refresh } = usePlotLive(plot.id);
  const guard = useCallback(
    async <T,>(request: Promise<T>) => {
      try {
        return await request;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401)
          void expireSession(token).catch(() => {});
        throw error;
      }
    },
    [token, expireSession],
  );
  const season = currentSeason(seasons);
  const isDemo = isDemoForecastPlot(plot.name);
  const demo = useMemo(
    () => (isDemo ? buildDemoForecastSnapshot(plot.id) : null),
    [isDemo, plot.id],
  );
  const infection = useFarmData(
    useCallback(
      async () => (demo ? demo.infectionRisk : guard(fetchEsp32InfectionRisk(token, plot.id))),
      [demo, guard, token, plot.id],
    ),
  );
  const projection = useFarmData(
    useCallback(
      async () => (demo ? demo.projection : guard(fetchEsp32HourlyProjection(token, plot.id))),
      [demo, guard, token, plot.id],
    ),
  );
  const history = useFarmData(
    useCallback(
      async () =>
        demo ? demo.history : guard(fetchEsp32InfectionHistory(token, plot.id, 72)),
      [demo, guard, token, plot.id],
    ),
  );
  const refreshAll = () => {
    refresh();
    infection.reload();
    projection.reload();
    history.reload();
  };

  return (
    <ForecastDetailPage
      title="Dự báo 72h ruộng"
      refreshing={
        (infection.loading && !!infection.data) || (projection.loading && !!projection.data)
      }
      onRefresh={refreshAll}
    >
      <ForecastPlotCard
        farm={farm}
        plot={plot}
        season={season}
        risk={infection.data}
        failed={!!infection.error}
        level={demo ? 'danger' : status.level}
        label={demo ? 'Nguy cơ cao' : status.label}
        reading={demo ? demo.reading : reading}
        simulated={demo ? demo.simulated : simulated}
        online={demo ? true : online}
        measuredAt={demo ? 'Cập nhật gần nhất' : measuredAt}
      />

      <Projection72hCard
        risk={infection.data}
        projection={projection.data}
        loading={projection.loading || infection.loading}
        failed={!!projection.error}
      />

      <ForecastAdvice risk={infection.data} />
      <Text style={s.forecastDetailFootnote}>
        Dự báo 72 giờ tính trực tiếp từ lịch sử nhiệt độ và độ ẩm không khí của ruộng, chưa kiểm
        chứng bằng nhãn bệnh ngoài đồng.
      </Text>

      <RealForecastHistoryCard
        history={history.data}
        loading={history.loading}
        failed={!!history.error}
      />

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push(`/farms/${farm.id}/plots/${plot.id}`)}
        style={({ pressed }) => [s.farmFab, s.pdButton, pressed && s.farmFabPressed]}
      >
        <Text style={s.farmFabText}>Mở ruộng</Text>
        <Icon name="arrow-right" size={19} color="#ffffff" />
      </Pressable>
    </ForecastDetailPage>
  );
}
