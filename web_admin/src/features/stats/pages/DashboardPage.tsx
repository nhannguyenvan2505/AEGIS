import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../core/api/client';
import { formatNumber } from '../../../core/utils/format';
import { Donut, RiskBar, SimpleBar, StatCard, TrendChart } from '../../../shared/charts/Charts';
import { ErrorState, LoadingState } from '../../../shared/feedback/Feedback';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { DISEASE_LABEL } from '../../../shared/status/Badges';
import { Card } from '../../../shared/ui/Card';
import type { Overview, RiskDistribution } from '../types';

type Rows = { items: Record<string, string | number>[] };

const DAY_OPTIONS = [
  { value: 7, label: '7 ngày' },
  { value: 30, label: '30 ngày' },
  { value: 90, label: '90 ngày' },
  { value: 365, label: '1 năm' },
] as const;

function useStat(path: string, days: number) {
  return useQuery({ queryKey: ['stats', path, days], queryFn: ({ signal }) => api<Rows>(`/stats/${path}`, { params: { days }, signal }) });
}

export default function DashboardPage() {
  const [days, setDays] = useState(30);
  const overview = useQuery({ queryKey: ['stats', 'overview'], queryFn: ({ signal }) => api<Overview>('/stats/overview', { signal }) });
  const detections = useStat('detections', days);
  const diseases = useStat('diseases', days);
  const users = useStat('users', days);
  const risk = useQuery({ queryKey: ['stats', 'risk'], queryFn: ({ signal }) => api<RiskDistribution>('/stats/risk', { signal }) });
  const o = overview.data;

  return (
    <>
      <PageHeader title="Tổng quan hệ thống" subtitle="Số liệu tính từ cơ sở dữ liệu AEGIS" />
      <div className="seg-toolbar">
        <div className="seg-tabs" role="group" aria-label="Khoảng thời gian">
          {DAY_OPTIONS.map((opt) => {
            const active = days === opt.value;
            return (
              <button key={opt.value} type="button" className={`seg-tab${active ? ' active' : ''}`} aria-pressed={active} onClick={() => setDays(opt.value)}>
                {active && <span aria-hidden="true">✓ </span>}
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
      {overview.isError && <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />}
      {overview.isLoading && <LoadingState rows={2} />}
      {o && (
        <div className="grid-kpi">
          <StatCard icon="users" label="Người dùng" value={formatNumber(o.users.total)} hint={`${o.users.active_7d} hoạt động 7 ngày`} />
          <StatCard icon="sprout" label="Nông trại" value={formatNumber(o.farms)} hint={`${formatNumber(o.plots)} ruộng`} />
          <StatCard
            icon="wifi"
            label="Thiết bị"
            value={formatNumber(o.devices.total)}
            hint={`${o.devices.online} online · ${o.devices.offline} offline${o.devices.unassigned !== undefined ? ` · ${o.devices.unassigned} chưa gán ruộng` : ''}${o.devices.online_threshold_minutes !== undefined ? ` (online ≤ ${o.devices.online_threshold_minutes} phút)` : ''}`}
          />
          <StatCard icon="scan" label="Chẩn đoán hôm nay" value={formatNumber(o.detections_today)} hint="Không phải chẩn đoán xác nhận" />
          <StatCard icon="bell" tone="amber" label="Cảnh báo đang mở" value={formatNumber(o.alerts_open)} hint="Cần ưu tiên theo dõi" />
        </div>
      )}
      <div className="grid-2">
        <Card title="Chẩn đoán theo ngày" actions={<span className="badge">Lượt phân tích</span>}>
          {detections.isLoading ? (
            <LoadingState rows={2} />
          ) : detections.isError ? (
            <ErrorState error={detections.error} />
          ) : (
            <TrendChart data={detections.data?.items ?? []} x="day" y="count" label="Số lượt chẩn đoán theo ngày" />
          )}
        </Card>
        <Card title="Phân bố bệnh">
          {diseases.isLoading ? (
            <LoadingState rows={2} />
          ) : diseases.isError ? (
            <ErrorState error={diseases.error} />
          ) : (
            <Donut data={(diseases.data?.items ?? []).map((r) => ({ ...r, disease: DISEASE_LABEL[String(r.disease)] ?? r.disease }))} name="disease" value="count" label="Phân bố bệnh" />
          )}
        </Card>
        <Card title="Người dùng mới theo tuần">
          {users.isLoading ? (
            <LoadingState rows={2} />
          ) : users.isError ? (
            <ErrorState error={users.error} />
          ) : (
            <SimpleBar data={users.data?.items ?? []} x="week" y="count" label="Người dùng mới theo tuần" />
          )}
        </Card>
        <Card title="Mức nguy cơ dự báo 72h theo ruộng">
          {risk.isLoading && <LoadingState rows={2} />}
          {risk.isError && <ErrorState error={risk.error} onRetry={() => void risk.refetch()} />}
          {risk.data && (
            <>
              <p className="small muted">
                Tính từ số đo ESP32 và dự phóng 72h tới, chưa kiểm chứng ngoài đồng. Đã đánh giá {risk.data.assessed_fields} ruộng{risk.data.projected_fields !== undefined ? ` (${risk.data.projected_fields} ruộng đủ 48h dự phóng)` : ''}; {risk.data.insufficient_fields} ruộng chưa đủ {risk.data.min_hours} giờ có số đo.
              </p>
              <RiskBar data={risk.data.items} label="Phân bố mức rủi ro 72h" />
            </>
          )}
        </Card>
      </div>
    </>
  );
}
