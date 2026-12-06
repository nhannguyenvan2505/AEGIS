import * as Tabs from '@radix-ui/react-tabs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../../core/api/client';
import { useAuth } from '../../../core/auth/AuthContext';
import { formatDateTime } from '../../../core/utils/format';
import { ErrorState, LoadingState }from '../../../shared/feedback/Feedback';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { ConnectionBadge, SENSOR_OPTIONS, SensorTag } from '../../../shared/status/Badges';
import { Card, KeyValue } from '../../../shared/ui/Card';
import { ConfirmDialog, FormDialog, type FormValues } from '../../../shared/ui/Dialogs';
import { Icon } from '../../../shared/ui/Icon';
import { useAction } from '../../../shared/hooks/useAction';
import { DeviceTelemetryChart } from '../components/DeviceTelemetryChart';
import { Reading } from '../components/Reading';
import { TransferDeviceDialog } from '../components/TransferDeviceDialog';
import { TransferHistory } from '../components/TransferHistory';
import { hasHardwareUid } from '../hardware';
import type { Device } from '../types';

const STATUS = [['online', 'Online'], ['offline', 'Offline'], ['maintenance', 'Bảo trì'], ['inactive', 'Ngừng']].map(([value, label]) => ({ value, label }));

type RemoteConfig = {
  device_uid: string;
  interval_ms: number | null;
  desired_ssid: string | null;
  last_ack_status: string | null;
  last_ack_ssid: string | null;
  last_ack_interval_ms: number | null;
  updated_at: string | null;
  acked_at: string | null;
};

export function DeviceDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const qc = useQueryClient();
  const dev = useQuery({ queryKey: ['devices', 'detail', id], queryFn: ({ signal }) => api<{ device: Device }>(`/devices/${id}`, { signal }), refetchInterval: 5_000 });
  const cfg = useQuery({ queryKey: ['devices', 'config', id], queryFn: ({ signal }) => api<{ remote_config: RemoteConfig | null }>(`/devices/${id}/config`, { signal }), refetchInterval: 5_000 });
  const refreshAll = () => void qc.invalidateQueries({ queryKey: ['devices'] });
  const [dialog, setDialog] = useState<'edit' | 'transfer' | 'release' | 'config' | null>(null);
  const release = useAction(() => api(`/devices/${id}/release`, { method: 'POST' }),
    { invalidate: ['devices', 'stats', 'farms'], success: 'Đã gỡ đăng ký phần cứng ESP32.' });
  const update = useAction((v: FormValues) => api(`/devices/${id}`, { method: 'PUT', body: { device_name: v.device_name, firmware_version: v.firmware_version, status: v.status, sensor_type: v.sensor_type || undefined } }),
    { invalidate: ['devices', 'stats', 'farms'], success: 'Đã cập nhật thiết bị.' });
  const transfer = useAction((body: Record<string, unknown>) => api(`/devices/${id}/transfer`, { method: 'POST', body }),
    { invalidate: ['devices', 'stats', 'farms'], success: 'Đã chuyển thiết bị sang ruộng mới.' });
  const pushConfig = useAction((v: FormValues) => api(`/devices/${id}/config`, {
    method: 'PUT',
    body: {
      interval_ms: v.interval_sec ? Number(v.interval_sec) * 1000 : undefined,
      wifi_ssid: String(v.wifi_ssid ?? '').trim() || undefined,
      wifi_pass: String(v.wifi_pass ?? '') || undefined,
      restart: Boolean(v.restart),
    },
  }), { invalidate: ['devices'], success: 'Đã gửi cấu hình tới ESP32 qua MQTT.' });

  if (dev.isLoading) return <LoadingState />;
  if (dev.isError) return <ErrorState error={dev.error} onRetry={() => void dev.refetch()} />;
  const d = dev.data!.device;
  const rc = cfg.data?.remote_config;
  return (
    <>
      <PageHeader title={d.device_code} crumbs={[{ label: 'Thiết bị', to: '/devices' }, { label: d.device_code }]}
        actions={<><button type="button" className="btn secondary" onClick={refreshAll} disabled={dev.isFetching}><Icon name="refresh" /> {dev.isFetching ? 'Đang làm mới…' : 'Làm mới'}</button>{can('admin') && <>{hasHardwareUid(d) && <><button className="btn secondary" onClick={() => setDialog('config')}>Cấu hình ESP32 từ xa</button><button className="btn danger" onClick={() => setDialog('release')}>Gỡ đăng ký phần cứng</button></>}<button className="btn secondary" onClick={() => setDialog('transfer')}>Chuyển ruộng</button><button className="btn secondary" onClick={() => setDialog('edit')}>Sửa / đổi trạng thái</button></>}</>} />
      <Card title="Thông tin">
        <KeyValue rows={[
          ['Kết nối', <ConnectionBadge value={d.connection_status} lifecycle={d.status} />], ['Loại cảm biến', <SensorTag value={d.sensor_type} />],
          ['ID phần cứng (device_uid)', hasHardwareUid(d) ? d.device_uid : '—'],
          ...(d.source === 'synthetic' ? [['Loại thiết bị', 'Thiết bị ảo'] as [string, string]] : []),
          ['Tên', d.device_name],['Giao thức', d.protocol], ['Firmware', d.firmware_version],
          ['Nông trại', d.farm_id ? <Link to={`/farms/${d.farm_id}`}>{d.farm_name}</Link> : 'Chưa gán nông trại'],
          ['Ruộng', d.plot_id ? <Link to={`/plots/${d.plot_id}`}>{d.plot_name}</Link> : 'Chưa gán ruộng'], ['Mùa vụ', d.season_id ? <Link to={`/seasons/${d.season_id}`}>{d.season_name}</Link> : null],
          ['Tài khoản chủ sở hữu', d.owner_id ? <Link to={`/users/${d.owner_id}`}>{d.owner_name ? `${d.owner_name} (${d.owner_email})` : d.owner_email}</Link> : d.owner_email],
          [d.sensor_type === 'rainfall' ? 'Lượng mưa 24 giờ qua' : 'Số đo gần nhất', <Reading device={d} />],['Nhận dữ liệu lúc', formatDateTime(d.last_reading_at)],
          ['Thấy lần cuối', formatDateTime(d.last_seen_at)], ['Tạo lúc', formatDateTime(d.created_at)],
          ...(rc ? [
            ['Wi-Fi thiết bị (ACK)', rc.last_ack_ssid ?? rc.desired_ssid ?? '—'] as [string, string],
            ['Chu kỳ gửi (ACK)', rc.last_ack_interval_ms ? `${Math.round(rc.last_ack_interval_ms / 1000)} giây` : (rc.interval_ms ? `${Math.round(rc.interval_ms / 1000)} giây (chờ ACK)` : '—')] as [string, string],
            ['Xác nhận cấu hình lúc', formatDateTime(rc.acked_at)] as [string, string],
          ] : []),
        ]} />
      </Card>
      <Card>
        <Tabs.Root defaultValue="telemetry">
          <Tabs.List className="tabs"><Tabs.Trigger value="telemetry">Telemetry</Tabs.Trigger><Tabs.Trigger value="transfers">Lịch sử chuyển ruộng</Tabs.Trigger></Tabs.List>
          <Tabs.Content value="telemetry"><DeviceTelemetryChart device={d} /></Tabs.Content>
          <Tabs.Content value="transfers"><TransferHistory deviceId={id} /></Tabs.Content>
        </Tabs.Root>
      </Card>
      {dialog === 'transfer' && <TransferDeviceDialog device={d} onClose={() => setDialog(null)} onSubmit={transfer} />}
      {dialog === 'release' && (
        <ConfirmDialog open danger title="Gỡ đăng ký phần cứng ESP32" confirmLabel="Gỡ đăng ký"
          message={<>Gỡ ID phần cứng <strong>{d.device_uid}</strong> khỏi ruộng <strong>{d.plot_name ?? 'hiện tại'}</strong>? Dữ liệu đo cũ vẫn được giữ lại cho chủ cũ, còn mạch ESP32 có thể đăng ký cho ruộng/mùa vụ khác.</>}
          onConfirm={() => release(undefined)} onClose={() => setDialog(null)} />
      )}
      {dialog === 'edit' && (
        <FormDialog open title="Sửa thiết bị" onClose={() => setDialog(null)} onSubmit={update}
          initial={{ device_name: d.device_name ?? '', firmware_version: d.firmware_version ?? '', status: d.status, sensor_type: d.sensor_type ?? '' }}
          fields={[{ name: 'device_name', label: 'Tên' }, { name: 'firmware_version', label: 'Firmware' }, { name: 'status', label: 'Trạng thái', type: 'select', required: true, options: STATUS, help: 'Bảo trì/Ngừng không bị MQTT ghi đè (Ngừng sẽ dừng lưu số đo mới). Online/Offline phản ánh tín hiệu thực tế.' },
            { name: 'sensor_type', label: 'Loại cảm biến', type: 'select', options: SENSOR_OPTIONS }]} />
      )}
      {dialog === 'config' && (
        <FormDialog open title="Cấu hình ESP32 từ xa (MQTT)" onClose={() => setDialog(null)} onSubmit={pushConfig}
          initial={{ interval_sec: rc?.last_ack_interval_ms ? String(Math.round(rc.last_ack_interval_ms / 1000)) : '5', wifi_ssid: '', wifi_pass: '', restart: false }}
          fields={[
            { name: 'interval_sec', label: 'Chu kỳ gửi (giây)', type: 'number', placeholder: '5', help: 'Tối thiểu 2 giây. Để trống nếu không đổi.' },
            { name: 'wifi_ssid', label: 'Tên Wi-Fi mới (SSID)', placeholder: 'Chỉ nhập khi muốn đổi Wi-Fi khi mạch đang online' },
            { name: 'wifi_pass', label: 'Mật khẩu Wi-Fi mới', type: 'password', help: 'Không lưu mật khẩu vào cơ sở dữ liệu; chỉ gửi thẳng xuống mạch qua MQTT.' },
            { name: 'restart', label: 'Khởi động lại ESP32 sau khi áp dụng', type: 'checkbox' },
          ]} />
      )}
    </>
  );
}
