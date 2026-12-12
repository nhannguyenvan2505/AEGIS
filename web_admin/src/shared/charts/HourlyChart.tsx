import { Area, Bar, CartesianGrid, ComposedChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { isSimulatedMeasure, SimulatedTag } from '../status/Badges';

export interface HourlyPoint{ hour: string; avg: number | null; min: number | null; max: number | null; n: number }
export interface HourlySeries {
  key: string; name: string; unit: string; color: string;
  /** Trục Y: thang nhỏ (°C, pH, mm) ở trái, độ ẩm (%) ở phải để các đường không đè nhau. */
  axis: 'left' | 'right';
  points: HourlyPoint[];
}

const GRID = '#e8eeea';
const AXIS = '#6b7c74';
const TOOLTIP = { borderRadius: 12, border: '1px solid #e0e7e3', boxShadow: '0 10px 28px rgba(16,38,31,0.14)', fontSize: 13 };

// Chuỗi giờ đã theo múi giờ VN (+07:00): đọc thẳng các thành phần trong chuỗi, không đổi múi giờ theo máy người xem.
const hhmm = (iso: string) => iso.slice(11, 16);
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

type Row = Record<string, number | string | null>;

/**
 * Một biểu đồ nhiều thông số: mỗi thông số một đường (trung bình mỗi khung thời gian) trên trục cố định; khung không có
 * số đo thì đường bị đứt. Tooltip ghi trung bình, thấp nhất – cao nhất và số lần đo.
 */
export function HourlyChart({ series, hours }: { series: HourlySeries[]; hours: number }) {
  const hourList = series.find((s) => s.points.length > 0)?.points.map((p) => p.hour) ?? [];
  const data: Row[] = hourList.map((hour, i) => {
    const row: Row = { hour, label: hours > 24 ? `${ddmm(hour)} ${hhmm(hour)}` : hhmm(hour) };
    for (const s of series) {
      const p = s.points[i];
      row[s.key] = p?.avg ?? null;
      row[`${s.key}__min`] = p?.min ?? null; row[`${s.key}__max`] = p?.max ?? null; row[`${s.key}__n`] = p?.n ?? 0;
    }
    return row;
  });
  const hasRight = series.some((s) => s.axis === 'right');
  // Nhiều điểm thì chấm rất nhỏ (để khung đứng một mình vẫn thấy); ít điểm thì chấm rõ.
  const dot = hourList.length <= 30 ? { r: 3, strokeWidth: 2, fill: '#fff' } : { r: 1 };
  // Trục cố định để dao động nhỏ không bị phóng đại: độ ẩm 0–100, nhiệt độ 0–50, pH 0–14.
  const leftMax = series.some((s) => s.key === 'temperature') ? 50 : series.some((s) => s.key === 'soil_ph') ? 14 : 100;
  // Lượng mưa đứng riêng: vẽ cột, trục co theo giá trị lớn nhất.
  const rain = series.every((s) => s.key === 'rainfall');
  const simulated = series.some((s) => isSimulatedMeasure(s.key));
  return (
    <div>
      {simulated && <SimulatedTag />}
      <div role="img" aria-label={`Biểu đồ ${series.map((s) => s.name).join(', ')} theo giờ${simulated ? ' (số mô phỏng)' : ''}`} style={{ height: 340 }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            {series.map((s) => (
              <linearGradient key={s.key} id={`hc-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.28} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid stroke={GRID} strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="label" fontSize={11} tick={{ fill: AXIS }} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={hours > 24 ? 48 : 24} tickMargin={8} />
          <YAxis yAxisId="left" orientation="left" fontSize={12} tick={{ fill: AXIS }} tickLine={false} axisLine={false} domain={rain ? [0, (top: number) => Math.max(1, Math.ceil(top))] : [0, leftMax]} width={40} />
          {hasRight && <YAxis yAxisId="right" orientation="right" fontSize={12} tick={{ fill: AXIS }} tickLine={false} axisLine={false} domain={[0, 100]} unit="%" width={46} />}
          <Tooltip cursor={{ stroke: '#9fb0a8', strokeDasharray: '4 4' }} content={({ active, payload }) => {
            const row = active ? (payload?.[0]?.payload as Row | undefined) : undefined;
            if (!row) return null;
            const present = series.filter((s) => Number(row[`${s.key}__n`]) > 0);
            return (
              <div style={{ ...TOOLTIP, background: '#fff', padding: '10px 12px', minWidth: 190 }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>{ddmm(String(row.hour))} · {hhmm(String(row.hour))}</div>
                {present.length === 0 && <div className="small muted">Không có số đo trong khung này</div>}
                {present.map((s) => (
                  <div key={s.key} style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4 }}>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: s.color, flex: 'none', alignSelf: 'center' }} />
                    <span style={{ flex: 1 }}>{s.name}</span>
                    <strong>{String(row[s.key])} {s.unit}</strong>
                  </div>
                ))}
                {present.length > 0 && !rain && (
                  <div className="small muted" style={{ marginTop: 6 }}>
                    {present.map((s) => `${s.name}: ${String(row[`${s.key}__min`])}–${String(row[`${s.key}__max`])} (${String(row[`${s.key}__n`])} lần đo)`).join(' · ')}
                  </div>
                )}
              </div>
            );
          }} />
          <Legend verticalAlign="top" align="left" height={32} iconType="circle" iconSize={9} wrapperStyle={{ fontSize: 13 }} />
          {series.map((s) => (rain ? (
            <Bar key={s.key} yAxisId={s.axis} dataKey={s.key} name={`${s.name} (${s.unit})`} fill={s.color} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          ) : (
            <Area key={s.key} yAxisId={s.axis} dataKey={s.key} name={`${s.name} (${s.unit})`} type="monotone" stroke={s.color} strokeWidth={2.5}
              fill={`url(#hc-${s.key})`} dot={dot}
              activeDot={{ r: 6, strokeWidth: 2, fill: '#fff', stroke: s.color }} isAnimationActive={false} />
          )))}
        </ComposedChart>
      </ResponsiveContainer>
      </div>
    </div>
  );
}
