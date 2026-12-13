import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { s } from '../../styles/generated/styles';

/** Floats above the tab bar once something is ticked, so it never pushes the list around. */
export function DeleteButton({
  count,
  busy,
  onPress,
}: {
  count: number;
  busy: boolean;
  onPress: () => void;
}) {
  if (!count) return null;
  return (
    <View pointerEvents="box-none" style={s.noticeDeleteDock}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={onPress}
        style={[s.noticeDelete, busy && s.noticeMarkAllDisabled]}
      >
        <Icon name="trash-2" size={18} color="#ffffff" />
        <Text style={s.noticeDeleteText}>{busy ? 'Đang xoá…' : `Xoá ${count} thông báo`}</Text>
      </Pressable>
    </View>
  );
}

/** Lays a tick over the card's corner while deleting; the card keeps its size and place. */
export function SelectableNotice({
  selecting,
  selected,
  onToggle,
  children,
}: {
  selecting: boolean;
  selected: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <View>
      {children}
      {selecting && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: selected }}
          accessibilityLabel="Chọn thông báo"
          hitSlop={10}
          onPress={onToggle}
          style={[s.noticeCheck, selected && s.noticeCheckOn]}
        >
          {selected && <Icon name="check" size={16} color="#ffffff" />}
        </Pressable>
      )}
    </View>
  );
}
