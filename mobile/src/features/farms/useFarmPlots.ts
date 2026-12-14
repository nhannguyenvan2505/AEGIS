import { useCallback } from 'react';
import { ApiError } from '../../services/api';
import { useAuth } from '../../state/AuthContext';
import { fetchLatestEsp32, type Esp32Reading, type PlotSensorDevice } from '../prediction/iotClient';
import { isOpenSeason, type FarmPlot, type FarmSeason } from './client';
import { useFarmWorkspace } from './FarmWorkspace';
import { useFarmData } from './useFarmData';

export type FieldItem = {
  plot: FarmPlot;
  /** The season being grown now, if any. */
  season?: FarmSeason;
  seasonsFailed: boolean;
  reading: Esp32Reading | null;
  sensorDevices?: PlotSensorDevice[];
  readingFailed: boolean;
};

/** Plots of one farm together with their current season and latest sensor reading. */
export function useFarmPlots(farmId?: string) {
  const { loadPlots, loadSeasons } = useFarmWorkspace();
  const { session, expireSession } = useAuth();
  const token = session?.access_token;
  const loader = useCallback(async () => {
    const plots = farmId ? await loadPlots(farmId) : [];
    // A failed season or sensor read only blanks that detail; the plot stays listed.
    const items = await Promise.all(
      plots.map(async (plot): Promise<FieldItem> => {
        const [seasons, latest] = await Promise.allSettled([
          loadSeasons(plot.id),
          token ? fetchLatestEsp32(token, plot.id, 1) : Promise.resolve(null),
        ]);
        if (
          token &&
          latest.status === 'rejected' &&
          latest.reason instanceof ApiError &&
          latest.reason.status === 401
        )
          void expireSession(token).catch(() => {});
        const telemetry = latest.status === 'fulfilled' ? latest.value : null;
        return {
          plot,
          season: seasons.status === 'fulfilled' ? seasons.value.find(isOpenSeason) : undefined,
          seasonsFailed: seasons.status === 'rejected',
          // A 'global' reading comes from a device that is not attached to this plot.
          reading: telemetry && telemetry.binding_scope !== 'global' ? telemetry.item : null,
          sensorDevices: telemetry?.sensor_devices ?? [],
          readingFailed: latest.status === 'rejected',
        };
      }),
    );
    return { farmId, items, loadedAt: Date.now() };
  }, [farmId, loadPlots, loadSeasons, token, expireSession]);
  const { data, error, reload } = useFarmData(loader);
  // Never show the previous farm's plots while the next ones load.
  const current = data && data.farmId === farmId ? data : undefined;
  return {
    items: current?.items,
    loadedAt: current?.loadedAt ?? 0,
    loading: !current && !error,
    error,
    reload,
  };
}
