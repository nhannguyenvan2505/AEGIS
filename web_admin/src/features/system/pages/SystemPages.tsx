import { useState } from 'react';
import { formatDateTime } from '../../../core/utils/format';
import { DataTable, FilterBar, Pagination } from '../../../shared/data-table/DataTable';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { Card, JsonView } from '../../../shared/ui/Card';
import { usePagedQuery } from '../../../shared/hooks/usePagedQuery';
import { useUrlFilters } from '../../../shared/hooks/useUrlFilters';

interface AuditRow { id: number; action: string; entity_type: string | null; entity_id: string | null; ip_address: string | null; details: unknown; created_at: string; user_email: string | null }

export function AuditPage() {
  const { filters, page, setFilter, setPage } = useUrlFilters(['action', 'entity_type']);
  const q = usePagedQuery<AuditRow>('audit', '/audit-logs', filters, page);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <>
      <PageHeader title="Nhật ký hoạt động" subtitle="Thao tác ghi của quản trị viên và các lần đăng nhập" />
      <Card>
        <FilterBar values={filters} onChange={setFilter} defs={[{ name: 'action', label: 'Hành động', placeholder: 'ví dụ: user.lock' }, { name: 'entity_type', label: 'Đối tượng', placeholder: 'ví dụ: user' }]} />
        <DataTable rows={q.data?.items} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={(a) => a.id} onRowClick={(a) => setOpen(open === a.id ? null : a.id)}
          columns={[
            { header: 'Lúc', cell: (a) => formatDateTime(a.created_at) }, { header: 'Người thực hiện', cell: (a) => a.user_email ?? '—' }, { header: 'Hành động', cell: (a) => <span className="mono">{a.action}</span> },
            { header: 'Đối tượng', cell: (a) => `${a.entity_type ?? ''} ${a.entity_id ?? ''}` }, { header: 'IP', cell: (a) => a.ip_address ?? '—' },
            { header: 'Chi tiết', cell: (a) => (open === a.id ? <JsonView value={a.details} /> : <span className="muted small">bấm để xem</span>) },
          ]} />
        {q.data && <Pagination page={q.data.page} pageSize={q.data.page_size} total={q.data.total} onPage={setPage} />}
      </Card>
    </>
  );
}
