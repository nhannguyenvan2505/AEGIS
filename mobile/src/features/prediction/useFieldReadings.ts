import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../../services/api';
import { useAuth } from '../../state/AuthContext';
import { diseaseName } from '../diagnosis/scanHelpers';
import { fieldStatus, type FieldLevel } from '../farms/fieldStatus';
import {
  fetchEsp32InfectionRisk,
  fetchLatestEsp32,
  type Esp32DiseaseRisk,
  type Esp32InfectionRisk,
  type Esp32Reading,
  type PlotSensorDevice,
} from './iotClient';

export type FieldReading = {
  reading: Esp32Reading | null;
  infectionRisk?: Esp32InfectionRisk | null;
  sensorDevices?: PlotSensorDevice[];
  failed: boolean;
};
type Snapshot = { key: string; fields: Record<string, FieldReading>; loadedAt: number };

const REFRESH_MS = 10_000;
const RISK_RANK: Record<Esp32DiseaseRisk['risk_level'], number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};
const LEVEL_SCORE: Record<FieldLevel, number> = {
  none: 0,
  safe: 1,
  warning: 2,
  danger: 3,
};

export function summarizeField72hStatus(
  data: FieldReading | undefined,
  loadedAt: number,
): { level: FieldLevel; label: string; forecastNote: string | null } {
  const base = fieldStatus(data?.reading ?? null, loadedAt);
  const risk = data?.infectionRisk;
  if (!risk || risk.status !== 'forecast_ready') {
    return {
      level: base.level,
      label: base.label,
      forecastNote: risk?.message ?? null,
    };
  }
  const worst = Object.entries(risk.diseases).sort(
    (a, b) => RISK_RANK[b[1]!.risk_level] - RISK_RANK[a[1]!.risk_level],
  )[0];
  if (!worst || worst[1]!.risk_level === 'low') {
    const forecastLevel: FieldLevel = 'safe';
    const level = LEVEL_SCORE[base.level] > LEVEL_SCORE[forecastLevel] ? base.level : forecastLevel;
    return {
      level,
      label: level === 'safe' ? 'Dự báo 72h: Ổn định' : base.label,
      forecastNote:
        risk.projection_status === 'forecast_ready'
          ? 'Đã dự phóng 72h tới · 3 bệnh mức thấp'
          : 'Đánh giá theo số đo đã có (chưa đủ 48h dự phóng)',
    };
  }
  const [disease, info] = worst;
  const forecastLevel: FieldLevel = info!.risk_level === 'medium' ? 'warning' : 'danger';
  const level = LEVEL_SCORE[base.level] > LEVEL_SCORE[forecastLevel] ? base.level : forecastLevel;
  const levelWord =
    info!.risk_level === 'critical'
      ? 'rất cao'
      : info!.risk_level === 'high'
        ? 'cao'
        : 'cần chú ý';
  const dayWindow = info!.symptom_window
    ? ` · Triệu chứng ${info!.symptom_window.from.slice(5).split('-').reverse().join('/')}–${info!.symptom_window.to.slice(5).split('-').reverse().join('/')}`
    : '';
  return {
    level,
    label: `72h: ${diseaseName(disease)} (${levelWord})`,
    forecastNote: `Dự báo 72h từ ${risk.observed_hours ?? 0}h đo ESP32${dayWindow}`,
  };
}

/** Latest sensor reading + 72h infection forecast of every listed plot. */
export function useFieldReadings(token: string, plotIds: string[]) {
  const { expireSession } = useAuth();
  const key = plotIds.join('|');
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const load = useCallback(async (): Promise<Snapshot> => {
    const ids = key ? key.split('|') : [];
    const [latestResults, riskResults] = await Promise.all([
      Promise.allSettled(ids.map(id => fetchLatestEsp32(token, id, 1))),
      Promise.allSettled(ids.map(id => fetchEsp32InfectionRisk(token, id))),
    ]);
    const fields: Record<string, FieldReading> = {};
    ids.forEach((id, index) => {
      const latest = latestResults[index];
      const riskRes = riskResults[index];
      const infectionRisk = riskRes.status === 'fulfilled' ? riskRes.value : null;
      if (latest.status === 'rejected') {
        if (latest.reason instanceof ApiError && latest.reason.status === 401)
          void expireSession(token).catch(() => {});
        fields[id] = { reading: null, infectionRisk, sensorDevices: [], failed: true };
        return;
      }
      const { binding_scope, item, sensor_devices } = latest.value;
      fields[id] = {
        reading: binding_scope === 'global' ? null : item,
        infectionRisk,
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
