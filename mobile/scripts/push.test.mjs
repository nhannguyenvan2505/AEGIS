import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './load-followup-test.mjs';

const { pushSetup, alertIdFrom, createPushRegistry, EXPO_PUSH_TOKEN } = await import(
  await moduleUrl(new URL('../src/features/push/pushModel.ts', import.meta.url))
);

const device = {
  os: 'android',
  isDevice: true,
  executionEnvironment: 'bare',
  projectId: 'abc-123',
};
const token = 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]';

test('push needs a real phone, a build other than Android Expo Go, and an Expo project', () => {
  assert.deepEqual(pushSetup(device), { ok: true, projectId: 'abc-123', platform: 'android' });
  assert.deepEqual(pushSetup({ ...device, os: 'ios', executionEnvironment: 'storeClient' }), {
    ok: true,
    projectId: 'abc-123',
    platform: 'ios',
  });
  assert.equal(pushSetup({ ...device, os: 'web' }).reason, 'unsupported_platform');
  assert.equal(pushSetup({ ...device, isDevice: false }).reason, 'simulator');
  assert.equal(
    pushSetup({ ...device, executionEnvironment: 'storeClient' }).reason,
    'expo_go_android',
  );
  assert.equal(pushSetup({ ...device, projectId: undefined }).reason, 'no_project');
  assert.equal(pushSetup({ ...device, projectId: '  ' }).reason, 'no_project');
});

test('a tapped push opens alerts only when it names a real alert id', () => {
  assert.equal(alertIdFrom({ alert_id: 42, plot_id: 'p1' }), 42);
  assert.equal(alertIdFrom({ alert_id: '42' }), 42);
  for (const data of [
    null,
    undefined,
    'x',
    {},
    { alert_id: 0 },
    { alert_id: -3 },
    { alert_id: '4a' },
    { alert_id: 1.5 },
  ])
    assert.equal(alertIdFrom(data), null);
});

test('the Expo token shape is checked before anything is sent', () => {
  assert.ok(EXPO_PUSH_TOKEN.test(token));
  assert.ok(EXPO_PUSH_TOKEN.test('ExpoPushToken[abc_DEF-1]'));
  assert.ok(!EXPO_PUSH_TOKEN.test('fcm:abc'));
  assert.ok(!EXPO_PUSH_TOKEN.test('ExponentPushToken[]'));
});

function fakeApi() {
  const calls = [];
  return {
    calls,
    register: async (...args) => {
      calls.push(['register', ...args]);
    },
    remove: async (...args) => {
      calls.push(['remove', ...args]);
    },
  };
}

test('one session registers the device once and releases it with its own token', async () => {
  const api = fakeApi();
  const registry = createPushRegistry(api);
  await registry.register('session-a', token, 'android');
  await registry.register('session-a', token, 'android');
  assert.equal(registry.registered(), token);
  await registry.release('session-b');
  assert.equal(registry.registered(), token, 'another session cannot release this device');
  await registry.release('session-a');
  assert.equal(registry.registered(), null);
  await registry.release('session-a');
  assert.deepEqual(api.calls, [
    ['register', 'session-a', token, 'android'],
    ['remove', 'session-a', token],
  ]);
});

test('a malformed token or a failed upload leaves nothing registered', async () => {
  const api = fakeApi();
  const registry = createPushRegistry(api);
  await assert.rejects(registry.register('session-a', 'not-a-token', 'android'));
  const failing = createPushRegistry({
    register: async () => {
      throw new Error('offline');
    },
    remove: async () => {},
  });
  await assert.rejects(failing.register('session-a', token, 'android'), /offline/);
  assert.equal(failing.registered(), null);
  assert.deepEqual(api.calls, []);
});

test('a new sign-in registers again under the new session', async () => {
  const api = fakeApi();
  const registry = createPushRegistry(api);
  await registry.register('session-a', token, 'android');
  await registry.release('session-a');
  await registry.register('session-b', token, 'android');
  assert.deepEqual(
    api.calls.map(call => call.slice(0, 2)),
    [
      ['register', 'session-a'],
      ['remove', 'session-a'],
      ['register', 'session-b'],
    ],
  );
});
