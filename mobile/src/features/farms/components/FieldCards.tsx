import { router } from 'expo-router';
import { Image, Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { useCompactLayout } from '../../../components/useCompactLayout';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import type { Farm } from '../client';
import type { useFarmPlots } from '../useFarmPlots';
import { FarmEmpty, FarmError, FarmLoading, hectares } from './FarmUI';
import { PlotCard } from './PlotCard';

const farmArea = (farm: Farm) => (farm.plots_without_area ? 'Chưa đủ' : hectares(farm.area_ha));

function HeroButton({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
}) {
  const compact = useCompactLayout();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      // A wider touch area keeps the smaller button easy to hit.
      hitSlop={compact ? 8 : 4}
      onPress={onPress}
      style={({ pressed }) => [
        s.flHeroButton,
        compact && s.flHeroButtonCompact,
        pressed && s.farmPressed,
      ]}
    >
      <Icon name={icon} size={compact ? 16 : 19} color="#05532f" />
    </Pressable>
  );
}

/** The opened farm: a photo card with its address and totals. */
export function FarmBlock({
  farm,
  position,
  plots,
  onCollapse,
}: {
  farm: Farm;
  position?: number;
  plots: ReturnType<typeof useFarmPlots>;
  onCollapse?: () => void;
}) {
  const compact = useCompactLayout();
  // Unknown until every season list has loaded; never show a partial count.
  const growing =
    plots.items && !plots.items.some(item => item.seasonsFailed)
      ? String(plots.items.filter(item => item.season).length)
      : '—';
  const stats = [
    { label: 'Ruộng', value: String(farm.plot_count) },
    { label: 'Diện tích', value: farmArea(farm) },
    { label: 'Đang trồng', value: growing },
  ];
  return (
    <View testID={`farm-card-${farm.id}`} style={[s.flHero, compact && s.flHeroCompact]}>
      <View style={s.flHeroPhoto}>
        <Image
          source={require('../../../../assets/images/farm/canh-dong.jpg')}
          fadeDuration={0}
          resizeMode="cover"
          style={s.flHeroFill}
          accessible={false}
        />
        <View style={[s.flHeroFill, s.flHeroWash]} />
        <View style={[s.flHeroBody, compact && s.flHeroBodyCompact]}>
          <View style={[s.flHeroTop, compact && s.flHeroTopCompact]}>
            <View style={s.flHeroTag}>
              <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.flHeroTagText}>
                {position ? `NÔNG TRẠI ${String(position).padStart(2, '0')}` : 'NÔNG TRẠI'}
              </Text>
            </View>
            <View style={s.flHeroButtons}>
              <HeroButton
                label="Chỉnh sửa"
                icon="edit-2"
                onPress={() => router.push(`/farms/${farm.id}/edit`)}
              />
              {onCollapse && <HeroButton label="Thu gọn" icon="chevron-up" onPress={onCollapse} />}
            </View>
          </View>
          <Text accessibilityRole="header" style={[s.flHeroName, compact && s.flHeroNameCompact]}>
            {farm.name}
          </Text>
          <View style={s.flHeroLine}>
            <Icon name="map-pin" size={15} color="#ffffff" />
            <Text style={[s.flHeroText, compact && s.flHeroTextCompact]}>
              {farm.address || 'Chưa cập nhật địa chỉ'}
            </Text>
          </View>
          {!!farm.manager && (
            <View style={s.flHeroLine}>
              <Icon name="user" size={15} color="#ffffff" />
              <Text style={[s.flHeroText, compact && s.flHeroTextCompact]}>{farm.manager}</Text>
            </View>
          )}
        </View>
      </View>
      <View style={[s.flHeroStats, compact && s.flHeroStatsCompact]}>
        {stats.map((item, index) => (
          <View key={item.label} style={[s.flHeroStat, index > 0 && s.flHeroStatDivider]}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[s.flHeroStatValue, compact && s.flHeroStatValueCompact]}
            >
              {item.value}
            </Text>
            <Text style={s.flHeroStatLabel}>{item.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A collapsed farm; tapping it opens its plots. */
export function FarmRow({ farm, onOpen }: { farm: Farm; onOpen: () => void }) {
  return (
    <Pressable
      testID={`farm-card-${farm.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${farm.name}, ${farm.plot_count} ruộng`}
      accessibilityHint="Mở danh sách ruộng"
      onPress={onOpen}
      style={({ pressed }) => [s.flRow, pressed && s.farmPressed]}
    >
      <View style={s.flTile}>
        <Icon name="chevron-down" size={22} color="#0a7544" />
      </View>
      <View style={s.farmGrow}>
        <Text style={s.flRowTitle}>{farm.name}</Text>
        <Text numberOfLines={1} style={s.flRowText}>
          {farm.address || 'Chưa cập nhật địa chỉ'} · {farm.plot_count} ruộng
        </Text>
      </View>
      <Icon name="chevron-right" size={20} color="#52645a" />
    </Pressable>
  );
}

/** Plot cards of one farm, with loading, error and empty states. */
export function PlotList({
  farmId,
  plots,
}: {
  farmId: string;
  plots: ReturnType<typeof useFarmPlots>;
}) {
  return (
    <>
      <Text accessibilityRole="header" style={s.flSectionTitle}>
        Ruộng trong nông trại
      </Text>
      <FarmError message={plots.error} retry={plots.reload} />
      {plots.loading && <FarmLoading />}
      {!plots.error && plots.items?.length === 0 && (
        <FarmEmpty
          icon="layers"
          title="Chưa có ruộng"
          description="Thêm ruộng để bắt đầu theo dõi."
          action="Thêm ruộng"
          onPress={() => router.push(`/farms/${farmId}/plots/new`)}
        />
      )}
      {plots.items?.map(item => (
        <PlotCard key={item.plot.id} farmId={farmId} item={item} loadedAt={plots.loadedAt} />
      ))}
    </>
  );
}
