import { useCallback, useRef, useState } from 'react';
import { adminMessages, markAdminMessageRead, markAllAdminMessagesRead, type AdminMessage } from './adminClient';

/** Thông báo do quản trị viên gửi: tải, đánh dấu đã đọc từng cái hoặc tất cả. Lỗi trả về dạng chuỗi để màn hình hiển thị chung. */
export function useAdminMessages(token: string) {
  const [items, setItems] = useState<AdminMessage[]>();
  const [error, setError] = useState('');
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    try {
      const inbox = await adminMessages(token);
      if (id !== latest.current) return;
      setItems(inbox.items);
      setError('');
    } catch (reason) {
      if (id === latest.current) setError(reason instanceof Error ? reason.message : 'Chưa tải được thông báo từ quản trị.');
    }
  }, [token]);

  const markRead = useCallback(async (item: AdminMessage) => {
    if (item.is_read) return;
    try {
      const saved = await markAdminMessageRead(item.id, token);
      setItems(current => current?.map(i => (i.id === saved.id ? saved : i)));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa đánh dấu đã đọc được.');
    }
  }, [token]);

  const markAllRead = useCallback(async () => {
    try {
      await markAllAdminMessagesRead(token);
      setItems(current => current?.map(i => ({ ...i, is_read: true })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Chưa đánh dấu đã đọc được.');
    }
  }, [token]);

  return { items, error, reload, markRead, markAllRead };
}
