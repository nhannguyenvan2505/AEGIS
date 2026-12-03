import { request } from '../../services/api';

export type AdminCategory = 'alert' | 'system' | 'maintenance' | 'advisory' | 'announcement';
export type AdminMessage = {
  id: number;
  category: AdminCategory;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
  read_at: string | null;
};

export const CATEGORY_LABEL: Record<AdminCategory, string> = {
  alert: 'Cảnh báo', system: 'Hệ thống', maintenance: 'Bảo trì', advisory: 'Khuyến nghị', announcement: 'Thông báo chung',
};

type Inbox = { items: AdminMessage[]; unread_count: number };

/** Thông báo do quản trị viên gửi (hộp thư in-app). Backend chỉ trả các dòng của chính người dùng. */
export async function adminMessages(token: string): Promise<Inbox> {
  const r = await request<Inbox>('/notifications?page=1&page_size=50', {}, token, 15000, 'Chưa tải được thông báo từ quản trị.');
  if (!Array.isArray(r.items) || r.items.some(i => !i || typeof i.id !== 'number' || typeof i.title !== 'string' ||
      typeof i.message !== 'string' || !Number.isFinite(Date.parse(i.created_at)))) {
    throw new Error('Dữ liệu thông báo không hợp lệ.');
  }
  return r;
}

export async function markAdminMessageRead(id: number, token: string) {
  const { item } = await request<{ item: AdminMessage }>(`/notifications/${id}/read`, { method: 'POST' }, token, 15000,
    'Chưa đánh dấu đã đọc được.');
  return item;
}

export async function markAllAdminMessagesRead(token: string) {
  await request<{ success: boolean }>('/notifications/read-all', { method: 'POST' }, token, 15000, 'Chưa đánh dấu đã đọc được.');
}
