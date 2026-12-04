import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// EXPO_PUBLIC_API_URL already ends in /api, so a path that repeats it is a 404 on the server.
test('no request path in the app repeats the /api prefix of the base URL', async () => {
  const root = new URL('../src/', import.meta.url);
  const offenders = [];
  for (const name of await readdir(root, { recursive: true })) {
    if (!/\.tsx?$/.test(name)) continue;
    const source = await readFile(join(fileURLToPath(root), name), 'utf8');
    // Comments may name the full server route; only code counts.
    const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    for (const [literal] of code.matchAll(/['"`]\/api\/[^'"`\n]*/g))
      offenders.push(`${name}: ${literal.slice(1)}`);
  }
  assert.deepEqual(offenders, []);
});
