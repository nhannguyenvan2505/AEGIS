import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../core/api/client';
import { HourlyChart, type HourlySeries } from '../../shared/charts/HourlyChart';
import { EmptyState, ErrorState, LoadingState } from '../../shared/feedback/Feedback';
import { RangeSwitch } from './RangeSwitch';
import { bucketFor, bucketLabel, METRICS, type HourlyResponse, type MetricKey } from './types';

/**
 * Biểu đồ số đo của một ruộng (`plotId`) hoặc một thiết bị (`deviceUid`): nhiệt độ và độ ẩm chung một biểu đồ,
 * pH đất và lượng mưa mỗi thông số một biểu đồ riêng vì khác đơn vị. Thông số không có số đo chỉ ghi chú bên dưới.
 */
export function HourlyCharts({ plotId, deviceUid, metrics }: { plotId?: string; deviceUid?: string; metrics: MetricKey[] }) {
  const [hours, setHours] = useState(24);
  const bucket = bucketFor(hours); // phút mỗi điểm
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
  const groups = [series.filter((s) => s.key === 'temperature' || s.key === 'humidity'),
    series.filter((s) => s.key === 'soil_ph'), series.filter((s) => s.key === 'rainfall')].filter((g) => g.length > 0);
  const missing = data ?wanted.filter((m) => data.metrics[m.key].status !== 'ok') : [];
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <RangeSwitch value={hours} onChange={setHours} />
        <span className="small muted">Mỗi điểm là trung bình {bucketLabel(bucket)}, lượng mưa là tổng (giờ Việt Nam); đường đứt là lúc không có số đo.</span>
      </div>
      {q.isLoading && <LoadingState rows={3} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {data && series.length === 0 && <EmptyState>Chưa có số đo nào trong khoảng này.</EmptyState>}
      {groups.map((g) => <HourlyChart key={g[0].key} series={g} hours={hours} />)}
      {missing.length > 0 && (
        <p className="small muted">
          {missing.map((m) => `${m.label}: ${data!.metrics[m.key].status === 'no_device' ? 'ruộng chưa có thiết bị đo' : 'chưa có số đo trong khoảng này'}`).join(' · ')}
        </p>
      )}
    </div>
  );
}
