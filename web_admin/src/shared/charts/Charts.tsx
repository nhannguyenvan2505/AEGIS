import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState } from '../feedback/Feedback';
import { Icon, type IconName } from '../ui/Icon';

const COLORS = ['#0b7a54', '#0284c7', '#d97706', '#8ca499', '#5b43b8', '#dc2626'];
const GRID = '#edf1ed';
const AXIS = '#5e7068';
const TOOLTIP = {
  borderRadius: 14,
  border: '1px solid #e5e9e6',
  boxShadow: '0 8px 24px rgba(18, 51, 43, 0.1)',
  fontSize: 13,
};

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: IconName;
  tone?: 'amber' | 'blue' | 'red' | 'violet';
}) {
  return (
    <div className="card kpi">
      <div className="kpi-top">
        <div className="label">{label}</div>
        {icon && (
          <div className={`kpi-icon${tone ? ` ${tone}` : ''}`}>
            <Icon name={icon} />
          </div>
        )}
      </div>
      <div>
        <div className="value">{value}</div>
        {hint && <div className="hint">{hint}</div>}
      </div>
    </div>
  );
}

type Point = Record<string, string | number>;

export function TrendChart({ data, x, y, label }: { data: Point[]; x: string; y: string; label: string }) {
  if (data.length === 0) return <EmptyState>Chưa có dữ liệu trong khoảng này.</EmptyState>;
  return (
    <div role="img" aria-label={label} style={{ height: 240 }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
          <defs>
            <linearGradient id="aegis-trend-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0b7a54" stopOpacity={0.16} />
              <stop offset="100%" stopColor="#0b7a54" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey={x} fontSize={12} tick={{ fill: AXIS }} tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} fontSize={12} tick={{ fill: AXIS }} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={TOOLTIP} />
          <Area
            type="monotone"
            dataKey={y}
            stroke="#0b7a54"
            strokeWidth={2.5}
            fill="url(#aegis-trend-fill)"
            dot={{ r: 3.5, strokeWidth: 2, fill: '#ffffff', stroke: '#0b7a54' }}
            activeDot={{ r: 5.5, strokeWidth: 2, fill: '#ffffff', stroke: '#0b7a54' }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SimpleBar({ data, x, y, label }: { data: Point[]; x: string; y: string; label: string }) {
  if (data.length === 0) return <EmptyState>Chưa có dữ liệu trong khoảng này.</EmptyState>;
  return (
    <div role="img" aria-label={label} style={{ height: 240 }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey={x} fontSize={12} tick={{ fill: AXIS }} tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} fontSize={12} tick={{ fill: AXIS }} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={TOOLTIP} />
          <Bar dataKey={y} fill="#0b7a54" radius={[10, 10, 4, 4]} maxBarSize={52} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Donut({ data, name, value, label }: { data: Point[]; name: string; value: string; label: string }) {
  if (data.length === 0) return <EmptyState>Chưa có dữ liệu trong khoảng này.</EmptyState>;
  return (
    <div role="img" aria-label={label} style={{ height: 240 }}>
      <ResponsiveContainer>
        <PieChart margin={{ top: 16, right: 16, bottom: 0, left: 16 }}>
          <Pie data={data} dataKey={value} nameKey={name} innerRadius={56} outerRadius={84} paddingAngle={3} label>
            {data.map((_, i) => (
              <Cell key={i} fill={COLORS[i % COLORS.length]} />
            ))}
          </Pie>
          <Tooltip contentStyle={TOOLTIP} />
          <Legend iconType="circle" iconSize={9} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Nhiều đường (nhiệt độ, độ ẩm...). */
export function MultiLine({ data, x, lines, label }: { data: Point[]; x: string; lines: { key: string; name: string; color: string }[]; label: string }) {
  if (data.length === 0) return <EmptyState>Chưa có dữ liệu.</EmptyState>;
  return (
    <div role="img" aria-label={label} style={{ height: 260 }}>
      <ResponsiveContainer>
        <LineChart data={data}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey={x} fontSize={11} tick={{ fill: AXIS }} />
          <YAxis fontSize={12} tick={{ fill: AXIS }} />
          <Tooltip contentStyle={TOOLTIP} />
          {lines.map((l) => (
            <Line key={l.key} name={l.name} type="monotone" dataKey={l.key} stroke={l.color} strokeWidth={2.3} dot={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

const RISK_COLORS: Record<string, string> = { low: '#0b7a54', medium: '#0284c7', high: '#d97706', critical: '#dc2626' };

/** Cột theo mức rủi ro: màu cố định theo mức, nhãn tiếng Việt từ backend. */
export function RiskBar({ data, label }: { data: { risk_level: string; label: string; count: number }[]; label: string }) {
  if (data.every((d) => d.count === 0)) return <EmptyState>Chưa ruộng nào đủ số đo để đánh giá.</EmptyState>;
  return (
    <div role="img" aria-label={label} style={{ height: 240 }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="label" fontSize={12} tick={{ fill: AXIS }} tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} fontSize={12} tick={{ fill: AXIS }} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={TOOLTIP} />
          <Bar dataKey="count" name="Số ruộng" radius={[10, 10, 4, 4]} maxBarSize={52}>
            {data.map((d) => (
              <Cell key={d.risk_level} fill={RISK_COLORS[d.risk_level] ?? '#6e7f76'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
