import { useQuery } from '@tanstack/react-query';
import { api } from '../../../core/api/client';
import { formatDateTime } from '../../../core/utils/format';
import { MultiLine } from '../../../shared/charts/Charts';
import { ErrorState, LoadingState } from '../../../shared/feedback/Feedback';
import { Icon } from '../../../shared/ui/Icon';
import { hasHardwareUid } from '../hardware';
import { sensorType } from '../sensorMeta';
import type { Device, TelemetryResponse } from '../types';
import { MeasureChart } from './MeasureChart';

const LINES = [{ key: 'temp', name: 'Nhiệt độ (°C)', color: '#d98b1b' }, { key: 'humidity', name: 'Độ ẩm (%)', color: '#1d5fa8' }];

/** Số đo theo giờ lấy từ API telemetry cho thiết bị chưa có ID phần cứng. */
function StoredTelemetry({ deviceId }: { deviceId: string }) {
  const q = useQuery({ queryKey: ['devices', 'telemetry', deviceId], queryFn: ({ signal }) => api<TelemetryResponse>(`/devices/${deviceId}/telemetry`, { signal }), refetchInterval: 5_000 });
  if (q.isLoading) return <LoadingState rows={2} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const series = [...q.data!.items].reverse().map((p) => ({ time: formatDateTime(p.start_at).slice(0, 17), temp: p.air_temperature_c, humidity: p.relative_humidity_pct }));
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn secondary small" onClick={() => void q.refetch()} disabled={q.isFetching}>
          <Icon name="refresh" /> {q.isFetching ? 'Đang tải…' : 'Làm mới'}
        </button>
      </div>
      <MultiLine data={series} x="time" label="Nhiệt độ và độ ẩm" lines={LINES} />
    </div>
  );
}

/** Biểu đồ của đúng thiết bị này: mỗi thông số một biểu đồ, theo số đo đã lưu của ID phần cứng. */
export function DeviceTelemetryChart({ device }: { device: Pick<Device, 'id' | 'device_uid' | 'sensor_type' | 'source'> }) {
  const type = sensorType(device.sensor_type);
  // Thiết bị chưa phân loại: có mạch thì coi như đo nhiệt độ và độ ẩm, chưa có mạch thì dùng bảng số đo đã lưu.
  const measures = type?.measures ?? (device.source !== 'mock' && hasHardwareUid(device) ? (['temperature', 'humidity'] as const) : []);
  if (measures.length === 0) return <StoredTelemetry deviceId={device.id} />;
  return (
    <div className="stack" style={{ gap: 28 }}>
      {measures.map((m) => <MeasureChart key={m} kind={m} deviceUid={device.device_uid} />)}
    </div>
  );
}
