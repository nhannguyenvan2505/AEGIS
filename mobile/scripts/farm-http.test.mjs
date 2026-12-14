import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

async function moduleText(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  return ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
}
const apiUrl =
  'data:text/javascript;base64,' +
  Buffer.from(await moduleText('../src/services/api.ts')).toString('base64');
const api = await import(apiUrl);
const source = (await moduleText('../src/features/farms/client.ts')).replace(
  "'../../services/api'",
  JSON.stringify(apiUrl),
);
const { farmClient, searchText, validDay, tasks, filterTasks } = await import(
  'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
);

test('filter tasks by status and inclusive local calendar dates', () => {
  const items = [false, true, false, true].map((done, i) => ({ done, due_date: '2026-12-1' + i }));
  const today = new Date(2026, 11, 12);
  assert.deepEqual(
    filterTasks(items, 'all', new Date(2026, 11, 11), today, today),
    items.slice(1, 3),
  );
  assert.deepEqual(filterTasks(items, 'open', null, null, today), [items[0], items[2]]);
  assert.deepEqual(filterTasks(items, 'late', null, null, today), [items[0]]);
  assert.deepEqual(filterTasks(items, 'done', null, null, today), [items[3], items[1]]);
  assert.deepEqual(filterTasks(items, 'open', today, today, today), [items[2]]);
  assert.deepEqual(filterTasks(items, 'done', today, today, today), []);
});

test('personal tasks without a farm: calendar date, owner, check and uncheck', async () => {
  assert.ok(process.env.EXPO_PUBLIC_API_URL, 'Run through backend/checks/mobile_http.py');
  const email = `tasks-${Date.now()}@example.test`;
  const password = 'Task-mobile-test-123';
  await api.register(email, password);
  const { access_token: token } = await api.login(email, password);
  assert.deepEqual(await tasks.list(token), []);
  const { item } = await tasks.create(token, 'Tưới ruộng', new Date(2028, 1, 29));
  assert.equal(item.due_date, '2028-02-29');
  assert.equal(item.done, false);
  const { access_token: otherSession } = await api.login(email, password);
  for (const done of [true, false]) {
    await tasks.setDone(token, item.id, done);
    assert.deepEqual(await tasks.list(otherSession), [{ ...item, done }]);
  }
  await tasks.setDone(token, item.id, true);
  await tasks.edit(token, item.id, 'Kiểm tra lá', new Date(2028, 2, 1));
  assert.deepEqual(await tasks.list(otherSession), [
    { ...item, description: 'Kiểm tra lá', due_date: '2028-03-01', done: true },
  ]);
  await tasks.remove(otherSession, item.id);
  assert.deepEqual(await tasks.list(token), []);
});

test('Vietnamese search and calendar validation', () => {
  assert.equal(searchText('  Nông trại Đông Bình  '), 'nong trai dong binh');
  assert.equal(validDay('2024-02-29'), true);
  for (const date of [
    '2026-02-29',
    '2026-02-30',
    '2026-13-01',
    '2026-1-01',
    '0000-01-01',
    'not-a-date',
  ])
    assert.equal(validDay(date), false, date);
});

test('mobile farm -> plot -> season client against isolated Flask HTTP', async () => {
  assert.ok(process.env.EXPO_PUBLIC_API_URL, 'Run through backend/checks/mobile_http.py');
  const password = 'Farm-mobile-test-123';
  const email = `farm-mobile-${Date.now()}@example.test`;
  await api.register(email, password);
  const { access_token: token } = await api.login(email, password);
  const values = {
    name: 'An Bình',
    address: 'Bình Thủy, Cần Thơ',
    manager: 'Nguyễn Văn Minh',
    notes: 'Kiểm tra mực nước.\nTheo dõi buổi sáng.',
  };
  const farm = (await farmClient.save(token, values)).item;
  assert.equal((await farmClient.farms(token)).length, 1);
  const updated = (await farmClient.save(token, { ...values, name: 'An Bình mới' }, farm)).item;
  assert.equal(updated.version, 2);
  assert.equal(updated.notes, values.notes);
  await assert.rejects(farmClient.save(token, values, farm), error => error.status === 409);
  const plot = (
    await farmClient.createPlot(token, farm.id, {
      name: 'Ruộng Đông',
      location_text: 'Cạnh kênh',
      area_ha: 1.5,
    })
  ).item;
  assert.equal(plot.farm_id, farm.id);
  assert.equal((await farmClient.plots(token, farm.id))[0].area_ha, 1.5);
  const season = (
    await farmClient.createSeason(token, plot.id, { name: 'Đông xuân', start_date: '2026-11-01' })
  ).item;
  assert.equal((await farmClient.seasons(token, plot.id))[0].id, season.id);
  const next = { name: 'Vụ Hè Thu', start_date: '2027-04-01' };
  await assert.rejects(
    farmClient.createSeason(token, plot.id, next),
    error => error.status === 409 && error.code === 'season_still_open',
  );
  const edited = await farmClient.updateSeason(token, season.id, {
    name: 'Vụ Mùa',
    start_date: '2026-10-01',
  });
  assert.equal(edited.item.name, 'Vụ Mùa');
  await assert.rejects(
    farmClient.removeSeason(token, season.id),
    error => error.status === 409 && error.code === 'season_still_open',
  );
  assert.equal((await farmClient.endSeason(token, season.id)).item.status === 'active', false);
  await assert.rejects(
    farmClient.updateSeason(token, season.id, next),
    error => error.code === 'season_ended_readonly',
  );
  await farmClient.removeSeason(token, season.id);
  assert.equal((await farmClient.seasons(token, plot.id)).length, 0);
  assert.equal((await farmClient.createSeason(token, plot.id, next)).item.status, 'active');
  assert.equal((await farmClient.farms(token))[0].plot_count, 1);
  await assert.rejects(
    farmClient.remove(token, updated),
    error => error.status === 409 && error.code === 'farm_not_empty',
  );
  const empty = (await farmClient.save(token, { ...values, name: 'Nông trại trống' })).item;
  await farmClient.remove(token, empty);
  assert.equal((await farmClient.farms(token)).length, 1);
  await api.logout(token);
});
