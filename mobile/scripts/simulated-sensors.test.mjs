import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './load-followup-test.mjs';

const {
  createSimulatedSensors,
  resolveConfiguredPlotSensors,
  SOIL_PH_RANGE,
  RAINFALL_RANGE,
} = await import(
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

test('resolveConfiguredPlotSensors only exposes soil_ph and rainfall configured for that exact plot', () => {
  const otherPlotDevices = [
    {
      id: 'd-ph-1',
      device_uid: 'PH-01',
      device_code: 'PH-01',
      device_name: 'Cảm biến pH ruộng 1',
      plot_id: 'plot-1',
      sensor_type: 'soil_ph',
      status: 'online',
      source: 'synthetic',
      is_simulated: true,
      online: true,
      last_value: 6.3,
      observed_at: '2026-12-15T10:00:00Z',
    },
    {
      id: 'd-rain-1',
      device_uid: 'RAIN-01',
      device_code: 'RAIN-01',
      device_name: 'Cảm biến mưa ruộng 1',
      plot_id: 'plot-1',
      sensor_type: 'rainfall',
      status: 'online',
      source: 'synthetic',
      is_simulated: true,
      online: true,
      last_value: 4.8,
      observed_at: '2026-12-15T10:00:00Z',
    },
  ];

  // Unconfigured plot must not show pH or rainfall from another plot or fallback
  const unconfigured = resolveConfiguredPlotSensors('plot-2', otherPlotDevices);
  assert.equal(unconfigured.devices.length, 0);
  assert.equal(unconfigured.soilPhDevice, undefined);
  assert.equal(unconfigured.rainfallDevice, undefined);
  assert.equal(unconfigured.soilPh, null);
  assert.equal(unconfigured.rainfall, null);

  // Configured plot receives only its own active devices
  const configured = resolveConfiguredPlotSensors('plot-1', [
    ...otherPlotDevices,
    {
      ...otherPlotDevices[0],
      id: 'd-inactive',
      plot_id: 'plot-2',
      status: 'inactive',
    },
  ]);
  assert.equal(configured.devices.length, 2);
  assert.equal(configured.soilPh, 6.3);
  assert.equal(configured.rainfall, 4.8);

  // Inactive device on plot-2 must remain hidden
  const inactivePlot = resolveConfiguredPlotSensors('plot-2', [
    {
      ...otherPlotDevices[0],
      id: 'd-inactive',
      plot_id: 'plot-2',
      status: 'inactive',
    },
  ]);
  assert.equal(inactivePlot.soilPhDevice, undefined);
  assert.equal(inactivePlot.soilPh, null);
});
