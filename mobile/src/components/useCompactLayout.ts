import { useWindowDimensions } from 'react-native';

/**
 * True on narrow phones, or when a large system font leaves little room per line.
 * Follows rotation, split screen and font size changes.
 */
export function useCompactLayout() {
  const { width, fontScale } = useWindowDimensions();
  return width < 340 || width / fontScale < 300;
}
