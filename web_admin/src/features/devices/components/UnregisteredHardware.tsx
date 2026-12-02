import { useQuery } from '@tanstack/react-query';
import { api } from '../../../core/api/client';
import { useAuth } from '../../../core/auth/AuthContext';
import { formatDateTime } from '../../../core/utils/format';
import { DataTable } from '../../../shared/data-table/DataTable';
import { ConnectionBadge } from '../../../shared/status/Badges';
import { Card } from '../../../shared/ui/Card';
import { UserCell } from '../../../shared/ui/UserCell';
import type { UnregisteredHardware } from '../types';

/**
 * Mạch ESP32 đã được gắn vào ruộng nhưng chưa đăng ký thành thiết bị nên không có trong danh sách bên dưới.
 * Chỉ hiện khi có mạch như vậy; "Đăng ký" mở hộp thoại đăng ký đã điền sẵn ruộng, mùa vụ và ID phần cứng.
 */
export function UnregisteredHardwareCard({ onRegister }: { onRegister(item: UnregisteredHardware): void }) {
  const { can } = useAuth();
  const query = useQuery({
    queryKey: ['devices', 'unregistered'],
    queryFn: ({ signal }) => api<{ items: UnregisteredHardware[] }>('/devices/unregistered', { signal }),
    refetchInterval: 15000,
  });
  if (query.isSuccess && query.data.items.length === 0) return null;
  return (
    <Card title="Mạch ESP32 đã gắn ruộng nhưng chưa đăng ký">
      <p className="small muted">Các mạch này đang gửi số đo vào ruộng nhưng chưa là thiết bị trong hệ thống, nên chưa chuyển ruộng hay quản lý được. Đăng ký để quản lý như thiết bị thường.</p>
      <DataTable rows={query.data?.items} loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} rowKey={(d) => d.device_uid} empty="Không có mạch nào chưa đăng ký."
        columns={[
          { header: 'ID phần cứng', cell: (d) => <><strong>{d.device_uid}</strong>{d.device_name && <div className="small muted">{d.device_name}</div>}</> },
          { header: 'Ruộng', cell: (d) => <>{d.plot_name}<div className="small muted">{d.farm_name}</div></> },
          { header: 'Chủ sở hữu', cell: (d) => <UserCell name={d.owner_name} email={d.owner_email} /> },
          { header: 'Kết nối', cell: (d) => <ConnectionBadge value={d.connection_status} /> },
          { header: 'Số đo gần nhất', cell: (d) => (d.last_reading_at ? `${d.last_temperature} °C · ${d.last_humidity}%` : 'Chưa có') },
          { header: 'Nhận dữ liệu lúc', cell: (d) => formatDateTime(d.last_reading_at) },
          { header: '', cell: (d) => can('admin') && <button className="btn small" onClick={() => onRegister(d)}>Đăng ký</button> },
        ]} />
    </Card>
  );
}
