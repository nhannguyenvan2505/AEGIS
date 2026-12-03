/** Rules for Expo push registration, kept free of Expo modules so they can be tested. */
export type PushPlatform = 'android' | 'ios';
export type PushSetup =
  | { ok: true; projectId: string; platform: PushPlatform }
  | { ok: false; reason: 'unsupported_platform' | 'simulator' | 'expo_go_android' | 'no_project' };

export const EXPO_PUSH_TOKEN = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{1,200}\]$/;

/** Whether this build can receive remote push, and with which Expo project. */
export function pushSetup(input: {
  os: string;
  isDevice: boolean;
  executionEnvironment?: string;
  projectId?: unknown;
}): PushSetup {
  if (input.os !== 'android' && input.os !== 'ios')
    return { ok: false, reason: 'unsupported_platform' };
  if (!input.isDevice) return { ok: false, reason: 'simulator' };
  // Expo Go dropped remote push on Android (SDK 53); a development or release build is needed.
  if (input.os === 'android' && input.executionEnvironment === 'storeClient')
    return { ok: false, reason: 'expo_go_android' };
  if (typeof input.projectId !== 'string' || !input.projectId.trim())
    return { ok: false, reason: 'no_project' };
  return { ok: true, projectId: input.projectId.trim(), platform: input.os };
}

/** The alert a tapped push points to; the backend sends `data = {alert_id, plot_id}`. */
export function alertIdFrom(data: unknown): number | null {
  if (!data || typeof data !== 'object') return null;
  const value = (data as { alert_id?: unknown }).alert_id;
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
}

export type PushApi = {
  register: (accessToken: string, pushToken: string, platform: PushPlatform) => Promise<void>;
  remove: (accessToken: string, pushToken: string) => Promise<void>;
};

/**
 * Remembers which session registered this device, so signing out can release it
 * with that session's token before the token is revoked.
 */
export function createPushRegistry(api: PushApi) {
  let current: { accessToken: string; pushToken: string } | null = null;
  async function register(accessToken: string, pushToken: string, platform: PushPlatform) {
    if (!EXPO_PUSH_TOKEN.test(pushToken)) throw new Error('Expo push token không hợp lệ.');
    if (current?.accessToken === accessToken && current.pushToken === pushToken) return;
    await api.register(accessToken, pushToken, platform);
    current = { accessToken, pushToken };
  }
  async function release(accessToken: string) {
    if (!current || current.accessToken !== accessToken) return;
    const departing = current;
    current = null;
    await api.remove(accessToken, departing.pushToken);
  }
  return { register, release, registered: () => current?.pushToken ?? null };
}
