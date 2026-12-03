import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../core/api/client';
import { HourlyChart, type HourlySeries } from '../../shared/charts/HourlyChart';
import { EmptyState, ErrorState, LoadingState } from '../../shared/feedback/Feedback';
import { RangeSwitch } from './RangeSwitch';
import { METRICS, type HourlyResponse, type MetricKey } from './types';

/**
 * MỘT biểu đồ số đo theo giờ gồm các thông số được chọn. `plotId`: ruộng (nhiệt độ, độ ẩm, pH đất, lượng mưa);
 * `deviceUid`: đúng một mạch (nhiệt độ, độ ẩm). Thông số chưa có thiết bị hay chưa có số đo không vẽ đường, chỉ ghi chú bên dưới.
 */
export function HourlyCharts({ plotId, deviceUid, metrics }: { plotId?: string; deviceUid?: string; metrics: MetricKey[] }) {
  const [hours, setHours] = useState(24);
  const bucket = hours <= 24 ? 5 : hours <= 72 ? 30 : 60; // phút mỗi điểm
  const q = useQuery({
    queryKey: ['iot', 'hourly', plotId ?? '', deviceUid ?? '', hours],
    queryFn: ({ signal }) => api<HourlyResponse>('/iot/hourly', { params: { plot_id: plotId, device_uid: deviceUid, hours, bucket }, signal }),
    refetchInterval: 60_000,
  });
  const wanted = METRICS.filter((m) => metrics.includes(m.key));
  const data = q.data;
  const series: HourlySeries[] = data
    ? wanted.filter((m) => data.metrics[m.key].status === 'ok')
      .map((m) => ({ key: m.key, name: m.label, unit: data.metrics[m.key].unit, color: m.color, axis: m.key === 'humidity' ? 'right' : 'left', points: data.metrics[m.key].points }))
    : [];
  const missing = data ? wanted.filter((m) => data.metrics[m.key].status !== 'ok') : [];
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <RangeSwitch value={hours} onChange={setHours} />
        <span className="small muted">Mỗi điểm là trung bình {bucket} phút (giờ Việt Nam); đường đứt là lúc không có số đo.</span>
      </div>
      {q.isLoading && <LoadingState rows={3} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {data && (series.length > 0 ? <HourlyChart series={series} hours={hours} /> : <EmptyState>Chưa có số đo nào trong khoảng này.</EmptyState>)}
      {missing.length > 0 && (
        <p className="small muted">
          {missing.map((m) => `${m.label}: ${data!.metrics[m.key].status === 'no_device' ? 'ruộng chưa có thiết bị đo' : 'chưa có số đo trong khoảng này'}`).join(' · ')}
        </p>
      )}
    </div>
  );
}
