import { useNavigate } from 'react-router-dom';
import { formatNumber } from '../../../core/utils/format';
import { DataTable, FilterBar, Pagination } from '../../../shared/data-table/DataTable';
import { EmptyState, ErrorState, LoadingState } from '../../../shared/feedback/Feedback';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { Card } from '../../../shared/ui/Card';
import { useUrlFilters } from '../../../shared/hooks/useUrlFilters';
import { usePagedQuery } from '../../../shared/hooks/usePagedQuery';
import type { Plot } from '../types';

const KEYS = ['user', 'q', 'status'] as const;
const STATUS = [{ value: 'active', label: 'Đang canh tác' }, { value: 'inactive', label: 'Ngừng' }];

/** Ruộng của toàn hệ thống, gom nhóm theo chủ sở hữu (backend sắp xếp theo chủ sở hữu rồi nông trại). */
export default function PlotListPage() {
  const navigate = useNavigate();
  const { filters, page, setFilter, setPage } = useUrlFilters(KEYS);
  const query = usePagedQuery<Plot>('farms', '/plots', { ...filters, group: 'owner' }, page);
  const groups = new Map<string, { label: string; rows: Plot[] }>();
  for (const p of query.data?.items ?? []) {
    const g = groups.get(p.owner_id) ?? { label: `${p.owner_name ?? p.owner_email} · ${p.owner_email}`, rows: [] };
    g.rows.push(p); groups.set(p.owner_id, g);
  }
  return (
    <>
      <PageHeader title="Ruộng theo chủ sở hữu" crumbs={[{ label: 'Nông trại', to: '/farms' }, { label: 'Ruộng' }]} />
      <Card>
        <FilterBar values={filters} onChange={setFilter} defs={[
          { name: 'user', label: 'Chủ sở hữu', placeholder: 'Tên hoặc email' }, { name: 'q', label: 'Tìm kiếm', placeholder: 'Tên hoặc vị trí ruộng' },
          { name: 'status', label: 'Trạng thái', type: 'select', options: STATUS },
        ]} />
      </Card>
      {query.isLoading && <LoadingState />}
      {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && groups.size === 0 && <EmptyState>Không có ruộng nào khớp bộ lọc.</EmptyState>}
      {[...groups.entries()].map(([ownerId, g]) => (
        <Card key={ownerId} title={`${g.label} (${g.rows.length} ruộng trên trang này)`}>
          <DataTable rows={g.rows} rowKey={(p) => p.id} onRowClick={(p) => navigate(`/plots/${p.id}`)}
            columns={[
              { header: 'Ruộng', cell: (p) => <strong>{p.name}</strong> }, { header: 'Nông trại', cell: (p) => p.farm_name },
              { header: 'Cây trồng', cell: (p) => p.crop_type }, { header: 'Diện tích (ha)', cell: (p) => formatNumber(p.area_ha, 2) },
              { header: 'Vị trí', cell: (p) => p.location_text || '—' }, { header: 'Thiết bị', cell: (p) => p.device_count },
              { header: 'Trạng thái', cell: (p) => p.status },
            ]} />
        </Card>
      ))}
      {query.data && <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />}
    </>
  );
}
