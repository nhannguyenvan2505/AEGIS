import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './load-followup-test.mjs';

const { createSimulatedSensors, SOIL_PH_RANGE, RAINFALL_RANGE } = await import(
  await moduleUrl(new URL('../src/features/dashboard/simulatedSensors.ts', import.meta.url))
);

test('simulated pH and rainfall stay in a plausible rice-field range', () => {
  const sensors = createSimulatedSensors();
  for (let plot = 0; plot < 20; plot += 1) {
    for (let tick = 0; tick < 200; tick += 1) {
      const { soilPh, rainfall } = sensors.get(`plot-${plot}`, `t${tick}`);
      assert.ok(soilPh >= SOIL_PH_RANGE.min && soilPh <= SOIL_PH_RANGE.max, `pH ${soilPh}`);
      assert.ok(rainfall >= RAINFALL_RANGE.min && rainfall <= RAINFALL_RANGE.max, `rain ${rainfall}`);
    }
  }
});

test('same plot and tick give the same value; a new tick drifts slightly', () => {
  const sensors = createSimulatedSensors();
  const first = sensors.get('a', 't1');
  assert.deepEqual(sensors.get('a', 't1'), first);
  const next = sensors.get('a', 't2');
  assert.ok(Math.abs(next.soilPh - first.soilPh) <= 0.2);
  assert.ok(Math.abs(next.rainfall - first.rainfall) <= 2.1);
});

test('values are random, not a fixed number', () => {
  const sensors = createSimulatedSensors();
  const seen = new Set();
  for (let i = 0; i < 30; i += 1) seen.add(sensors.get(`p${i}`, 't').soilPh);
  assert.ok(seen.size > 3);
});
