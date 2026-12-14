import { Modal, ScrollView, Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import type { Farm, FarmPlot } from '../client';
import { FarmButton, FarmError } from './FarmUI';

export function DeleteFarmDialog({
  farm,
  busy,
  error,
  onCancel,
  onDelete,
}: {
  farm?: Farm;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onDelete: () => void;
}) {
  return (
    <Modal
      visible={!!farm}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!busy) onCancel();
      }}
    >
      <View style={s.farmModalBackdrop}>
        <ScrollView contentContainerStyle={s.farmModalScroll}>
          <View accessibilityViewIsModal style={s.farmModalCard}>
            <View style={s.farmTrashIcon}>
              <Icon name="trash-2" color="#dc2626" size={23} />
            </View>
            <Text accessibilityRole="header" style={s.farmModalTitle}>
              Xóa nông trại {farm?.name}?
            </Text>
            <Text style={s.farmModalDescription}>
              Nông trại này chưa có ruộng. Thông tin nông trại sẽ bị xóa vĩnh viễn và không thể khôi
              phục.
            </Text>
            <Text style={s.farmModalNote}>
              Các nông trại khác và dữ liệu ruộng của bạn không bị ảnh hưởng.
            </Text>
            <FarmError message={error} />
            <FarmButton
              title="Hủy"
              variant="outline"
              onPress={onCancel}
              disabled={busy}
              testID="farm-delete-cancel"
            />
            <View style={s.farmButtonGap} />
            <FarmButton
              title={busy ? 'Đang xóa…' : 'Xóa nông trại'}
              variant="danger"
              onPress={onDelete}
              disabled={busy}
              testID="farm-delete-confirm"
            />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

export function DeletePlotDialog({
  plot,
  busy,
  error,
  onCancel,
  onDelete,
}: {
  plot?: FarmPlot;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onDelete: () => void;
}) {
  return (
    <Modal
      visible={!!plot}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!busy) onCancel();
      }}
    >
      <View style={s.farmModalBackdrop}>
        <ScrollView contentContainerStyle={s.farmModalScroll}>
          <View accessibilityViewIsModal style={s.farmModalCard}>
            <View style={s.farmTrashIcon}>
              <Icon name="trash-2" color="#dc2626" size={23} />
            </View>
            <Text accessibilityRole="header" style={s.farmModalTitle}>
              Xóa ruộng {plot?.name}?
            </Text>
            <Text style={s.farmModalDescription}>
              Ruộng này không còn mùa vụ. Thông tin ruộng sẽ bị xóa và không thể khôi phục.
            </Text>
            <FarmError message={error} />
            <FarmButton
              title="Hủy"
              variant="outline"
              onPress={onCancel}
              disabled={busy}
              testID="plot-delete-cancel"
            />
            <View style={s.farmButtonGap} />
            <FarmButton
              title={busy ? 'Đang xóa…' : 'Xóa ruộng'}
              variant="danger"
              onPress={onDelete}
              disabled={busy}
              testID="plot-delete-confirm"
            />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

export function SeasonConfirmDialog({
  visible,
  title,
  description,
  confirmLabel,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!busy) onCancel();
      }}
    >
      <View style={s.farmModalBackdrop}>
        <ScrollView contentContainerStyle={s.farmModalScroll}>
          <View accessibilityViewIsModal style={s.farmModalCard}>
            <Text accessibilityRole="header" style={s.farmModalTitle}>
              {title}
            </Text>
            <Text style={s.farmModalDescription}>{description}</Text>
            <FarmError message={error} />
            <View style={s.farmButtonRow}>
              <View style={s.farmGrow}>
                <FarmButton
                  title="Quay lại"
                  variant="outline"
                  onPress={onCancel}
                  disabled={busy}
                  testID="season-confirm-cancel"
                />
              </View>
              <View style={s.farmGrow}>
                <FarmButton
                  title={busy ? 'Đang xử lý…' : confirmLabel}
                  variant="danger"
                  onPress={onConfirm}
                  disabled={busy}
                  testID="season-confirm"
                />
              </View>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

