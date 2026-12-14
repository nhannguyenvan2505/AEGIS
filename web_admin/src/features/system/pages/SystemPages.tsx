import { useState } from 'react';
import { formatDateTime } from '../../../core/utils/format';
import { DataTable, FilterBar, Pagination } from '../../../shared/data-table/DataTable';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { Card, JsonView } from '../../../shared/ui/Card';
import { usePagedQuery } from '../../../shared/hooks/usePagedQuery';
import { useUrlFilters } from '../../../shared/hooks/useUrlFilters';
import { ACTIONS, describeTarget, type AuditRow } from './auditLabels';

export function AuditPage() {
  const { filters, page, setFilter, setPage } = useUrlFilters(['action']);
  const q = usePagedQuery<AuditRow>('audit', '/audit-logs', filters, page);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      <PageHeader title="Nhật ký hoạt động" subtitle="Tra lại ai đã làm gì và vào lúc nào khi cần kiểm tra một thay đổi. Chỉ ghi thao tác thành công." />
      <Card>
        <FilterBar values={filters} onChange={setFilter} defs={[{ name: 'action', label: 'Việc đã làm', type: 'select', options: Object.entries(ACTIONS).map(([value, label]) => ({ value, label })) }]} />
        <DataTable rows={q.data?.items} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={(a) => a.id} onRowClick={(a) => setOpen(open === a.id ? null : a.id)}
          columns={[
            { header: 'Lúc', cell: (a) => formatDateTime(a.created_at) },
            { header: 'Người thực hiện', cell: (a) => a.user_email ?? '—' },
            { header: 'Việc đã làm', cell: (a) => ACTIONS[a.action] ?? a.action },
            { header: 'Đối tượng', cell: describeTarget },
            { header: 'Chi tiết', cell: (a) => (open === a.id
              ? <><div className="small muted">Mã: {a.action} · IP ghi nhận: {a.ip_address ?? '—'}</div><JsonView value={a.details} /></>
              : <span className="muted small">Xem</span>) },
          ]} />
        {q.data && <Pagination page={q.data.page} pageSize={q.data.page_size} total={q.data.total} onPage={setPage} />}
      </Card>
    </>
  );
}
