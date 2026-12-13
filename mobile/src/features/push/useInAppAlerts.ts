import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { farmAlerts, type FarmAlert } from '../forecast-notifications/client';

const POLL_MS = 20 * 1000;
const MAX_BANNERS = 3;

async function allowed() {
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Cảnh báo ruộng',
      importance: Notifications.AndroidImportance.HIGH,
    });
  const { status } = await Notifications.getPermissionsAsync();
  if (status === 'granted') return true;
  return (await Notifications.requestPermissionsAsync()).status === 'granted';
}

function show(alert: FarmAlert) {
  return Notifications.scheduleNotificationAsync({
    content: {
      title: alert.title,
      body: `${alert.plot_name}: ${alert.message}`,
      data: { alert_id: alert.id },
    },
    trigger: null,
  });
}

/**
 * For builds without remote push: while the app is running, asks the Backend for new alerts and
 * shows each as a notification on this device. Alerts that already existed are not announced.
 */
export function useInAppAlerts(token?: string) {
  useEffect(() => {
    if (!token) return;
    let active = true;
    let busy = false;
    let newestSeen: number | undefined;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const { items } = await farmAlerts(token);
        if (!active) return;
        const since = newestSeen;
        newestSeen = items.reduce((max, alert) => Math.max(max, alert.id), since ?? 0);
        if (since === undefined) return;
        const fresh = items.filter(
          alert => alert.id > since && alert.status === 'open' && alert.severity !== 'info',
        );
        for (const alert of fresh.slice(0, MAX_BANNERS)) await show(alert);
      } catch {
        // The next round tries again; the notifications screen reports load errors.
      } finally {
        busy = false;
      }
    };
    void allowed()
      .catch(() => false)
      .then(() => check());
    const timer = setInterval(() => void check(), POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [token]);
}
