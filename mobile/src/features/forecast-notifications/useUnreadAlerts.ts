import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { adminMessages } from './adminClient';
import { farmAlerts } from './client';

const REFRESH_MS = 30 * 1000;

/** Whether the signed-in farmer has unread alerts; checked on focus and every 30 seconds. */
export function useUnreadAlerts(token?: string) {
  const [state, setState] = useState<{ token: string; unread: boolean }>();
  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      let active = true;
      const check = () =>
        Promise.all([
          farmAlerts(token),
          // Thông báo quản trị chưa đọc cũng bật chấm; lỗi riêng phần này không làm mất chấm cảnh báo.
          adminMessages(token).then(inbox => inbox.unread_count, () => 0),
        ])
          .then(([list, adminUnread]) => {
            if (active) setState({ token, unread: list.open_count > 0 || adminUnread > 0 });
          })
          // The badge is optional; the notifications screen reports load errors.
          .catch(() => {});
      void check();
      const timer = setInterval(() => void check(), REFRESH_MS);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [token]),
  );
  return !!token && state?.token === token && state.unread;
}
