import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../../services/api';
import { useAuth } from '../../state/AuthContext';
import { fetchLatestEsp32, type Esp32Reading, type PlotSensorDevice } from './iotClient';

export type FieldReading = {
  reading: Esp32Reading | null;
  sensorDevices?: PlotSensorDevice[];
  failed: boolean;
};
type Snapshot = { key: string; fields: Record<string, FieldReading>; loadedAt: number };

const REFRESH_MS = 10_000;

/** Latest sensor reading of every listed plot, so the list can count and order them. */
export function useFieldReadings(token: string, plotIds: string[]) {
  const { expireSession } = useAuth();
  const key = plotIds.join('|');
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const load = useCallback(async (): Promise<Snapshot> => {
    const ids = key ? key.split('|') : [];
    const results = await Promise.allSettled(ids.map(id => fetchLatestEsp32(token, id, 1)));
    const fields: Record<string, FieldReading> = {};
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        if (result.reason instanceof ApiError && result.reason.status === 401)
          void expireSession(token).catch(() => {});
        fields[ids[index]] = { reading: null, sensorDevices: [], failed: true };
        return;
      }
      // A 'global' reading comes from a device that is not attached to this plot.
      const { binding_scope, item, sensor_devices } = result.value;
      fields[ids[index]] = {
        reading: binding_scope === 'global' ? null : item,
        sensorDevices: sensor_devices ?? [],
        failed: false,
      };
    });
    return { key, fields, loadedAt: Date.now() };
  }, [token, key, expireSession]);
  useEffect(() => {
    let active = true;
    const run = () =>
      void load().then(next => {
        if (active) setSnapshot(next);
      });
    run();
    const timer = setInterval(run, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [load]);
  const reload = useCallback(() => void load().then(setSnapshot), [load]);
  const current = snapshot?.key === key ? snapshot : undefined;
  return { fields: current?.fields, loadedAt: current?.loadedAt ?? 0, reload };
}
