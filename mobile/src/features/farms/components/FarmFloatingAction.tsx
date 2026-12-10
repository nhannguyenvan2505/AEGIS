import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/Design';
import { tabBar } from '../../../constants/theme';
import { s } from '../../../styles/generated/styles';

/** Thumb-friendly floating pill CTA anchored above the bottom navigation bar. */
export function FarmFloatingAction({
  label,
  icon = 'plus',
  onPress,
  testID,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  testID?: string;
}) {
  const { bottom } = useSafeAreaInsets();
  return (
    <View
      pointerEvents="box-none"
      style={[s.farmFabWrap, { bottom: tabBar.height + bottom + tabBar.scanLift + 4 }]}
    >
      <View pointerEvents="box-none" style={s.farmFabInner}>
        <Pressable
          testID={testID}
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={onPress}
          style={({ pressed }) => [s.farmFab, pressed && s.farmFabPressed]}
        >
          <Icon name={icon} size={20} color="#ffffff" />
          <Text numberOfLines={1} style={s.farmFabText}>
            {label}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

