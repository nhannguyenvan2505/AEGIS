export interface AlertRow {
  id: number; alert_type: string; severity: string; title: string; message: string; status: 'open' | 'acknowledged' | 'resolved';
  generated_at: string; plot_name: string; owner_email: string; owner_name?: string | null;
}

export type NotificationCategory = 'alert' | 'system' | 'maintenance' | 'advisory' | 'announcement';

export interface NotificationRow {
  id: number; channel: 'in_app' | 'push'; category: NotificationCategory; title: string; message: string;
  delivery_status: 'pending' | 'sent' | 'failed'; is_read: boolean; sent_at: string | null; read_at: string | null; created_at: string;
  broadcast_id: string | null; last_error: string | null; user_email: string; user_name: string | null; created_by_email: string | null;
}

export interface Broadcast {
  id: string; title: string; message: string; category: Exclude<NotificationCategory, 'alert'>; scope: 'all' | 'farms';
  farm_ids: string[] | string | null; recipient_count: number; push_count: number; read_count: number; created_at: string;
  parent_broadcast_id: string | null; parent_title: string | null; created_by_email: string | null;
}

export const CATEGORY_LABEL: Record<NotificationCategory, string> = {
  alert: 'Cảnh báo', system: 'Cập nhật hệ thống', maintenance: 'Bảo trì', advisory: 'Khuyến cáo', announcement: 'Thông báo chung',
};
/** Loại admin được soạn (loại `alert` chỉ do hệ thống sinh ra từ cảnh báo). */
export const COMPOSE_CATEGORIES = (Object.keys(CATEGORY_LABEL) as NotificationCategory[]).filter((c) => c !== 'alert')
  .map((value) => ({ value, label: CATEGORY_LABEL[value] }));
export const CATEGORY_OPTIONS = (Object.keys(CATEGORY_LABEL) as NotificationCategory[]).map((value) => ({ value, label: CATEGORY_LABEL[value] }));
