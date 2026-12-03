export interface HourlyPoint { hour: string; avg: number | null; min: number | null; max: number | null; n: number }
/** ok: có số đo; no_data: có thiết bị nhưng chưa có số đo trong khoảng; no_device: ruộng chưa gắn thiết bị đo thông số này. */
export type MetricStatus = 'ok' | 'no_data' | 'no_device';
export interface HourlyMetric { unit: string; status: MetricStatus; points: HourlyPoint[] }
export interface HourlyResponse { hours: number; metrics: Record<'temperature' | 'humidity' | 'soil_ph' | 'rainfall', HourlyMetric> }

export const METRICS = [
  { key: 'temperature', label: 'Nhiệt độ', color: '#d98b1b' },
  { key: 'humidity', label: 'Độ ẩm không khí', color: '#1d5fa8' },
  { key: 'soil_ph', label: 'pH đất', color: '#6b4fc9' },
  { key: 'rainfall', label: 'Lượng mưa', color: '#0e8a5f' },
] as const;
export type MetricKey = typeof METRICS[number]['key'];

export const RANGES = [{ hours: 6, label: '6 giờ' }, { hours: 24, label: '24 giờ' }, { hours: 72, label: '3 ngày' }, { hours: 168, label: '7 ngày' }, { hours: 720, label: '30 ngày' }];

/** Số phút mỗi điểm theo khoảng xem. */
export const bucketFor = (hours: number) => (hours <= 24 ? 5 : hours <= 72 ? 30 : hours <= 168 ? 60 : 180);
export const bucketLabel = (minutes: number) => (minutes < 60 ? `${minutes} phút` : `${minutes / 60} giờ`);
