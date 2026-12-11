import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../../core/api/client';
import { EmptyState, ErrorState, LoadingState } from '../../../shared/feedback/Feedback';
import { isSimulatedMeasure, SimulatedTag } from '../../../shared/status/Badges';
import { Icon } from '../../../shared/ui/Icon';
import { RangeSwitch } from '../../iot/RangeSwitch';
import { bucketFor, bucketLabel, type HourlyPoint, type HourlyResponse } from '../../iot/types';
import { formatValue, MEASURE_META, type Measure } from '../sensorMeta';

// Chuỗi giờ đã theo múi giờ VN (+07:00): đọc thẳng các thành phần trong chuỗi.
const clock = (iso: string) => iso.slice(11, 16);
const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Biểu đồ một thông số: đường trên trục cố định; riêng lượng mưa là cột (mm cộng dồn trong mỗi khung). */
export function MeasureChart({ kind, deviceUid }: { kind: Measure; deviceUid: string }) {
  const [hours, setHours] = useState(24);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const bucket = bucketFor(hours);
  const q = useQuery({
    queryKey: ['devices', 'series', deviceUid, kind, hours],
    queryFn: async ({ signal }): Promise<{ points: HourlyPoint[] }> => {
      const res = await api<HourlyResponse>('/iot/hourly', { params: { device_uid: deviceUid, hours, bucket }, signal });
      return { points: res.metrics[kind].points };
    },
    refetchInterval: autoRefresh ? 5_000 : false,
  });
  const { label, color, min, max } = MEASURE_META[kind];
  const rain = kind === 'rainfall';
  const data = (q.data?.points ?? []).map((p) => ({ time: p.hour, value: p.avg }));
  const values = data.map((d) => d.value).filter((v): v is number => v !== null);
  const round = (v: number) => Math.round(v * 100) / 100;
  const stats: [string, string][] = values.length === 0 ? [] : rain
    ? [['Tổng lượng mưa', `${round(values.reduce((a, b) => a + b, 0))} mm`], [`Nhiều nhất trong ${bucketLabel(bucket)}`, `${round(Math.max(...values))} mm`]]
    : [['Mới nhất', formatValue(values[values.length - 1], kind)], ['Thấp nhất', formatValue(Math.min(...values), kind)], ['Cao nhất', formatValue(Math.max(...values), kind)]];

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <RangeSwitch value={hours} onChange={setHours} />
        <span className="small muted"><strong>{label}</strong> · {rain ? `mỗi cột là lượng mưa trong ${bucketLabel(bucket)}` : `mỗi điểm là trung bình ${bucketLabel(bucket)}`}</span>
        {isSimulatedMeasure(kind) && <SimulatedTag />}
        <div className="row" style={{ marginLeft: 'auto', gap: 8 }}>
          <label className="small muted row" style={{ gap: 5, cursor: 'pointer' }}>
            <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} />
            Tự cập nhật (5s)
          </label>
          <button type="button" className="btn secondary small" onClick={() => void q.refetch()} disabled={q.isFetching}>
            <Icon name="refresh" /> {q.isFetching ? 'Đang tải…' : 'Làm mới'}
          </button>
        </div>
      </div>
      {q.isLoading && <LoadingState rows={3} />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && values.length === 0 && <EmptyState>Chưa có số đo nào trong khoảng này.</EmptyState>}
      {values.length > 0 && (
        <>
          <div className="measure-stats">
            {stats.map(([name, value]) => <div key={name}><span className="small muted">{name}</span><strong>{value}</strong></div>)}
          </div>
          <div role="img" aria-label={`Biểu đồ ${label}`} style={{ height: 320 }}>
            <ResponsiveContainer>
              <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="#e8eeea" strokeDasharray="3 4" vertical={false} />
                <XAxis dataKey="time" fontSize={11} tickLine={false} minTickGap={36} tickFormatter={(v: string) => (hours > 24 ? `${day(v)} ${clock(v)}` : clock(v))} />
                <YAxis fontSize={12} tickLine={false} axisLine={false} width={44}
                  domain={rain ? [0, (top: number) => Math.max(1, Math.ceil(top))] : [min, max]} />
                <Tooltip labelFormatter={(v) => `${day(String(v))} · ${clock(String(v))}`} formatter={(v) => [formatValue(Number(v), kind), label]} />
                {rain
                  ? <Bar dataKey="value" fill={color} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  : <Area dataKey="value" type="monotone" stroke={color} strokeWidth={2.5} fill={color} fillOpacity={0.12} dot={{ r: 1 }}isAnimationActive={false} />}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </div>
  );
}
