import { request } from '../../services/api';

export type FarmAlert = {
  id: number;
  plot_id: string;
  plot_name: string;
  farm_name: string;
  alert_type:
    | 'environment_anomaly'
    | 'disease_detected'
    | 'high_risk'
    | 'device_offline'
    | 'device_online';
  severity: 'info' | 'warning' | 'high' | 'critical';
  title: string;
  message: string;
  status: 'open' | 'acknowledged' | 'resolved';
  generated_at: string;
};

export type AlertList = { items: FarmAlert[]; open_count: number };

/**
 * The newest 100 alerts of every farm, or of `range` when given.
 * `open_count` is the number still unread, whatever the range.
 */
export async function farmAlerts(
  token: string,
  range?: { from: string; to: string },
): Promise<AlertList> {
  const window = range
    ? `&from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`
    : '';
  const response = await request<AlertList>(
    `/alerts?page=1&page_size=100${window}`,
    {},
    token,
    15000,
    'Chưa tải được thông báo. Hãy thử tải lại.',
  );
  if (!Array.isArray(response.items) || typeof response.open_count !== 'number')
    throw new Error('Dữ liệu thông báo không hợp lệ.');
  return response;
}

export async function acknowledgeAlert(alertId: number, token: string) {
  const { item } = await request<{ item: FarmAlert }>(
    `/alerts/${alertId}/acknowledge`,
    { method: 'POST', body: JSON.stringify({}) },
    token,
    15000,
    'Chưa xác nhận được trạng thái đã đọc. Hãy tải lại thông báo.',
  );
  return item;
}
