import { useCallback } from 'react';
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
import { fetchEsp32InfectionRisk } from './iotClient';
import { ForecastDetailPage } from './components/ForecastDetailUI';
import { ForecastAdvice } from './components/ForecastAdvice';
import { ForecastPlotCard } from './components/ForecastPlotCard';

// Looks forward only; today's readings live on the home screen.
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
  const infection = useFarmData(
    useCallback(() => guard(fetchEsp32InfectionRisk(token, plot.id)), [guard, token, plot.id]),
  );
  const refreshAll = () => {
    refresh();
    infection.reload();
  };

  return (
    <ForecastDetailPage
      title="Dự báo ruộng"
      refreshing={infection.loading && !!infection.data}
      onRefresh={refreshAll}
    >
      <ForecastPlotCard
        farm={farm}
        plot={plot}
        season={currentSeason(seasons)}
        risk={infection.data}
        failed={!!infection.error}
        level={status.level}
        label={status.label}
        reading={reading}
        simulated={simulated}
        online={online}
        measuredAt={measuredAt}
      />

      <ForecastAdvice risk={infection.data} />
      <Text style={s.forecastDetailFootnote}>
        Ước lượng từ nhiệt độ và độ ẩm không khí, chưa kiểm chứng ngoài đồng.
      </Text>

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
