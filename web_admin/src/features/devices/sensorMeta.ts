import type { IconName } from '../../shared/ui/Icon';
import type { Device } from './types';

export type Measure = 'temperature' | 'humidity' | 'soil_ph' | 'rainfall';

/** Đơn vị và thang hiển thị cố định của từng thông số. pH là chỉ số không có đơn vị, thang 0–14. */
export const MEASURE_META: Record<Measure, { label: string; unit: string; min: number; max: number; color: string }> = {
  temperature: { label: 'Nhiệt độ', unit: '°C', min: 0, max: 50, color: '#d98b1b' },
  humidity: { label: 'Độ ẩm không khí', unit: '% RH', min: 0, max: 100, color: '#1d5fa8' },
  soil_ph: { label: 'pH đất', unit: 'pH', min: 0, max: 14, color: '#6b4fc9' },
  rainfall: { label: 'Lượng mưa', unit: 'mm', min: 0, max: 100, color: '#0e8a5f' },
};

export const SENSOR_TYPES: { value: string; label: string; icon: IconName; measures: Measure[] }[] = [
  { value: 'air_climate', label: 'Nhiệt độ & độ ẩm', icon: 'cpu', measures: ['temperature', 'humidity'] },
  { value: 'temperature', label: 'Nhiệt độ', icon: 'thermometer', measures: ['temperature'] },
  { value: 'humidity', label: 'Độ ẩm không khí', icon: 'droplet', measures: ['humidity'] },
  { value: 'soil_ph', label: 'pH đất', icon: 'flask', measures: ['soil_ph'] },
  { value: 'rainfall', label: 'Lượng mưa', icon: 'rain', measures: ['rainfall'] },
];

export const sensorType = (value: string | null) => SENSOR_TYPES.find((t) => t.value === value);

/** Số đo mới nhất của một thông số; null khi thiết bị chưa gửi. */
export function latestValue(d: Device, measure: Measure): number | null {
  if (!d.last_reading_at) return null;
  if (measure === 'temperature') return d.last_temperature;
  if (measure === 'humidity') return d.last_humidity;
  return d.sensor_type === measure ? d.last_value ?? null : null;
}

export const formatValue = (value: number, measure: Measure) =>
  measure === 'soil_ph' ? `pH ${value}` : `${value} ${MEASURE_META[measure].unit}`;
