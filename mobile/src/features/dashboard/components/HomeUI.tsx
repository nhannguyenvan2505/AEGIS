import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../../../constants/theme';
import { Icon, type IconName } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import { forecastNumber } from '../../prediction/forecastFields';
import { SENSOR_COLOR } from '../sensorLook';

export const homeColors = {
  ink: colors.textPrimary,
  muted: colors.textSecondary,
  green: colors.primary,
  red: colors.danger,
};

export function HomeSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.homeModal}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Đóng bảng thông tin"
          style={s.homeBackdrop}
          onPress={onClose}
        />
        <SafeAreaView edges={['bottom']} style={s.homeSheet} accessibilityViewIsModal>
          <View style={s.homeSheetHandle} />
          <View style={s.homeSheetHeader}>
            <Text accessibilityRole="header" style={s.homeSectionTitle}>
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              onPress={onClose}
              style={s.homeIconButton}
            >
              <Icon name="x" size={21} color={homeColors.ink} />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={s.homeSheetContent}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export function HomeMetric({
  label,
  value,
  unit,
  icon,
  single,
  min,
  max,
}: {
  label: string;
  value: number | null;
  unit: string;
  icon: IconName;
  single: boolean;
  min: number;
  max: number;
}) {
  const ratio = value === null ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min)));
  const missing = value === null ? 'Chưa có số đo' : '';
  return (
    <View
      style={[s.homeMetric, single && s.homeMetricFull]}
      accessible
      accessibilityLabel={`${label}: ${value === null ? missing : `${forecastNumber(value)} ${unit}`}`}
    >
      <View style={s.homeMetricHeading}>
        <Icon name={icon} size={15} color={SENSOR_COLOR} />
        <Text numberOfLines={1} maxFontSizeMultiplier={keepSize(1.15)} style={s.homeMetricLabel}>
          {label}
        </Text>
      </View>
      {value === null ? (
        <View style={s.homeMetricReading}>
          <Text style={[s.homeMetricValue, s.homeMetricValueMissing]}>—</Text>
          <Text numberOfLines={1} style={s.homeMetricMissing}>
            {missing}
          </Text>
        </View>
      ) : (
        <View style={s.homeMetricReading}>
          <Text style={s.homeMetricValue}>
            {forecastNumber(value)}
            <Text style={s.homeMetricUnit}> {unit}</Text>
          </Text>
        </View>
      )}
      <View style={s.homeMetricBar}>
        <View
          style={[
            s.homeMetricBarFill,
            { width: `${Math.round(ratio * 100)}%`, backgroundColor: SENSOR_COLOR },
          ]}
        />
      </View>
    </View>
  );
}
