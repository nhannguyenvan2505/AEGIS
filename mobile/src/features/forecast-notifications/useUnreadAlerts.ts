import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { farmAlerts } from './client';

const REFRESH_MS = 60 * 1000;

/** Whether the signed-in farmer has unread alerts; checked on focus and once a minute. */
export function useUnreadAlerts(token?: string) {
  const [state, setState] = useState<{ token: string; unread: boolean }>();
  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      let active = true;
      const check = () =>
        farmAlerts(token)
          .then(list => {
            if (active) setState({ token, unread: list.open_count > 0 });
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
