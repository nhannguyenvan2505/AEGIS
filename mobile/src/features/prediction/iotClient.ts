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

export type Esp32TelemetryResponse = {
  success: boolean;
  item: Esp32Reading | null;
  items: Esp32Reading[];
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

export type Esp32DiseaseRisk = {
  risk_level: 'low' | 'medium' | 'high' | 'critical';
  reasons: string[];
};

export type Esp32HourlyRisk = {
  status: 'forecast_ready' | 'insufficient_data';
  message: string;
  coverage: { window_hours: number; complete_hours: number; window_end: string };
  diseases: Partial<Record<'rice_blast' | 'sheath_blight' | 'brown_spot', Esp32DiseaseRisk>>;
};

export type Esp32InfectionDisease = {
  risk_level: Esp32DiseaseRisk['risk_level'];
  /** Local dates (YYYY-MM-DD) when symptoms may show; null without a strong enough episode. */
  symptom_window: { from: string; to: string } | null;
  reasons: string[];
};

export type Esp32InfectionRisk = {
  status: 'forecast_ready' | 'insufficient_data';
  message: string;
  /** Whether the 72 hours ahead could be estimated and are part of the levels. */
  projection_status?: 'forecast_ready' | 'insufficient_data';
  diseases: Partial<Record<'rice_blast' | 'sheath_blight' | 'brown_spot', Esp32InfectionDisease>>;
};

export function fetchEsp32InfectionRisk(token: string, plotId: string) {
  const params = new URLSearchParams({ plot_id: plotId });
  return request<Esp32InfectionRisk>(`/iot/infection-risk?${params.toString()}`, {}, token, 8000);
}

export function fetchEsp32HourlyRisk(token: string, plotId: string) {
  const params = new URLSearchParams({ plot_id: plotId });
  return request<Esp32HourlyRisk>(`/iot/hourly-forecast?${params.toString()}`, {}, token, 8000);
}
