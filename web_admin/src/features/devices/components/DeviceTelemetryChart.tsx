import { useQuery } from '@tanstack/react-query';
import { api } from '../../../core/api/client';
import { formatDateTime } from '../../../core/utils/format';
import { MultiLine } from '../../../shared/charts/Charts';
import { ErrorState, LoadingState } from '../../../shared/feedback/Feedback';
import type { TelemetryResponse } from '../types';

const LINES = [{ key: 'temp', name: 'Nhiệt độ (°C)', color: '#d98b1b' }, { key: 'humidity', name: 'Độ ẩm (%)', color: '#1d5fa8' }];

/** Số đo ESP32 thật của một thiết bị; chỉ khi thiết bị chưa có số đo thật mới hiện dữ liệu mẫu và gắn nhãn rõ. */
export function DeviceTelemetryChart({ deviceId }: { deviceId: string }) {
  const q = useQuery({ queryKey: ['devices', 'telemetry', deviceId], queryFn: ({ signal }) => api<TelemetryResponse>(`/devices/${deviceId}/telemetry`, { signal }), refetchInterval: 15_000 });
  if (q.isLoading) return <LoadingState rows={2} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { items, simulated } = q.data!;
  const series = [...items].reverse().map((p) => ({ time: formatDateTime(p.start_at).slice(0, 17), temp: p.air_temperature_c, humidity: p.relative_humidity_pct }));
  return (
    <>
      {simulated
        ? <p className="small"><strong>[Dữ liệu mẫu]</strong> Thiết bị này chưa gửi số đo thật nào; biểu đồ dưới là dữ liệu mô phỏng theo giờ.</p>
        : <p className="small muted">{items.length} số đo gần nhất từ ESP32 (tự làm mới 15 giây).</p>}
      <MultiLine data={series} x="time" label="Nhiệt độ và độ ẩm" lines={LINES} />
    </>
  );
}
