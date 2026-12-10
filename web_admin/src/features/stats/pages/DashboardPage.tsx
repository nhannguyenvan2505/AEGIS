import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../core/api/client';
import { formatNumber } from '../../../core/utils/format';
import { Donut, RiskBar, SimpleBar, StatCard, TrendChart } from '../../../shared/charts/Charts';
import { ErrorState, LoadingState } from '../../../shared/feedback/Feedback';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { DISEASE_LABEL } from '../../../shared/status/Badges';
import { Card } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import type { Overview, RiskDistribution } from '../types';

type Rows = { items: Record<string, string | number>[] };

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
      <PageHeader
        title="Tổng quan hệ thống"
        subtitle="Số liệu tính từ cơ sở dữ liệu AEGIS"
        actions={
          <label className="field">
            Khoảng thời gian
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={7}>7 ngày</option>
              <option value={30}>30 ngày</option>
              <option value={90}>90 ngày</option>
              <option value={365}>1 năm</option>
            </select>
          </label>
        }
      />
      <section className="hero-banner" aria-label="Nhịp đồng ruộng">
        <div className="hero-copy">
          <div className="hero-eyebrow">
            <Icon name="sprout" />
            AEGIS · NHỊP ĐỒNG RUỘNG
          </div>
          <div className="hero-title">Tổng hợp tình trạng hệ thống và các mục cần ưu tiên kiểm tra</div>
          <p className="hero-desc">Theo dõi xuyên suốt thiết bị cảm biến IoT, cảnh báo sớm và kết quả nhận diện bệnh lúa bằng AI.</p>
        </div>
        <div className="hero-pills">
          {o && (
            <>
              <Link to="/devices" className="hero-pill">
                <span className="dot" aria-hidden="true" />
                {formatNumber(o.devices.online)} / {formatNumber(o.devices.total)} thiết bị trực tuyến
              </Link>
              <Link to="/alerts" className="hero-pill">
                <span className={`dot${o.alerts_open > 0 ? ' warn' : ''}`} aria-hidden="true" />
                {formatNumber(o.alerts_open)} cảnh báo chờ xử lý
              </Link>
            </>
          )}
          <Link to="/audit" className="hero-pill">
            <Icon name="scroll" />
            Xem nhật ký
          </Link>
        </div>
      </section>
      {overview.isError && <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />}
      {overview.isLoading && <LoadingState rows={2} />}
      {o && (
        <div className="grid-kpi">
          <StatCard icon="users" label="Người dùng" value={formatNumber(o.users.total)} hint={`${o.users.active_7d} hoạt động 7 ngày`} />
          <StatCard icon="sprout" tone="amber" label="Nông trại" value={formatNumber(o.farms)} hint={`${formatNumber(o.plots)} ruộng`} />
          <StatCard
            icon="cpu"
            tone="blue"
            label="Thiết bị"
            value={formatNumber(o.devices.total)}
            hint={`${o.devices.online} online · ${o.devices.offline} offline · ${o.devices.unassigned} chưa gán ruộng (online: có tín hiệu ≤ ${o.devices.online_threshold_minutes} phút)`}
          />
          <StatCard icon="scan" tone="violet" label="Chẩn đoán hôm nay" value={formatNumber(o.detections_today)} />
          <StatCard icon="bell" tone="red" label="Cảnh báo đang mở" value={formatNumber(o.alerts_open)} />
        </div>
      )}
      <div className="grid-2">
        <Card title="Chẩn đoán theo ngày">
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
        <Card title="Mức nguy cơ theo ruộng (72 giờ gần nhất)">
          {risk.isLoading && <LoadingState rows={2} />}
          {risk.isError && <ErrorState error={risk.error} onRetry={() => void risk.refetch()} />}
          {risk.data && (
            <>
              <p className="small muted">
                Tính từ số đo ESP32, chưa kiểm chứng ngoài đồng. Đã đánh giá {risk.data.assessed_fields} ruộng; {risk.data.insufficient_fields} ruộng chưa đủ {risk.data.min_hours} giờ có số đo.
              </p>
              <RiskBar data={risk.data.items} label="Phân bố mức rủi ro" />
            </>
          )}
        </Card>
      </div>
    </>
  );
}
