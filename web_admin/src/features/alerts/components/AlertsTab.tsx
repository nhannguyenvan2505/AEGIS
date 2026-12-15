import { formatDateTime } from '../../../core/utils/format';
import { DataTable, FilterBar, Pagination } from '../../../shared/data-table/DataTable';
import { AlertStatusBadge, SeverityBadge } from '../../../shared/status/Badges';
import { UserCell } from '../../../shared/ui/UserCell';
import { usePagedQuery } from '../../../shared/hooks/usePagedQuery';
import { useUrlFilters } from '../../../shared/hooks/useUrlFilters';
import type { AlertRow } from '../types';

const TYPES = [['environment_anomaly', 'Môi trường bất thường'], ['disease_detected', 'Phát hiện bệnh'], ['high_risk', 'Rủi ro cao'],
  ['device_offline', 'Thiết bị mất kết nối'], ['device_online', 'Thiết bị kết nối lại']];
const SEVERITY = [['info', 'Thông tin'], ['warning', 'Cảnh báo'], ['high', 'Cao'], ['critical', 'Nghiêm trọng']];
const STATUS = [['open', 'Đang mở'], ['acknowledged', 'Đã ghi nhận'], ['resolved', 'Đã xử lý']];
const options = (pairs: string[][]) => pairs.map(([value, label]) => ({ value, label }));

/** Chỉ xem: cảnh báo do hệ thống sinh cho từng chủ ruộng, nông dân tự ghi nhận trên app. */
export function AlertsTab() {
  const { filters, page, setFilter, setPage } = useUrlFilters(['user', 'type', 'severity', 'status']);
  const query = usePagedQuery<AlertRow>('alerts', '/alerts', filters, page);
  return (
    <>
      <p className="small muted">Cảnh báo tự sinh từ thiết bị, chẩn đoán và dự báo cho từng chủ ruộng. Admin chỉ theo dõi để hỗ trợ; nông dân ghi nhận trên ứng dụng.</p>
      <FilterBar values={filters} onChange={setFilter} defs={[
        { name: 'user', label: 'Người dùng', placeholder: 'Tên hoặc email' },
        { name: 'type', label: 'Loại', type: 'select', options: options(TYPES) },
        { name: 'severity', label: 'Mức độ', type: 'select', options: options(SEVERITY) },
        { name: 'status', label: 'Trạng thái', type: 'select', options: options(STATUS) },
      ]} />
      <DataTable keepFrame rows={query.data?.items} loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} rowKey={(a) => a.id} empty="Không có cảnh báo nào."
        columns={[
          { header: 'Mức độ', cell: (a) => <SeverityBadge value={a.severity} /> },
          { header: 'Cảnh báo', cell: (a) => <><strong>{a.title}</strong><div className="small muted">{a.message}</div></> },
          { header: 'Ruộng', cell: (a) => <>{a.plot_name}<div className="small muted"><UserCell name={a.owner_name} email={a.owner_email} /></div></> },
          { header: 'Trạng thái', cell: (a) => <AlertStatusBadge value={a.status} /> },
          { header: 'Lúc', cell: (a) => formatDateTime(a.generated_at) },
        ]} />
      {query.data && <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />}
    </>
  );
}
