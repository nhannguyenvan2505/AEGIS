import { useState } from 'react';
import { router, type Href } from 'expo-router';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import type { Farm } from '../client';
import type { FieldItem } from '../useFarmPlots';

function Option({
  icon,
  title,
  text,
  disabled = false,
  onPress,
}: {
  icon: IconName;
  title: string;
  text: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${text}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.flRow, disabled && s.farmDisabled, pressed && s.farmPressed]}
    >
      <View style={s.flTile}>
        <Icon name={icon} size={22} color="#0a7544" />
      </View>
      <View style={s.farmGrow}>
        <Text style={s.flRowTitle}>{title}</Text>
        <Text style={s.flRowText}>{text}</Text>
      </View>
      <Icon name="chevron-right" size={20} color="#52645a" />
    </Pressable>
  );
}

/** Bottom sheet for "Thêm mới": a farm, a plot or a season. */
export function AddSheet({
  visible,
  farm,
  items,
  onClose,
}: {
  visible: boolean;
  /** The opened farm, which receives the new plot or season. */
  farm?: Farm;
  items?: FieldItem[];
  onClose: () => void;
}) {
  const { bottom } = useSafeAreaInsets();
  const [pickingPlot, setPickingPlot] = useState(false);
  // A plot takes a new season only when it is in use and nothing is growing on it.
  const free = (items ?? []).filter(item => item.plot.status !== 'inactive' && !item.season);

  function close() {
    setPickingPlot(false);
    onClose();
  }
  function go(path: Href) {
    close();
    router.push(path);
  }
  const addSeason = (plotId: string) => go(`/farms/${farm!.id}/plots/${plotId}/seasons/new`);
  const seasonHint = !farm
    ? 'Hãy mở một nông trại trước'
    : !items
      ? 'Đang tải danh sách ruộng…'
      : !items.length
        ? 'Hãy thêm ruộng trước'
        : !free.length
          ? 'Mọi ruộng đang có mùa vụ'
          : free.length === 1
            ? `Thêm cho ${free[0].plot.name}`
            : 'Chọn ruộng để thêm';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <View style={s.flSheetRoot}>
        <Pressable accessibilityLabel="Đóng" style={s.flSheetShade} onPress={close} />
        <View style={[s.flSheet, { paddingBottom: bottom + 16 }]}>
          <View style={s.flSheetHandle} />
          <View style={s.flSheetHeading}>
            <Text accessibilityRole="header" style={s.flSheetTitle}>
              {pickingPlot ? 'Chọn ruộng' : 'Thêm mới'}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              onPress={close}
              style={({ pressed }) => [s.flEdit, pressed && s.farmPressed]}
            >
              <Icon name="x" size={20} color="#0a7544" />
            </Pressable>
          </View>
          <ScrollView style={s.flSheetList} showsVerticalScrollIndicator={false}>
            {pickingPlot ? (
              free.map(item => (
                <Option
                  key={item.plot.id}
                  icon="layers"
                  title={item.plot.name}
                  text="Thêm mùa vụ cho ruộng này"
                  onPress={() => addSeason(item.plot.id)}
                />
              ))
            ) : (
              <>
                <Option
                  icon="home"
                  title="Nông trại"
                  text="Tạo nơi quản lý nhiều ruộng"
                  onPress={() => go('/farms/new')}
                />
                <Option
                  icon="layers"
                  title="Ruộng"
                  text={farm ? `Thêm vào ${farm.name}` : 'Hãy mở một nông trại trước'}
                  disabled={!farm}
                  onPress={() => go(`/farms/${farm!.id}/plots/new`)}
                />
                <Option
                  icon="calendar"
                  title="Mùa vụ"
                  text={seasonHint}
                  disabled={!farm || !free.length}
                  onPress={() =>
                    free.length === 1 ? addSeason(free[0].plot.id) : setPickingPlot(true)
                  }
                />
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
