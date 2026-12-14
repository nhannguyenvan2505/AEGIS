import { useEffect, useState } from 'react';
import { usePlotIot } from '../prediction/IotPreviewContext';
import { simulatedSensors } from '../dashboard/simulatedSensors';
import { fieldStatus } from './fieldStatus';

const time = (date: Date) =>
  date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

/** Live sensor state of one plot, refreshed by the same polling as the home screen. */
export function usePlotLive(plotId: string) {
  const { liveIot, refresh, forecast, sensorDevices } = usePlotIot(plotId);
  // A 'global' reading comes from a device that is not attached to this plot.
  const live = liveIot && liveIot.bindingScope !== 'global' ? liveIot : null;
  const reading = live?.history[0] ?? null;
  // The clock ticks so that "Trực tuyến" turns into "Ngoại tuyến" without a new reading.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  const status = fieldStatus(reading, now);
  const measured = reading ? new Date(reading.observed_at) : null;
  const measuredAt = measured
    ? `${time(measured)} ngày ${measured.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`
    : '';
  const online = !!reading && !status.stale;
  const connection = !measured
    ? 'Chưa có số đo'
    : `${online ? 'Trực tuyến' : 'Ngoại tuyến'} · ${time(measured)}`;
  // pH đất và lượng mưa: ưu tiên thiết bị đã đăng ký trên Web Admin, dự phòng số mô phỏng trang chủ.
  const fallback = reading ? simulatedSensors.get(plotId, reading.observed_at) : null;
  const soilPhDev = sensorDevices.find(d => d.sensor_type === 'soil_ph' && d.plot_id === plotId);
  const rainDev = sensorDevices.find(d => d.sensor_type === 'rainfall' && d.plot_id === plotId);
  const simulated =
    fallback || soilPhDev?.last_value != null || rainDev?.last_value != null
      ? {
          soilPh: soilPhDev?.last_value ?? fallback?.soilPh ?? 6.2,
          rainfall: rainDev?.last_value ?? fallback?.rainfall ?? 0,
        }
      : null;
  return {
    live,
    reading,
    status,
    online,
    connection,
    measuredAt,
    simulated,
    sensorDevices: sensorDevices.filter(d => d.plot_id === plotId),
    refresh,
    /** Plain-language explanation of the latest reading. */
    forecast: live ? forecast : undefined,
  };
}

export type PlotLive = ReturnType<typeof usePlotLive>;
