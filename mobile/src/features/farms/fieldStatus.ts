import type { IconName } from '../../components/Design';
import { diseaseName } from '../diagnosis/scanHelpers';
import type { Esp32Reading } from '../prediction/iotClient';

export type FieldLevel = 'safe' | 'warning' | 'danger' | 'none';

// Same rule as the home screen: the API has no presence flag, so only a recent reading is online.
const ONLINE_WINDOW_MS = 30 * 1000;

export const fieldLooks: Record<FieldLevel, { icon: IconName; color: string; background: string }> =
  {
    safe: { icon: 'check-circle', color: '#087a3e', background: '#d6f5df' },
    warning: { icon: 'alert-triangle', color: '#7a4f00', background: '#ffe98a' },
    danger: { icon: 'alert-octagon', color: '#ffffff', background: '#e5352b' },
    none: { icon: 'minus', color: '#52645a', background: '#e9eee9' },
  };

/** Field state from the latest sensor alert of the plot. */
export function fieldStatus(reading: Esp32Reading | null, now: number) {
  if (!reading) return { level: 'none' as const, label: 'Chưa có số đo', stale: false };
  const { level, disease } = reading.alert;
  const suffix = disease ? ` · ${diseaseName(disease)}` : '';
  const stale = now - new Date(reading.observed_at).getTime() > ONLINE_WINDOW_MS;
  if (level === 'safe') return { level: 'safe' as const, label: 'Ruộng ổn định', stale };
  return level === 'high'
    ? { level: 'danger' as const, label: `Nguy cơ cao${suffix}`, stale }
    : { level: 'warning' as const, label: `Cần chú ý${suffix}`, stale };
}
