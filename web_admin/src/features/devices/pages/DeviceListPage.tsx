import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, type Paged } from '../../../core/api/client';
import { useAuth } from '../../../core/auth/AuthContext';
import { formatDateTime } from '../../../core/utils/format';
import { ErrorState, LoadingState } from '../../../shared/feedback/Feedback';
import { useAction } from '../../../shared/hooks/useAction';
import { useUrlFilters } from '../../../shared/hooks/useUrlFilters';
import { SearchInput } from '../../../shared/data-table/SearchInput';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { Card } from '../../../shared/ui/Card';
import { Icon } from '../../../shared/ui/Icon';
import { DeviceSummary } from '../components/DeviceSummary';
import { DeviceTable } from '../components/DeviceTable';
import { Esp32WifiSetupCard } from '../components/Esp32WifiSetupCard';
import { RegisterDeviceDialog, type RegisterPrefill } from '../components/RegisterDeviceDialog';
import { UnregisteredHardwareCard } from '../components/UnregisteredHardware';
import { sensorType, type Measure } from '../sensorMeta';
import type { Device, Esp32Alert, Esp32TelemetryResponse } from '../types';

const KEYS = ['q', 'user', 'sensor_type', 'connection_status', 'plot'] as const;

/** Lấy hết thiết bị (API tối đa 100 mỗi trang) để đếm, lọc và xếp thứ tự trên toàn bộ danh sách. */
async function allDevices(signal: AbortSignal) {
  const items: Device[] = [];
  for (let page = 1; ; page += 1) {
    const res = await api<Paged<Device>>('/devices', { params: { page, page_size: 100 }, signal });
    items.push(...res.items);
    if (res.items.length === 0 || items.length >= res.total) return items;
  }
}

/** Trạng thái MQTT gọn một dòng: chỉ cần khi có sự cố. */
function MqttStatus({ data, error }: { data?: Esp32TelemetryResponse; error: unknown }) {
  if (error) return <p className="small muted">MQTT: không đọc được trạng thái.</p>;
  if (!data) return null;
  const { mqtt } = data;
  return (
    <p className="small muted">
      Máy chủ MQTT Broker: <strong>{mqtt.connected ? 'Đã kết nối' : mqtt.enabled ? 'Chưa kết nối' : 'Đang tắt'}</strong>
      {` · ${mqtt.broker}:${mqtt.port} (${mqtt.topic}) · đã nhận ${mqtt.received_count} gói · gói ESP32 gần nhất: ${mqtt.last_message_at ? formatDateTime(mqtt.last_message_at) : 'chưa có'}`}
      {!mqtt.connected && mqtt.last_error && ` · lỗi: ${mqtt.last_error}`}
    </p>
  );
}

export function DeviceListPage() {
  const { can } = useAuth();
  const { filters, page, setFilter, setPage } = useUrlFilters(KEYS);
  const devices = useQuery({ queryKey: ['devices', 'all'], queryFn: ({ signal }) => allDevices(signal), refetchInterval: 5_000 });
  const [creating, setCreating] = useState<{ prefill?: RegisterPrefill } | null>(null);
  const create = useAction((body: Record<string, unknown>) => api('/devices', { method: 'POST', body }),
    { invalidate: ['devices', 'stats', 'farms'], success: 'Đã đăng ký thiết bị.' });
  // Dùng cho cảnh báo trên bảng, dòng trạng thái MQTT và gợi ý device_uid khi đăng ký.
  const esp32 = useQuery({
    queryKey: ['devices', 'esp32', ''],
    queryFn: ({ signal }) => api<Esp32TelemetryResponse>('/iot/readings', { params: { limit: 48 }, signal }),
    refetchInterval: 5000,
  });

  const items = devices.data ?? [];
  // Cảnh báo chỉ tính cho thiết bị đang online: số đo cũ không phản ánh hiện trạng.
  const alerts = new Map<string, Esp32Alert>(esp32.data?.devices.filter((x) => x.alert.level !== 'safe').map((x) => [x.device_uid, x.alert]));
  const alertOf = (d: Device) => (d.connection_status === 'online' ? alerts.get(d.device_uid) : undefined);
  const rank = (d: Device) => (alertOf(d) ? 0 : d.connection_status === 'offline' && d.last_reading_at ? 1 : d.connection_status === 'online' ? 2 : 3);

  const contains = (needle: string, ...fields: (string | null | undefined)[]) =>
    !needle || fields.some((f) => f?.toLocaleLowerCase('vi').includes(needle.trim().toLocaleLowerCase('vi')));
  const status = filters.connection_status;
  const shown = items
    .filter((d) => (!status || (status === 'alert' ? Boolean(alertOf(d)) : d.connection_status === status))
      && (!filters.sensor_type || d.sensor_type === filters.sensor_type || Boolean(sensorType(d.sensor_type)?.measures.includes(filters.sensor_type as Measure)))
      && (!filters.plot || d.plot_id === filters.plot)
      && contains(filters.q, d.device_name, d.device_code, d.device_uid, d.plot_name, d.owner_name, d.owner_email)
      && contains(filters.user, d.owner_name, d.owner_email))
    .sort((a, b) => rank(a) - rank(b) || a.device_code.localeCompare(b.device_code));
  const plots = [...new Map(items.filter((d) => d.plot_id).map((d) => [d.plot_id!, d.plot_name ?? d.plot_id!]))].sort((a, b) => a[1].localeCompare(b[1], 'vi'));

  return (
    <>
      <PageHeader title="Thiết bị IoT" subtitle="Theo dõi kết nối và số đo mới nhất của toàn bộ cảm biến"
        actions={<><button type="button" className="btn secondary" onClick={() => { void devices.refetch(); void esp32.refetch(); }} disabled={devices.isFetching || esp32.isFetching}><Icon name="refresh" /> {devices.isFetching ? 'Đang làm mới…' : 'Làm mới'}</button>{can('admin') && <button className="btn" onClick={() => setCreating({})}>Đăng ký thiết bị</button>}</>} />
      <Esp32WifiSetupCard
        liveDevices={esp32.data?.devices ?? []}
        mqttConnected={Boolean(esp32.data?.mqtt.connected)}
        onRefresh={() => { void esp32.refetch(); void devices.refetch(); }}
        onRegisterUid={(uid) => setCreating({ prefill: { deviceUid: uid } })}
      />
      <UnregisteredHardwareCard onRegister={(d) => setCreating({ prefill: { farmId: d.farm_id, plotId: d.plot_id, seasonId: d.season_id, deviceUid: d.device_uid, deviceName: d.device_name } })} />
      {devices.isLoading && <LoadingState rows={4} />}
      {devices.isError && <ErrorState error={devices.error} onRetry={() => void devices.refetch()} />}
      {devices.data && (
        <>
          <DeviceSummary devices={items} alerting={(d) => Boolean(alertOf(d))} status={status} type={filters.sensor_type}
            onStatus={(v) => setFilter('connection_status', v)} onType={(v) => setFilter('sensor_type', v)} />
          <Card>
            <div className="filters">
              <label className="field">Tìm kiếm
                <SearchInput value={filters.q} placeholder="Tên, mã, ruộng, chủ sở hữu" onChange={(v) => setFilter('q', v)} />
              </label>
              <label className="field">Ruộng
                <select value={filters.plot} onChange={(e) => setFilter('plot', e.target.value)}>
                  <option value="">Tất cả</option>
                  {plots.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
            </div>
            <DeviceTable devices={shown} alertOf={alertOf} page={page} onPage={setPage} />
          </Card>
        </>
      )}
      <MqttStatus data={esp32.data} error={esp32.error} />
      {creating && <RegisterDeviceDialog onClose={() => setCreating(null)} onSubmit={create} prefill={creating.prefill} detectedUids={esp32.data?.devices.map((x) => x.device_uid).filter((u) => u && u.toLowerCase() !== 'unknown')} />}
    </>
  );
}
