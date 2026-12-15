import { request } from '../../services/api';

export type Esp32Alert = {
  level: 'safe' | 'warning' | 'medium' | 'high';
  disease: 'rice_blast' | 'sheath_blight' | 'brown_spot' | null;
  title: string;
  message: string;
};

export type Esp32Reading = {
  id: number;
  device_uid: string;
  plot_id: string | null;
  temperature: number;
  humidity: number;
  alert: Esp32Alert;
  topic: string;
  source: string;
  observed_at: string;
  created_at: string;
};

export type PlotSensorDevice = {
  id: string;
  device_uid: string;
  device_code: string;
  device_name: string | null;
  plot_id: string;
  sensor_type: 'air_climate' | 'temperature' | 'humidity' | 'soil_ph' | 'rainfall';
  status: string;
  source: string;
  is_simulated: boolean;
  online: boolean;
  last_value: number | null;
  observed_at: string | null;
};

export type Esp32TelemetryResponse = {
  success: boolean;
  item: Esp32Reading | null;
  items: Esp32Reading[];
  sensor_devices?: PlotSensorDevice[];
  binding_scope: 'plot' | 'device' | 'global' | null;
  mqtt: {
    enabled: boolean;
    connected: boolean;
    broker: string;
    port: number;
    topic: string;
    received_count: number;
    last_message_at: string | null;
  };
};

export function fetchLatestEsp32(token: string, plotId?: string, limit = 24) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (plotId) params.set('plot_id', plotId);
  return request<Esp32TelemetryResponse>(`/iot/latest?${params.toString()}`, {}, token, 8000);
}

export type Esp32DiseaseKey = 'rice_blast' | 'sheath_blight' | 'brown_spot';

export type Esp32DiseaseRisk = {
  risk_level: 'low' | 'medium' | 'high' | 'critical';
  risk_score?: number;
  reasons: string[];
};

export type Esp32InfectionDisease = {
  label?: string;
  risk_level: Esp32DiseaseRisk['risk_level'];
  score?: number;
  episodes?: number;
  projected_only_episodes?: number;
  /** Local dates (YYYY-MM-DD) when symptoms may show; null without a strong enough episode. */
  symptom_window: { from: string; to: string } | null;
  reasons: string[];
};

export type Esp32InfectionRisk = {
  status: 'forecast_ready' | 'insufficient_data';
  message: string;
  issued_at?: string;
  season?: string;
  season_label?: string;
  horizon_hours?: number;
  forecast_window?: { start: string; end: string; hours: number };
  /** Whether the 72 hours ahead could be estimated and are part of the levels. */
  projection_status?: 'forecast_ready' | 'insufficient_data';
  projection_reason?: string;
  projection_message?: string;
  /** Complete measured hours behind the assessment; absent when there is not enough history. */
  observed_hours?: number;
  /** Exact complete measured hours within the most recent 72-hour window (0..72). */
  observed_hours_72h?: number;
  diseases: Partial<Record<Esp32DiseaseKey, Esp32InfectionDisease>>;
};

export type Esp32ProjectedSlot = {
  start_at: string;
  lead_hours: number;
  temperature_c: number;
  humidity_pct: number;
  profile_temperature_c?: number;
  profile_humidity_pct?: number;
  simulated_rainfall_mm?: number;
  rainfall_simulated?: boolean;
};

export type Esp32HourlyProjection = {
  status: 'forecast_ready' | 'insufficient_data';
  reason?: string;
  message?: string;
  observed_hours_72h?: number;
  forecast_window?: { start: string; end: string; hours: number };
  basis?: {
    history_start: string;
    history_end: string;
    history_hours: number;
    complete_hours: number;
    coverage_ratio: number;
    anomaly_temperature_c?: number;
    anomaly_humidity_pct?: number;
  };
  projected_series: Esp32ProjectedSlot[];
  diseases: Partial<Record<Esp32DiseaseKey, Esp32DiseaseRisk>>;
};

export type Esp32InfectionHistoryItem = {
  issued_at: string;
  season: string;
  diseases: Partial<
    Record<
      Esp32DiseaseKey,
      {
        risk_level: Esp32DiseaseRisk['risk_level'];
        score: number;
        symptom_window: { from: string; to: string } | null;
      }
    >
  >;
};

export type Esp32InfectionHistory = {
  plot_id: string;
  items: Esp32InfectionHistoryItem[];
  observations: {
    disease: Esp32DiseaseKey;
    observed_on: string;
    source: string;
    note: string | null;
  }[];
  field_validated: boolean;
};

export function fetchEsp32InfectionRisk(token: string, plotId: string) {
  const params = new URLSearchParams({ plot_id: plotId });
  return request<Esp32InfectionRisk>(`/iot/infection-risk?${params.toString()}`, {}, token, 8000);
}

export function fetchEsp32HourlyProjection(token: string, plotId: string) {
  const params = new URLSearchParams({ plot_id: plotId });
  return request<Esp32HourlyProjection>(
    `/iot/hourly-projection?${params.toString()}`,
    {},
    token,
    8000,
  );
}

export function fetchEsp32InfectionHistory(token: string, plotId: string, limit = 72) {
  const params = new URLSearchParams({ plot_id: plotId, limit: String(limit) });
  return request<Esp32InfectionHistory>(
    `/iot/infection-history?${params.toString()}`,
    {},
    token,
    8000,
  );
}
