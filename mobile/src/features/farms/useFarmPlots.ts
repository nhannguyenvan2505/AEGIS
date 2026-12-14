import { useCallback, useState } from 'react';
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

type CachedFarmPlots = {
  farmId: string;
  items: FieldItem[];
  loadedAt: number;
};

type LoadFarmPlotsParams = {
  farmId: string;
  token?: string;
  loadPlots: (farmId: string) => Promise<FarmPlot[]>;
  loadSeasons: (plotId: string) => Promise<FarmSeason[]>;
  expireSession: (token: string) => Promise<void>;
};

const plotsCache = new Map<string, CachedFarmPlots>();
const inflightPlots = new Map<string, Promise<CachedFarmPlots>>();

const cacheKey = (token: string | undefined, farmId: string) => `${token ?? 'demo'}:${farmId}`;

export function invalidateFarmPlotsCache(farmId?: string) {
  if (!farmId) {
    plotsCache.clear();
    inflightPlots.clear();
    return;
  }
  for (const key of [...plotsCache.keys()]) {
    if (key.endsWith(`:${farmId}`)) plotsCache.delete(key);
  }
  for (const key of [...inflightPlots.keys()]) {
    if (key.endsWith(`:${farmId}`)) inflightPlots.delete(key);
  }
}

export function prefetchFarmPlots(params: LoadFarmPlotsParams): Promise<CachedFarmPlots> {
  const key = cacheKey(params.token, params.farmId);
  const existing = inflightPlots.get(key);
  if (existing) return existing;

  const task = (async (): Promise<CachedFarmPlots> => {
    const plots = await params.loadPlots(params.farmId);
    // A failed season or sensor read only blanks that detail; the plot stays listed.
    const items = await Promise.all(
      plots.map(async (plot): Promise<FieldItem> => {
        const [seasons, latest] = await Promise.allSettled([
          params.loadSeasons(plot.id),
          params.token ? fetchLatestEsp32(params.token, plot.id, 1) : Promise.resolve(null),
        ]);
        if (
          params.token &&
          latest.status === 'rejected' &&
          latest.reason instanceof ApiError &&
          latest.reason.status === 401
        )
          void params.expireSession(params.token).catch(() => {});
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
    const snapshot: CachedFarmPlots = { farmId: params.farmId, items, loadedAt: Date.now() };
    plotsCache.set(key, snapshot);
    return snapshot;
  })().finally(() => {
    inflightPlots.delete(key);
  });

  inflightPlots.set(key, task);
  return task;
}

/** Plots of one farm together with their current season and latest sensor reading. */
export function useFarmPlots(farmId?: string) {
  const { loadPlots, loadSeasons } = useFarmWorkspace();
  const { session, expireSession } = useAuth();
  const token = session?.access_token;
  const [, bump] = useState(0);

  const loader = useCallback(async () => {
    if (!farmId) return { farmId: undefined, items: [] as FieldItem[], loadedAt: Date.now() };
    const result = await prefetchFarmPlots({
      farmId,
      token,
      loadPlots,
      loadSeasons,
      expireSession,
    });
    bump(v => v + 1);
    return result;
  }, [farmId, loadPlots, loadSeasons, token, expireSession]);

  const { data, error, reload } = useFarmData(loader);
  const cached = farmId ? plotsCache.get(cacheKey(token, farmId)) : undefined;
  // Never show the previous farm's plots while the next ones load; fall back to per-farm cache if ready.
  const current = (data && data.farmId === farmId ? data : undefined) ?? cached;
  return {
    items: current?.items,
    loadedAt: current?.loadedAt ?? 0,
    loading: Boolean(farmId) && !current && !error,
    error,
    reload,
  };
}
