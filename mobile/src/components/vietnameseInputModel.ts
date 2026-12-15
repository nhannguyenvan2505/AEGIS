import type { KeyboardTypeOptions } from 'react-native';

const NUMERIC_KEYBOARDS = new Set<KeyboardTypeOptions>([
  'numeric',
  'number-pad',
  'decimal-pad',
  'phone-pad',
]);

/**
 * Normalize Vietnamese text to precomposed Unicode NFC so decomposed combining marks (NFD)
 * emitted by Windows/LDPlayer input bridges or clipboard paste match backend & search strings.
 */
export function normalizeVietnameseText(text: string): string {
  return typeof text.normalize === 'function' ? text.normalize('NFC') : text;
}

/**
 * Numeric/date/phone mask inputs synchronously rewrite characters on every keystroke
 * (e.g. stripping non-digits or inserting `/`) and do not use Vietnamese IME composition.
 */
export function isNumericMaskInput(
  keyboardType?: KeyboardTypeOptions,
  controlled?: boolean,
): boolean {
  if (controlled !== undefined) return controlled;
  return Boolean(keyboardType && NUMERIC_KEYBOARDS.has(keyboardType));
}

/**
 * Decide whether a `value` prop change came from outside user typing (e.g. form reset,
 * search clear button, or loading a record to edit) rather than echoing the user's own
 * keystroke (which may still be in NFD inside the native Android EditText buffer).
 */
export function shouldSyncExternalValue(
  incomingValue: string | undefined,
  lastRawNativeText: string,
  lastNormalizedText: string,
): incomingValue is string {
  if (typeof incomingValue !== 'string') return false;
  if (incomingValue === lastRawNativeText || incomingValue === lastNormalizedText) {
    return false;
  }
  return normalizeVietnameseText(incomingValue) !== lastNormalizedText;
}

