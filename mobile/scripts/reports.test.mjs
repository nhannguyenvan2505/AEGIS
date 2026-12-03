import assert from 'node:assert/strict';
import test from 'node:test';
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { unzipSync, strFromU8 } from 'fflate';
import { moduleUrl } from './load-followup-test.mjs';

const modelUrl = await moduleUrl(
  new URL('../src/features/reports/reportModel.ts', import.meta.url),
);
const model = await import(modelUrl);
const { reportDataSource } = await import(
  await moduleUrl(new URL('../src/features/reports/reportData.ts', import.meta.url))
);
const source = await readFile(
  new URL('../src/features/reports/reportDocument.ts', import.meta.url),
  'utf8',
);
let documentCode = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
documentCode = documentCode
  .replace(/from ['"]fflate['"]/g, `from '${import.meta.resolve('fflate')}'`)
  .replace(/from ['"].\/reportModel['"]/g, `from '${modelUrl}'`);
const { renderReportHtml, buildReportWorkbook, reportFileName } = await import(
  'data:text/javascript;base64,' + Buffer.from(documentCode).toString('base64')
);

const input = {
  farm: { id: 'farm-a', name: 'Nông trại A' },
  plot: { id: 'plot-a', farm_id: 'farm-a', name: 'An Bình 1', area_ha: 1.2 },
  range: { start: '2026-11-07', end: '2026-11-10' },
};

const stat = (average, minimum, maximum) => ({ average, minimum, maximum });
function serverReport(changes = {}) {
  return {
    farm: { id: 'farm-a', name: 'Nông trại A' },
    plot: { id: 'plot-a', name: 'An Bình 1', area_ha: 1.2 },
    period: { from: '2026-11-07', to: '2026-11-10', utc_offset: '+07:00' },
    generated_at: '2026-11-10T02:00:00+00:00',
    environment: {
      days: [
        {
          day: '2026-11-08',
          readings: 3,
          temperature: stat(26, 24, 28),
          humidity: stat(90, 85, 96),
        },
        {
          day: '2026-11-10',
          readings: 1,
          temperature: stat(30, 30, 30),
          humidity: stat(70, 70, 70),
        },
      ],
      total_readings: 4,
      sources: [{ source: 'esp32_mqtt', readings: 4 }],
      devices: ['ESP32-ABC'],
      latest_observed_at: '2026-11-10T01:30:00+00:00',
      leaf_wetness: null,
    },
    alerts: {
      total: 1,
      unread: 1,
      items: [
        {
          id: 7,
          alert_type: 'environment_anomaly',
          severity: 'high',
          title: 'Điều kiện thuận lợi cho đạo ôn',
          status: 'open',
          generated_at: '2026-11-08T03:00:00+00:00',
        },
      ],
    },
    diagnoses: {
      scope: 'account',
      total: 3,
      suspected: 2,
      uncertain: 1,
      no_sign: 0,
      models: [{ model_version: 'yolo-v4', model_sha256: 'ab12'.repeat(16), analyses: 3 }],
    },
    forecast: null,
    ...changes,
  };
}
const emptyReport = () =>
  serverReport({
    environment: {
      days: [],
      total_readings: 0,
      sources: [],
      devices: [],
      latest_observed_at: null,
      leaf_wetness: null,
    },
    alerts: { total: 0, unread: 0, items: [] },
    diagnoses: { scope: 'account', total: 0, suspected: 0, uncertain: 0, no_sign: 0, models: [] },
  });
const reportOf = (server = serverReport()) => model.toReportData(server, input);

test('report dates validate calendar boundaries, UTC+7, ordering and bounded periods', () => {
  const now = Date.parse('2026-11-10T01:00:00Z');
  assert.equal(model.reportDay(Date.parse('2026-11-09T17:00:00Z')), '2026-11-10');
  assert.equal(model.parseReportDay('10/11/2026'), '2026-11-10');
  assert.equal(model.parseReportDay('29/02/2024'), '2024-02-29');
  for (const day of ['29/02/2026', '31/11/2026', '00/11/2026', 'bad'])
    assert.equal(model.parseReportDay(day), null);
  assert.equal(model.validateReportRange(input.range, now), '');
  for (const range of [
    { start: '2026-11-11', end: '2026-11-10' },
    { start: '2026-11-07', end: '2026-11-11' },
    { start: '2026-01-01', end: '2026-11-10' },
  ])
    assert.ok(model.validateReportRange(range, now));
});

test('the report is requested for the chosen plot and period with the signed-in token', async t => {
  const calls = [];
  const previous = process.env.EXPO_PUBLIC_API_URL;
  process.env.EXPO_PUBLIC_API_URL = 'http://backend.test/api';
  t.after(() => {
    process.env.EXPO_PUBLIC_API_URL = previous;
    if (previous === undefined) delete process.env.EXPO_PUBLIC_API_URL;
  });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.headers.get('Authorization')]);
    return new Response(JSON.stringify({ success: true, report: serverReport() }), { status: 200 });
  });
  const report = await reportDataSource.load(input, 'token-1');
  assert.deepEqual(calls, [
    [
      'http://backend.test/api/farm/plots/plot-a/report?from=2026-11-07&to=2026-11-10',
      'Bearer token-1',
    ],
  ]);
  assert.equal(report.key, model.reportKey(input));
  assert.equal(report.environment.total_readings, 4);
  await assert.rejects(reportDataSource.load(input), /Đăng nhập/);
});

test('a response for another plot or period, or with a wrong shape, is refused', () => {
  for (const wrong of [
    serverReport({ plot: { id: 'plot-b', name: 'Khác', area_ha: null } }),
    serverReport({ period: { from: '2026-11-01', to: '2026-11-10', utc_offset: '+07:00' } }),
    serverReport({ environment: undefined }),
    serverReport({ diagnoses: undefined }),
  ])
    assert.throws(() => model.toReportData(wrong, input), /không/);
});

test('period statistics weight each day by its readings and keep the real extremes', () => {
  const { days } = reportOf().environment;
  assert.deepEqual(model.reportStats(days, 'temperature'), {
    average: 27,
    maximum: 30,
    minimum: 24,
    days: 2,
  });
  assert.equal(model.reportStats([], 'humidity'), null);
  assert.deepEqual(
    model.reportMetrics.map(metric => metric.key),
    ['temperature', 'humidity'],
  );
});

test('the PDF states the data source and model version and never invents missing data', () => {
  const html = renderReportHtml(reportOf());
  assert.equal((html.match(/<section class="page">/g) ?? []).length, 2);
  for (const text of [
    'An Bình 1',
    'Nông trại A',
    'Thiết bị gửi qua MQTT',
    'ESP32-ABC',
    'yolo-v4',
    'ab12ab12ab12',
    'cả tài khoản',
    'độ ướt lá',
    'chưa lưu dự báo',
    'Điều kiện thuận lợi cho đạo ôn',
  ])
    assert.ok(html.includes(text), text);
  for (const text of ['pH đất', 'Lượng mưa', 'minh họa']) assert.ok(!html.includes(text), text);
});

test('a plot without readings is still reportable when there are alerts or diagnoses', () => {
  assert.equal(model.reportHasData(reportOf(emptyReport())), false);
  assert.throws(() => renderReportHtml(reportOf(emptyReport())), /Chưa có dữ liệu/);
  assert.throws(() => buildReportWorkbook(reportOf(emptyReport())), /Chưa có dữ liệu/);
  const onlyDiagnoses = reportOf(
    serverReport({ environment: emptyReport().environment, alerts: null }),
  );
  assert.equal(model.reportHasData(onlyDiagnoses), true);
  const html = renderReportHtml(onlyDiagnoses);
  assert.ok(html.includes('Chưa có số đo'));
  assert.ok(html.includes('Chưa có dữ liệu cảnh báo'));
});

test('workbook sheets carry the same server figures', () => {
  const files = unzipSync(buildReportWorkbook(reportOf()));
  assert.equal(
    Object.keys(files).filter(name => /^xl\/worksheets\/sheet\d.xml$/.test(name)).length,
    5,
  );
  const all = Object.values(files)
    .map(bytes => strFromU8(bytes))
    .join('');
  for (const text of ['Nhiệt độ', '<v>26</v>', 'yolo-v4', 'ESP32-ABC'])
    assert.ok(all.includes(text));
});

test('exported field names are escaped literal text and filenames cannot escape the directory', () => {
  const plot = { ...input.plot, id: '../../plot', name: '=SUM(1,2)<script>alert(1)</script>&' };
  const report = model.toReportData(
    serverReport({ plot: { id: plot.id, name: plot.name, area_ha: 1 } }),
    { ...input, plot },
  );
  const html = renderReportHtml(report);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  const sheet = strFromU8(unzipSync(buildReportWorkbook(report))['xl/worksheets/sheet1.xml']);
  assert.ok(sheet.includes('=SUM(1,2)&lt;script&gt;'));
  assert.ok(!sheet.includes('<f>'));
  assert.ok(!reportFileName(report, 'xlsx').includes('/'));
  assert.ok(!reportFileName(report, 'pdf').includes('..'));
});

test('sampling and ranges stay compact', () => {
  const points = Array.from({ length: 30 }, (_, index) => index);
  const sampled = model.sampleReportPoints(points);
  assert.deepEqual([sampled.length, sampled[0], sampled.at(-1)], [7, 0, 29]);
  assert.deepEqual(model.sampleReportPoints(points, 1), [29]);
  assert.equal(model.reportShortRange(input.range), '07/11 – 10/11');
  assert.equal(
    model.reportShortRange({ start: '2025-12-30', end: '2026-01-02' }),
    '30/12/25 – 02/01/26',
  );
  assert.equal(model.reportRangeDays(input.range), 4);
});
