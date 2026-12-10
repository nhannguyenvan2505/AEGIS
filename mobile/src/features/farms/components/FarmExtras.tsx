import { router, type Href } from 'expo-router';
import { Image, Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import type { Farm } from '../client';
import { AddButton } from './AddButton';
import { hectares } from './FarmUI';

// Only pages that the bottom navigation bar does not already lead to.
const shortcuts: { label: string; icon: IconName; path: Href; color: string; tint: string }[] = [
  { label: 'Thông báo', icon: 'bell', path: '/notifications', color: '#a8560a', tint: '#ffebd2' },
  { label: 'Chăm sóc', icon: 'droplet', path: '/recommendations', color: '#0b6a99', tint: '#dcf0fa' },
  { label: 'Lịch sử quét', icon: 'clock', path: '/history', color: '#0a7544', tint: '#dcf3e3' },
];

/**
 * Fills the page while every farm is collapsed: totals, shortcuts, the add button
 * and a field tip below it.
 */
export function FarmExtras({ farms, onAdd }: { farms: Farm[]; onAdd: () => void }) {
  const plots = farms.reduce((total, farm) => total + farm.plot_count, 0);
  const area = farms.reduce((total, farm) => total + farm.area_ha, 0);
  // Plots without an area are not in the sum, so say the total is incomplete.
  const partial = farms.some(farm => farm.plots_without_area > 0);
  const totals = [
    { label: 'nông trại', value: String(farms.length) },
    { label: 'ruộng', value: String(plots) },
    { label: partial ? 'diện tích đã nhập' : 'diện tích', value: hectares(area) },
  ];
  return (
    <>
      <Text accessibilityRole="header" style={s.flSectionTitle}>
        Tổng quan
      </Text>
      <View style={s.flTotals}>
        {totals.map(item => (
          <View key={item.label} style={s.flTotal}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={s.flTotalValue}>
              {item.value}
            </Text>
            <Text style={s.flTotalLabel}>{item.label}</Text>
          </View>
        ))}
      </View>
      <View style={s.flShortcuts}>
        {shortcuts.map(item => (
          <Pressable
            key={item.label}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            onPress={() => router.push(item.path)}
            style={({ pressed }) => [s.flShortcut, pressed && s.farmPressed]}
          >
            <View style={[s.flShortcutIcon, { backgroundColor: item.tint }]}>
              <Icon name={item.icon} size={24} color={item.color} />
            </View>
            <Text maxFontSizeMultiplier={1.2} style={s.flShortcutText}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>
      <AddButton onPress={onAdd} />
      <View style={s.flTip}>
        <Image
          source={require('../../../../assets/images/farm/canh-dong.jpg')}
          resizeMode="cover"
          style={s.flTipImage}
          accessible={false}
        />
        <View style={s.flTipBody}>
          <View style={s.flTipHeading}>
            <Icon name="sun" size={17} color="#0a7544" />
            <Text style={s.flTipTitle}>Mẹo thăm đồng</Text>
          </View>
          <Text style={s.flTipText}>
            Nên thăm ruộng vào buổi sáng, khi trời mát và đủ sáng để nhìn rõ từng lá. Lật xem cả
            hai mặt lá để tìm đốm nâu hoặc vết cháy hình thoi của bệnh đạo ôn.
          </Text>
          <Text style={s.flTipText}>
            Đừng quên kiểm tra bẹ lá sát mặt nước, nơi bệnh khô vằn thường bắt đầu. Thấy dấu hiệu
            lạ, hãy dùng mục Quét lá để AI kiểm tra giúp bạn.
          </Text>
        </View>
      </View>
    </>
  );
}
