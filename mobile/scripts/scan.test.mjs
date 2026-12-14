import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const code = ts.transpileModule(
  await readFile(new URL('../src/features/diagnosis/scanHelpers.ts', import.meta.url), 'utf8'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } },
).outputText;
const { combineShots, summarizeDetections, validateScanImage, analysisImageSource, scanDate } =
  await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const cacheCode = ts.transpileModule(
  await readFile(
    new URL('../src/features/diagnosis/authenticatedImageCache.ts', import.meta.url),
    'utf8',
  ),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } },
).outputText;
const { cacheSlotKey, createAuthenticatedImageCache } = await import(
  'data:text/javascript;base64,' + Buffer.from(cacheCode).toString('base64')
);

test('scan rejects unsuitable uploads and accepts the existing API boundaries', () => {
  const image = {
    width: 4000,
    height: 4000,
    mimeType: 'image/jpeg',
    fileSize: 8 * 1024 * 1024,
    type: 'image',
  };
  assert.equal(validateScanImage(image), '');
  for (const change of [
    { width: 4001 },
    { height: 31 },
    { width: NaN },
    { type: 'video' },
    { mimeType: 'image/heic' },
    { mimeType: 'image/gif' },
    { fileSize: image.fileSize + 1 },
  ]) {
    assert.notEqual(validateScanImage({ ...image, ...change }), '', JSON.stringify(change));
  }
  assert.equal(validateScanImage({ width: 32, height: 32, mimeType: null, type: null }), '');
});

test('AI summary picks strongest real detection and retains separate disease groups', () => {
  const result = {
    detections: [
      { disease: 'rice_blast', confidence: 0.4 },
      { disease: 'brown_spot', confidence: 0.7 },
      { disease: 'rice_blast', confidence: 0.91 },
      { disease: 'new_model_label', confidence: 0.2 },
    ],
  };
  assert.deepEqual(summarizeDetections(result), [
    { name: 'Đạo ôn lá', confidence: 0.91, count: 2 },
    { name: 'Đốm nâu', confidence: 0.7, count: 1 },
    { name: 'new model label', confidence: 0.2, count: 1 },
  ]);
  assert.deepEqual(summarizeDetections({ detections: [] }), []);
  assert.equal(result.detections[0].confidence, 0.4);
});

test('a low-confidence label follows the strongest box of each disease', () => {
  const low = 'Low Confidence – Field Verification Required';
  const box = (disease, confidence, level) => ({
    disease,
    confidence,
    confidence_level: level,
    confidence_label: level === 'low' ? low : 'Khả năng cao',
  });
  const groups = summarizeDetections({
    detections: [
      box('rice_blast', 0.3, 'low'),
      box('rice_blast', 0.8, 'likely'),
      box('rice_blast', 0.4, 'low'),
      box('brown_spot', 0.2, 'low'),
      box('brown_spot', 0.45, 'low'),
      // The server's level wins over the number, so a configured threshold needs no app update.
      box('sheath_blight', 0.55, 'low'),
    ],
  });
  assert.deepEqual(
    groups.map(group => [group.name, group.confidence, group.lowLabel]),
    [
      ['Đạo ôn lá', 0.8, undefined],
      ['Khô vằn', 0.55, low],
      ['Đốm nâu', 0.45, low],
    ],
  );
});

test('history images keep authentication on configured API and encode the resource ID', () => {
  const previous = process.env.EXPO_PUBLIC_API_URL;
  try {
    process.env.EXPO_PUBLIC_API_URL = 'http://127.0.0.1:5000/api/';
    assert.deepEqual(analysisImageSource('other/../id', 'private-token'), {
      uri: 'http://127.0.0.1:5000/api/disease/analyses/other%2F..%2Fid/image',
      headers: { Authorization: 'Bearer private-token' },
    });
    delete process.env.EXPO_PUBLIC_API_URL;
    assert.equal(analysisImageSource('id', 'private-token'), undefined);
    assert.equal(scanDate('invalid date'), 'Chưa có thời gian');
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = previous;
  }
});

test('authenticated image cache downloads with Bearer headers, isolates tokens, and retries failures', async () => {
  const calls = [];
  let shouldFail = false;
  const cache = createAuthenticatedImageCache(async (uri, headers) => {
    calls.push({ uri, authorization: headers.Authorization });
    if (shouldFail) throw new Error('HTTP 401');
    return `file:///cache/${cacheSlotKey(uri)}/image.jpg`;
  }, 2);

  // Local picker previews without headers bypass transport synchronously.
  assert.equal(cache.peek('file:///local/leaf.jpg'), 'file:///local/leaf.jpg');
  assert.equal(await cache.load('file:///local/leaf.jpg'), 'file:///local/leaf.jpg');
  assert.equal(calls.length, 0);

  const uriA = 'http://127.0.0.1:5000/api/disease/analyses/a1/image';
  const uriB = 'http://127.0.0.1:5000/api/disease/analyses/b2/image';
  const token1 = { Authorization: 'Bearer token-1' };
  const token2 = { Authorization: 'Bearer token-2' };

  // Distinct URLs produce distinct, path-safe slot directories.
  assert.notEqual(cacheSlotKey(uriA), cacheSlotKey(uriB));
  assert.match(
    cacheSlotKey('http://127.0.0.1:5000/api/disease/analyses/../evil/image'),
    /^img-[0-9a-f]{8}-[0-9a-f]{8}$/,
  );

  // Concurrent loads for the same URL + token share one in-flight download and populate peek().
  const [first, second] = await Promise.all([cache.load(uriA, token1), cache.load(uriA, token1)]);
  assert.equal(first, second);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].authorization, 'Bearer token-1');
  assert.equal(cache.peek(uriA, token1), first);

  // Switching session tokens never reuses another user's cached entry without re-authenticating.
  assert.equal(cache.peek(uriA, token2), undefined);
  await cache.load(uriA, token2);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].authorization, 'Bearer token-2');

  // Failed downloads are evicted so retrying succeeds once connectivity/auth recovers.
  shouldFail = true;
  await assert.rejects(() => cache.load(uriB, token2), /HTTP 401/);
  assert.equal(cache.peek(uriB, token2), undefined);
  shouldFail = false;
  const recovered = await cache.load(uriB, token2);
  assert.match(recovered, /^file:\/\/\/cache\/img-/);
});

test('photos of one leaf: a disease seen in any of them is reported with its count', () => {
  const shot = (diseases, status) => ({
    diagnosis: status ? { status } : undefined,
    detections: diseases.map(disease => ({ disease, confidence: 0.5 })),
  });
  const mixed = combineShots([
    shot([], 'healthy'),
    shot(['brown_spot', 'brown_spot']),
    shot(['brown_spot', 'rice_blast']),
  ]);
  assert.equal(mixed.title, 'Có dấu hiệu giống đốm nâu, đạo ôn lá');
  assert.equal(mixed.body, 'Đốm nâu: thấy ở 2/3 ảnh. Đạo ôn lá: thấy ở 1/3 ảnh.');
  assert.match(
    combineShots([shot([], 'healthy'), shot([], 'uncertain_lesion')]).title,
    /bất thường/,
  );
  const clear = combineShots([shot([], 'healthy'), shot([], 'healthy')]);
  assert.match(clear.body, /2 ảnh/);
  assert.match(clear.body, /không xác nhận cây khỏe/);
});
