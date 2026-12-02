import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../../core/api/client';
import { formatDateTime } from '../../../core/utils/format';
import { DataTable } from '../../../shared/data-table/DataTable';
import type { DeviceTransfer } from '../types';

export function TransferHistory({ deviceId }: { deviceId: string }) {
  const q = useQuery({ queryKey: ['devices', 'transfers', deviceId], queryFn: ({ signal }) => api<{ items: DeviceTransfer[] }>(`/devices/${deviceId}/transfers`, { signal }) });
  const plot = (id: string | null, name: string | null) => (id && name ? <Link to={`/plots/${id}`}>{name}</Link> : name ?? '— (chưa gán)');
  return (
    <DataTable rows={q.data?.items} loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} rowKey={(t) => t.id} empty="Thiết bị chưa từng được chuyển ruộng."
      columns={[
        { header: 'Thời gian', cell: (t) => formatDateTime(t.transferred_at) },
        { header: 'Ruộng cũ', cell: (t) => plot(t.from_plot_id, t.from_field_name) },
        { header: 'Ruộng mới', cell: (t) => plot(t.to_plot_id, t.to_field_name) },
        { header: 'Người thực hiện', cell: (t) => t.by_name ?? t.by_email ?? '—' },
        { header: 'Lý do', cell: (t) => t.reason ?? '—' },
      ]} />
  );
}
