export type ConnectionStatus = 'online' | 'offline' | 'unassigned';

export interface Device {
  id: string; sensor_type: string | null; device_code: string; device_uid: string; device_name: string | null; protocol: string; firmware_version: string | null;
  status: 'online' | 'offline' | 'maintenance' | 'inactive'; connection_status: ConnectionStatus; source: string;
  last_temperature: number | null; last_humidity: number | null; last_reading_at: string | null; is_simulated: boolean; last_seen_at: string | null;
  installed_at: string | null; created_at: string; plot_id: string | null; plot_name: string | null; farm_id?: string | null; farm_name?: string | null; season_id: string | null;
  /** pH đất hoặc tổng lượng mưa 24 giờ (backend gắn cho cảm biến hai loại này). */
  last_value?: number | null;
  season_name: string | null; owner_id: string; owner_email: string; owner_name?: string | null;
}
export interface TelemetryPoint { start_at: string; air_temperature_c: number; relative_humidity_pct: number; leaf_wet: number | boolean | null }
export interface TelemetryResponse { items: TelemetryPoint[]; simulated: boolean; source: 'esp32' | 'mock' }
export interface DeviceTransfer {
  id: number; transferred_at: string; from_field_name: string | null; to_field_name: string; from_plot_id: string | null; to_plot_id: string | null;
  reason: string | null; by_email: string | null; by_name: string | null;
}

export interface Esp32Alert {
  level: 'safe' | 'warning' | 'medium' | 'high';
  disease: 'rice_blast' | 'sheath_blight' | 'brown_spot' | null;
  title: string;
  message: string;
}

export interface Esp32Reading {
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
}

export interface Esp32DeviceSummary {
  device_uid: string;
  plot_id: string | null;
  device_name: string | null;
  temperature: number;
  humidity: number;
  alert: Esp32Alert;
  observed_at: string;
}

export interface Esp32TelemetryResponse {
  item: Esp32Reading | null;
  items: Esp32Reading[];
  devices: Esp32DeviceSummary[];
  mqtt: {
    enabled: boolean;
    connected: boolean;
    broker: string;
    port: number;
    topic: string;
    received_count: number;
    last_message_at: string | null;
    last_error: string | null;
  };
}
/** Mạch ESP32 đã gắn ruộng (esp32_device_bindings) nhưng chưa có dòng trong iot_devices. */
export interface UnregisteredHardware {
  device_uid: string; device_name: string | null; bound_at: string | null;
  plot_id: string; plot_name: string; farm_id: string; farm_name: string; season_id: string | null;
  owner_id: string; owner_email: string; owner_name: string | null;
  last_temperature: number | null; last_humidity: number | null; last_reading_at: string | null; connection_status: ConnectionStatus;
}
