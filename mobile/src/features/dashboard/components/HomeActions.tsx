import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { useCompactLayout } from '../../../components/useCompactLayout';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import type { Esp32Alert } from '../../prediction/iotClient';

const shortcuts: {
  icon: IconName;
  label: string;
  path: '/diagnosis' | '/reports' | '/followups';
  color: string;
  background: string;
}[] = [
  { icon: 'camera', label: 'Quét lá', path: '/diagnosis', color: '#056b3a', background: '#d3f4dd' },
  {
    icon: 'bar-chart-2',
    label: 'Báo cáo',
    path: '/reports',
    color: '#0b63b8',
    background: '#dbedff',
  },
  {
    icon: 'check-square',
    label: 'Nhiệm vụ',
    path: '/followups',
    color: '#b05200',
    background: '#ffe8cc',
  },
];

/** Today's suggestion comes from the sensor alert; without one, suggest checking a leaf. */
export function HomeToday({
  alert,
  onOpenForecast,
}: {
  alert?: Esp32Alert;
  onOpenForecast: () => void;
}) {
  const compact = useCompactLayout();
  const warning = !!alert && alert.level !== 'safe';
  const icon: IconName = alert ? (warning ? 'search' : 'check') : 'camera';
  const title = alert
    ? warning
      ? 'Kiểm tra lá trong 24 giờ'
      : 'Tiếp tục theo dõi ruộng'
    : 'Chụp ảnh lá để kiểm tra';
  const text = alert ? alert.message : 'Chưa có số đo từ cảm biến để gợi ý theo ruộng.';
  return (
    <>
      <View style={s.dashSection}>
        <Text accessibilityRole="header" style={s.dashSectionTitle}>
          Việc nên làm hôm nay
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => (alert ? onOpenForecast() : router.push('/diagnosis'))}
        style={({ pressed }) => [
          s.dashRow,
          compact && s.dashRowCompact,
          warning && s.dashRowWarning,
          pressed && s.homePressed,
        ]}
      >
        <View style={[s.dashRowIcon, compact && s.dashRowIconCompact]}>
          <Icon name={icon} size={22} color="#033d28" />
        </View>
        <View style={s.homeGrow}>
          <Text maxFontSizeMultiplier={1.3} style={s.dashRowTitle}>
            {title}
          </Text>
          <Text numberOfLines={3} maxFontSizeMultiplier={1.3} style={s.dashRowText}>
            {text}
          </Text>
        </View>
        <Icon name="chevron-right" size={20} color="#5b6b62" />
      </Pressable>
    </>
  );
}

export function HomeShortcuts() {
  const compact = useCompactLayout();
  return (
    <View style={s.dashShortcuts}>
      {shortcuts.map(item => (
        <Pressable
          key={item.path}
          accessibilityRole="button"
          onPress={() => router.push(item.path)}
          style={({ pressed }) => [
            s.dashShortcut,
            compact && s.dashShortcutCompact,
            { backgroundColor: item.background },
            pressed && s.homePressed,
          ]}
        >
          <Icon name={item.icon} size={24} color={item.color} />
          <Text maxFontSizeMultiplier={keepSize(1.15)} style={[s.dashShortcutText, { color: item.color }]}>
            {item.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
