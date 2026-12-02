import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../../core/api/client';
import { useAuth } from '../../../core/auth/AuthContext';
import { formatDateTime } from '../../../core/utils/format';
import { HourlyCharts } from '../../iot/HourlyCharts';
import { DataTable, FilterBar, Pagination } from '../../../shared/data-table/DataTable';
import { EmptyState, ErrorState, LoadingState, SimulatedDataBanner } from '../../../shared/feedback/Feedback';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { ConnectionBadge, SENSOR_OPTIONS, SensorTag, SourceTag } from '../../../shared/status/Badges';
import { Card, KeyValue } from '../../../shared/ui/Card';
import { UserCell } from '../../../shared/ui/UserCell';
import { useAction } from '../../../shared/hooks/useAction';
import { usePagedQuery } from '../../../shared/hooks/usePagedQuery';
import { useUrlFilters } from '../../../shared/hooks/useUrlFilters';
import { RegisterDeviceDialog, type RegisterPrefill } from '../components/RegisterDeviceDialog';
import { UnregisteredHardwareCard } from '../components/UnregisteredHardware';
import { hasHardwareUid } from '../hardware';
import type { Device, Esp32TelemetryResponse } from '../types';

const KEYS = ['user', 'q', 'sensor_type', 'connection_status', 'status', 'source'] as const;
const CONNECTION = [{ value: 'online', label: 'Online' }, { value: 'offline', label: 'Offline' }, { value: 'unassigned', label: 'Chưa gán ruộng' }];
const LIFECYCLE = [{ value: 'maintenance', label: 'Bảo trì' }, { value: 'inactive', label: 'Ngừng' }];

function Mqtt() {
  const [uid, setUid] = useState('');
  const esp32 = useQuery({
    queryKey: ['devices', 'esp32', uid],
    queryFn: ({ signal }) => api<Esp32TelemetryResponse>('/iot/readings', { params: { limit: 48, device_uid: uid || undefined }, signal }),
    refetchInterval: 5000,
  });
  const d = esp32.data;
  // Biểu đồ chỉ của MỘT mạch (đang chọn, mặc định là mạch vừa gửi gần nhất) để không trộn nhiều thiết bị.
  const current = uid || d?.item?.device_uid || '';
  return (
    <Card title="Dữ liệu cảm biến ESP32 thực tế (MQTT)">
      {esp32.isLoading && <LoadingState rows={2} />}
      {esp32.isError && <ErrorState error={esp32.error} onRetry={() => void esp32.refetch()} />}
      {d && (
        <>
          <KeyValue rows={[
            ['Broker MQTT', `${d.mqtt.broker}:${d.mqtt.port} (${d.mqtt.topic})`],
            ['Trạng thái kết nối', d.mqtt.connected ? 'Đã kết nối' : d.mqtt.enabled ? 'Chưa kết nối' : 'MQTT đang tắt'],
            ['Số gói tin đã nhận', String(d.mqtt.received_count)],
            ['Gói tin gần nhất', d.mqtt.last_message_at ? formatDateTime(d.mqtt.last_message_at) : 'Chưa có'],
          ]} />
          {d.devices.length === 0 ? <EmptyState>Chưa có số đo nào từ ESP32.</EmptyState> : (
            <div style={{ marginTop: 12 }}>
              <label className="field">Thiết bị
                <select value={current} onChange={(e) => setUid(e.target.value)}>
                  {d.devices.map((x) => <option key={x.device_uid} value={x.device_uid}>{x.device_name ?? x.device_uid} · {x.temperature} °C · {x.humidity}%</option>)}
                </select>
              </label>
              {current && <HourlyCharts key={current} deviceUid={current} metrics={['temperature', 'humidity']} />}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

export function DeviceListPage() {
  const navigate = useNavigate();
  const { can } = useAuth();
  const { filters, page, setFilter, setPage } = useUrlFilters(KEYS);
  const query = usePagedQuery<Device>('devices', '/devices', filters, page);
  const [creating, setCreating] = useState<{ prefill?: RegisterPrefill } | null>(null);
  const create = useAction((body: Record<string, unknown>) => api('/devices', { method: 'POST', body }),
    { invalidate: ['devices', 'stats', 'farms'], success: 'Đã đăng ký thiết bị.' });
  // Cùng khóa với khối MQTT bên dưới nên không gọi API thêm; dùng để gợi ý device_uid khi đăng ký.
  const esp32 = useQuery({
    queryKey: ['devices', 'esp32', ''],
    queryFn: ({ signal }) => api<Esp32TelemetryResponse>('/iot/readings', { params: { limit: 48 }, signal }),
    refetchInterval: 5000,
  });
  const hasSimulated = query.data?.items.some((d) => d.is_simulated);
  return (
    <>
      <PageHeader title="Thiết bị IoT" subtitle="Online = có tín hiệu trong ngưỡng phút đặt ở cấu hình hệ thống (mặc định 5 phút)"
        actions={can('admin') && <button className="btn" onClick={() => setCreating({})}>Đăng ký thiết bị</button>} />
      <UnregisteredHardwareCard onRegister={(d) => setCreating({ prefill: { farmId: d.farm_id, plotId: d.plot_id, seasonId: d.season_id, deviceUid: d.device_uid, deviceName: d.device_name } })} />
      <Mqtt />
      {hasSimulated && <SimulatedDataBanner>Các thiết bị gắn nhãn "Mô phỏng" trong danh sách là thiết bị mock/synthetic, không phải phần cứng thật.</SimulatedDataBanner>}
      <Card>
        <FilterBar values={filters} onChange={setFilter} defs={[
          { name: 'user', label: 'Người dùng', placeholder: 'Tên hoặc email' },
          { name: 'q', label: 'Tìm kiếm', placeholder: 'Mã hoặc tên thiết bị' },
          { name: 'sensor_type', label: 'Loại cảm biến', type: 'select', options: SENSOR_OPTIONS },
          { name: 'connection_status', label: 'Kết nối', type: 'select', options: CONNECTION },
          { name: 'status', label: 'Vòng đời', type: 'select', options: LIFECYCLE },
          { name: 'source', label: 'Nguồn', type: 'select', options: ['mock', 'synthetic', 'field', 'bench', 'legacy'].map((v) => ({ value: v, label: v })) },
        ]} />
        <DataTable rows={query.data?.items} loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}
          rowKey={(d) => d.id} onRowClick={(d) => navigate(`/devices/${d.id}`)}
          columns={[
            { header: 'Mã thiết bị', cell: (d) => <><strong>{d.device_code}</strong>{hasHardwareUid(d) && <div className="small muted">UID: {d.device_uid}</div>}</> },
            { header: 'Cảm biến', cell: (d) => <SensorTag value={d.sensor_type} /> },
            { header: 'Kết nối', cell: (d) => <ConnectionBadge value={d.connection_status} lifecycle={d.status} /> },
            { header: 'Ruộng', cell: (d) => d.plot_name ?? '—' }, { header: 'Chủ sở hữu', cell: (d) => <UserCell name={d.owner_name} email={d.owner_email} /> },
            { header: 'Số đo gần nhất', cell: (d) => (d.last_reading_at ? `${d.last_temperature} °C · ${d.last_humidity}%` : 'Chưa có') },
            { header: 'Nhận dữ liệu lúc', cell: (d) => formatDateTime(d.last_reading_at ?? d.last_seen_at) },
            { header: 'Nguồn', cell: (d) => <SourceTag source={d.source} /> },
          ]} />
        {query.data && <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />}
      </Card>
      {creating && <RegisterDeviceDialog onClose={() => setCreating(null)} onSubmit={create} prefill={creating.prefill} detectedUids={esp32.data?.devices.map((x) => x.device_uid).filter((u) => u && u.toLowerCase() !== 'unknown')} />}
    </>
  );
}
