import { Dimensions } from 'react-native';

// Read once at start-up: the app is portrait only. A new system font size applies after a restart.
const { width, height, fontScale } = Dimensions.get('window');
const narrow = Math.min(width, height) < 340;

/** Largest system font scale that style text sizes follow. */
const TEXT_LIMIT = 1.15;
const textRatio = Math.min(1, TEXT_LIMIT / fontScale);

/** Font size and line height, reduced when the system font is larger than the limit. */
export function fitText(value: number) {
  return Math.round(value * textRatio * 10) / 10;
}

/** Padding, margin and gap. Narrow phones get a little less; very small and very large values stay. */
export function fitSpace(value: number) {
  const size = Math.abs(value);
  return narrow && size >= 8 && size <= 32 ? Math.round(value * 0.9) : value;
}

/** Minimum height. Never goes below the 44px touch target. */
export function fitHeight(value: number) {
  return narrow && value > 44 ? Math.max(44, Math.round(value * 0.9)) : value;
}

/**
 * For every `maxFontSizeMultiplier` limit. Without it a text is reduced twice, by `fitText` and
 * by the limit. With it the text follows the system font size up to the smaller of the limit and
 * `TEXT_LIMIT`.
 */
export function keepSize(multiplier: number) {
  return multiplier / textRatio;
}
