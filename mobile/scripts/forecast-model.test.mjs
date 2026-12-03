import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl, apiModule } from './load-followup-test.mjs';

const { loadModelForecast, modelForecastSummary, MODEL_FORECAST_NOTE, MODEL_FORECAST_TITLE } =
  await import(
    await moduleUrl(new URL('../src/features/prediction/modelForecast.ts', import.meta.url))
  );

const plot = { id: 'plot', farm_id: 'farm', name: 'An Bình 1', area_ha: 1.2 };
const season = { id: 'season', plot_id: 'plot', name: 'Đông xuân', start_date: '2026-11-01' };
const field = {
  plot,
  season,
  source: { revision: 1 },
  forecast: {
    status: 'forecast_ready',
    score: 0.8123,
    predicted_event: 1,
    horizon_hours: 72,
    target_window_end: '2026-11-12T00:00:00Z',
    model_version: 'fm02-fixture',
    reasons: [],
  },
};

async function server(handler, run) {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.EXPO_PUBLIC_API_URL;
  const paths = [];
  try {
    process.env.EXPO_PUBLIC_API_URL = 'http://forecast-model.test/api';
    globalThis.fetch = async url => {
      const path = new URL(url).pathname.replace('/api', '');
      paths.push(path);
      return handler(path);
    };
    await run();
    return paths;
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = originalUrl;
  }
}

test('a backend without the forecast service is asked nothing more and shows nothing', async () => {
  for (const response of [
    () => Response.json({ mode: 'core', forecast: { api_available: false } }),
    () => Response.json({ error: { code: 'not_found' } }, { status: 404 }),
  ]) {
    const paths = await server(response, async () => {
      assert.equal(await loadModelForecast('token', plot, season), null);
    });
    assert.deepEqual(paths, ['/mobile/capabilities']);
  }
});

test('a failed capability check is reported, not mistaken for a missing service', async () => {
  await server(
    () => Response.json({ error: { code: 'unauthorized' } }, { status: 401 }),
    async () => {
      await assert.rejects(
        loadModelForecast('token', plot, season),
        error => error instanceof apiModule.ApiError && error.status === 401,
      );
    },
  );
});

test('with the forecast service, the season data is read and nothing is written', async () => {
  const paths = await server(
    path => {
      if (path === '/mobile/capabilities')
        return Response.json({ forecast: { api_available: true } });
      if (path.endsWith('/forecasts'))
        return Response.json({ items: [], pagination: { page: 1, has_next: false } });
      return Response.json({ item: null });
    },
    async () => {
      const detail = await loadModelForecast('token', plot, season);
      assert.equal(detail.field.source, null);
      assert.equal(
        modelForecastSummary(detail.field).title,
        'Mùa vụ chưa có dữ liệu mô phỏng để dự báo',
      );
    },
  );
  assert.ok(paths.includes('/farm/seasons/season/forecast-source'));
  assert.ok(paths.includes('/farm/seasons/season/forecasts'));
});

test('a score is shown as an uncalibrated model score with a decision-support notice', () => {
  const summary = modelForecastSummary(field);
  assert.equal(summary.title, 'Nguy cơ đạo ôn lá cao');
  assert.equal(summary.tone, 'high');
  assert.match(summary.lines[0], /^Điểm mô hình 0,812 · chưa hiệu chuẩn/);
  assert.match(summary.lines[1], /^Dự báo 72 giờ, đến .*giờ mô phỏng/);
  assert.equal(summary.lines[2], 'Phiên bản model: fm02-fixture');
  assert.ok(!summary.lines.join(' ').includes('%'));
  assert.match(MODEL_FORECAST_NOTE, /Chỉ hỗ trợ quyết định, chưa xác nhận/);
  assert.match(MODEL_FORECAST_TITLE, /dữ liệu mô phỏng/);
});

test('missing data never produces a score or a risk level', () => {
  const insufficient = modelForecastSummary({
    ...field,
    forecast: {
      ...field.forecast,
      status: 'insufficient_data',
      score: null,
      predicted_event: null,
      reasons: [{ code: 'incomplete_hourly_coverage', variable: 'leaf_wet', missing_hours: 4 }],
    },
  });
  assert.deepEqual(insufficient, {
    title: 'Chưa đủ dữ liệu để dự báo',
    tone: 'pending',
    lines: ['Thiếu 4 giờ dữ liệu trạng thái ướt lá.'],
  });
  for (const missing of [
    { ...field, season: null },
    { ...field, source: null },
    { ...field, forecast: null },
    { ...field, error: 'Chưa tải được dự báo đã lưu.' },
  ]) {
    const summary = modelForecastSummary(missing);
    assert.equal(summary.tone, 'pending');
    assert.ok(!summary.lines.join(' ').includes('Điểm mô hình'));
  }
});
