import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './load-followup-test.mjs';

const { seasonProgress, displayDay } = await import(
  await moduleUrl(new URL('../src/features/farms/seasonProgress.ts', import.meta.url))
);
const season = { start_date: '2026-11-06', end_date: '2027-02-03' };

test('season progress counts both end days and clamps outside the season', () => {
  assert.deepEqual(seasonProgress(season, '2026-11-30'), {
    state: 'active',
    label: 'Đang canh tác · Ngày 25/90',
    ratio: 25 / 90,
  });
  assert.equal(seasonProgress(season, '2027-02-03').ratio, 1);
  assert.deepEqual(seasonProgress(season, '2027-02-04'), {
    state: 'ended',
    label: 'Đã kết thúc · 90 ngày',
    ratio: 1,
  });
  assert.deepEqual(seasonProgress(season, '2026-11-04'), {
    state: 'upcoming',
    label: 'Sắp bắt đầu · còn 2 ngày',
    ratio: 0,
  });
});

test('season progress never invents a length without a usable end date', () => {
  for (const end_date of [null, '2026-01-01', 'bad']) {
    assert.deepEqual(seasonProgress({ start_date: '2026-11-06', end_date }, '2026-11-30'), {
      state: 'active',
      label: 'Đang canh tác · Ngày 25',
      ratio: null,
    });
  }
  assert.equal(seasonProgress({ start_date: '', end_date: null }, '2026-11-30').state, 'unknown');
  assert.equal(displayDay('2026-11-06'), '06/11/2026');
});

test('the server status wins over the planned dates', () => {
  const label = (extra, today) => seasonProgress({ ...season, ...extra }, today).label;
  assert.equal(label({ status: 'active' }, '2027-03-01'), 'Quá ngày dự kiến · Chưa kết thúc');
  assert.equal(
    label({ status: 'completed', actual_end_date: '2026-11-30' }, '2026-11-30'),
    'Đã kết thúc · 25 ngày',
  );
  assert.equal(label({ status: 'cancelled' }, '2026-11-01'), 'Đã hủy');
});
