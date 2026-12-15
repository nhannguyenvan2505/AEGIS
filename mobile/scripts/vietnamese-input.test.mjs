import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './load-followup-test.mjs';

const {
  isNumericMaskInput,
  normalizeVietnameseText,
  shouldSyncExternalValue,
} = await import(
  await moduleUrl(new URL('../src/components/vietnameseInputModel.ts', import.meta.url))
);

test('normalizeVietnameseText converts decomposed NFD Vietnamese into precomposed NFC', () => {
  // "Ruộng lúa Đông Xuân" constructed with NFD combining marks
  const nfd = 'Ruo\u0302\u0323ng lu\u0301a \u0110o\u0302ng Xua\u0302n';
  const expected = 'Ruộng lúa Đông Xuân';
  assert.notEqual(nfd, expected);
  assert.equal(normalizeVietnameseText(nfd), expected);
});

test('shouldSyncExternalValue ignores keystroke echoes (both NFC and NFD) during Telex/VNI bursts', () => {
  const rawNfd = 'Ruo\u0302\u0323ng';
  const normalizedNfc = normalizeVietnameseText(rawNfd);

  // Parent echoes back the normalized NFC value while native buffer still holds raw text
  assert.equal(shouldSyncExternalValue(normalizedNfc, rawNfd, normalizedNfc), false);
  // Parent echoes back raw string
  assert.equal(shouldSyncExternalValue(rawNfd, rawNfd, normalizedNfc), false);
  // Uncontrolled input without value prop
  assert.equal(shouldSyncExternalValue(undefined, rawNfd, normalizedNfc), false);

  // External programmatic reset (e.g. clear button or form reset) MUST sync
  assert.equal(shouldSyncExternalValue('', rawNfd, normalizedNfc), true);
  // External programmatic load (e.g. clicking Edit on another task) MUST sync
  assert.equal(shouldSyncExternalValue('Kiểm tra bệnh đạo ôn', rawNfd, normalizedNfc), true);
});

test('isNumericMaskInput keeps numeric/date/phone keyboards controlled and text keyboards IME-safe', () => {
  assert.equal(isNumericMaskInput('number-pad'), true);
  assert.equal(isNumericMaskInput('decimal-pad'), true);
  assert.equal(isNumericMaskInput('phone-pad'), true);
  assert.equal(isNumericMaskInput('numeric'), true);
  assert.equal(isNumericMaskInput(undefined), false);
  assert.equal(isNumericMaskInput('default'), false);
  assert.equal(isNumericMaskInput('email-address'), false);
  assert.equal(isNumericMaskInput('default', true), true);
  assert.equal(isNumericMaskInput('number-pad', false), false);
});

