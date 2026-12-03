import { request } from '../../services/api';
import { createPushRegistry, type PushPlatform } from './pushModel';

// Short: releasing runs while the farmer waits to sign out.
const TIMEOUT_MS = 5000;

function send(method: 'POST' | 'DELETE', accessToken: string, body: object) {
  return request<unknown>(
    '/api/notifications/push-tokens',
    { method, body: JSON.stringify(body) },
    accessToken,
    TIMEOUT_MS,
    'Hết thời gian chờ khi cập nhật thông báo đẩy.',
  );
}

export const pushRegistry = createPushRegistry({
  register: async (accessToken: string, token: string, platform: PushPlatform) => {
    await send('POST', accessToken, { token, platform });
  },
  remove: async (accessToken: string, token: string) => {
    await send('DELETE', accessToken, { token });
  },
});
