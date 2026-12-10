import { Pressable, Text } from 'react-native';
import { Icon } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';

/** "Thêm mới" button that sits in the page flow, so it never covers a card. */
export function AddButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      testID="farm-add-fab"
      accessibilityRole="button"
      accessibilityLabel="Thêm mới"
      onPress={onPress}
      style={({ pressed }) => [s.farmFab, s.flInlineAdd, pressed && s.farmFabPressed]}
    >
      <Icon name="plus" size={20} color="#ffffff" />
      <Text style={s.farmFabText}>Thêm mới</Text>
    </Pressable>
  );
}
