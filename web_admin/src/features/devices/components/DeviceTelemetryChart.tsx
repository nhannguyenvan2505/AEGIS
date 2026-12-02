import { useQuery } from '@tanstack/react-query';
import { api } from '../../../core/api/client';
import { formatDateTime } from '../../../core/utils/format';
import { MultiLine } from '../../../shared/charts/Charts';
import { ErrorState, LoadingState } from '../../../shared/feedback/Feedback';
import { HourlyCharts } from '../../iot/HourlyCharts';
import { hasHardwareUid } from '../hardware';
import type { Device, TelemetryResponse } from '../types';

const LINES = [{ key: 'temp', name: 'Nhiệt độ (°C)', color: '#d98b1b' }, { key: 'humidity', name: 'Độ ẩm (%)', color: '#1d5fa8' }];

/** Dữ liệu mẫu theo giờ của thiết bị mô phỏng (chưa có mạch thật): luôn gắn nhãn [Dữ liệu mẫu]. */
function SampleTelemetry({ deviceId }: { deviceId: string }) {
  const q = useQuery({ queryKey: ['devices', 'telemetry', deviceId], queryFn: ({ signal }) => api<TelemetryResponse>(`/devices/${deviceId}/telemetry`, { signal }) });
  if (q.isLoading) return <LoadingState rows={2} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const series = [...q.data!.items].reverse().map((p) => ({ time: formatDateTime(p.start_at).slice(0, 17), temp: p.air_temperature_c, humidity: p.relative_humidity_pct }));
  return (
    <>
      <p className="small"><strong>[Dữ liệu mẫu]</strong> Thiết bị này chưa gắn với mạch ESP32 thật; biểu đồ dưới là dữ liệu mô phỏng theo giờ.</p>
      <MultiLine data={series} x="time" label="Nhiệt độ và độ ẩm (dữ liệu mẫu)" lines={LINES} />
    </>
  );
}

/** Biểu đồ của đúng thiết bị này: mạch ESP32 thật thì theo giờ (có chọn khoảng), thiết bị mô phỏng thì dữ liệu mẫu có nhãn. */
export function DeviceTelemetryChart({ device }: { device: Pick<Device, 'id' | 'device_uid'> }) {
  return hasHardwareUid(device)
    ? <HourlyCharts deviceUid={device.device_uid} metrics={['temperature', 'humidity']} />
    : <SampleTelemetry deviceId={device.id} />;
}
