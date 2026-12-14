import { useEffect } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useAuth } from '../../state/AuthContext';
import { pushRegistry } from './pushClient';
import { alertIdFrom, pushSetup } from './pushModel';
import { useInAppAlerts } from './useInAppAlerts';

// Alerts that arrive while the app is open still show as a banner.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function remotePush() {
  return pushSetup({
    os: Platform.OS,
    isDevice: Device.isDevice,
    executionEnvironment: Constants.executionEnvironment,
    projectId: Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId,
  });
}

async function registerDevice(accessToken: string) {
  const setup = remotePush();
  if (!setup.ok) {
    if (__DEV__) console.info('Push không bật:', setup.reason);
    return;
  }
  if (Platform.OS === 'android')
    // Expo sends to the 'default' channel when a message names none.
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Cảnh báo ruộng',
      importance: Notifications.AndroidImportance.HIGH,
    });
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId: setup.projectId });
  await pushRegistry.register(accessToken, data, setup.platform);
}

/** Registers this device for the signed-in farmer and opens the alert on a tapped push. */
export function PushNotifications() {
  const { session } = useAuth();
  const accessToken = session?.access_token;
  const response = Notifications.useLastNotificationResponse();
  // With remote push working the server sends these itself; announcing them here too would double them.
  useInAppAlerts(remotePush().ok ? undefined : accessToken);

  useEffect(() => {
    if (!accessToken) return;
    // Without push the app still works; alerts stay in the in-app list.
    registerDevice(accessToken).catch(reason => {
      if (__DEV__) console.info('Chưa đăng ký được thông báo đẩy:', reason);
    });
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken || !response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const alertId = alertIdFrom(response.notification.request.content.data);
    if (alertId === null) return;
    // A tapped push opens that alert's own page; Back returns to the inbox.
    router.push('/notifications');
    router.push({ pathname: '/notifications/[alertId]', params: { alertId: String(alertId) } });
    void Notifications.clearLastNotificationResponseAsync().catch(() => {});
  }, [accessToken, response]);

  return null;
}
