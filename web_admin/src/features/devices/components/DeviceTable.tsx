import { useNavigate } from 'react-router-dom';
import { formatDateTime } from '../../../core/utils/format';
import { DataTable, Pagination } from '../../../shared/data-table/DataTable';
import { ConnectionBadge } from '../../../shared/status/Badges';
import { Icon } from '../../../shared/ui/Icon';
import { sensorType } from '../sensorMeta';
import type { Device, Esp32Alert } from '../types';
import { Reading } from './Reading';

const PAGE_SIZE = 15;

export function DeviceTable({ devices, alertOf, page, onPage }: {
  devices: Device[]; alertOf: (d: Device) => Esp32Alert | undefined; page: number; onPage: (p: number) => void;
}) {
  const navigate = useNavigate();
  const current = Math.min(page, Math.max(Math.ceil(devices.length / PAGE_SIZE), 1));
  return (
    <>
      <DataTable rows={devices.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)} rowKey={(d) => d.id} empty="Không có thiết bị phù hợp bộ lọc."
        onRowClick={(d) => navigate(`/devices/${d.id}`)}
        columns={[
          { header: 'Thiết bị', cell: (d) => (
            <div className="device-name">
              <span className="type-icon"><Icon name={sensorType(d.sensor_type)?.icon ?? 'cpu'} /></span>
              <div><strong>{d.device_name ?? d.device_code}</strong><div className="small muted">{d.device_code} · {sensorType(d.sensor_type)?.label ?? 'Chưa rõ loại'}</div></div>
            </div>
          ) },
          { header: 'Vị trí & Tài khoản', cell: (d) => (
            <>
              <div>{d.plot_name ? `${d.plot_name}${d.farm_name ? ` · ${d.farm_name}` : ''}` : 'Chưa gán ruộng'}</div>
              <div className="small muted">{d.owner_name ? `${d.owner_name} (${d.owner_email})` : d.owner_email}</div>
            </>
          ) },
          { header: 'Số đo mới nhất', cell: (d) => <Reading device={d} />, width: 240 },
          { header: 'Trạng thái', cell: (d) => (
            <>
              <ConnectionBadge value={d.connection_status} lifecycle={d.status} />
              {alertOf(d) && <div className="small device-alert">{alertOf(d)!.title}</div>}
            </>
          ) },
          { header: 'Cập nhật lúc', cell: (d) => <span className="small muted">{d.last_reading_at ? formatDateTime(d.last_reading_at) : '—'}</span> },
        ]} />
      <Pagination page={current} pageSize={PAGE_SIZE} total={devices.length} onPage={onPage} />
    </>
  );
}
