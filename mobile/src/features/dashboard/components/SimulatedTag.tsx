import { Text } from 'react-native';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';

/** Small label for soil pH and rainfall: the ESP32 does not measure them. */
export function SimulatedTag() {
  return (
    <Text maxFontSizeMultiplier={keepSize(1.1)} style={s.simTag}>
      Mô phỏng
    </Text>
  );
}
