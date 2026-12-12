import { useMemo, type ReactNode } from 'react';
import { router } from 'expo-router';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppHeader, HeaderIconButton } from '../../../components/AppHeader';
import { PageBackdrop } from '../../../components/PageBackdrop';
import { BottomNavigation } from '../../../components/BottomNavigation';
import { colors } from '../../../constants/theme';
import { Icon, type IconName } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import { forecastNumber, type FieldStatus } from '../forecastFields';
import type { IotReadings } from '../iotPreview';
import { riskColors, riskLevel } from '../riskLevel';
import { HomeMetric } from '../../dashboard/components/HomeUI';
import { simulatedSensors } from '../../dashboard/simulatedSensors';
import { type CultivationSummary } from '../forecastDetail';
import type { Farm, FarmPlot, FarmSeason } from '../../farms/client';

export const detailColors = {
  ink: colors.textPrimary,
  muted: colors.textSecondary,
  teal: colors.primary,
  high: colors.warningText,
  low: colors.primaryDark,
  pending: colors.textSecondary,
};

export function ForecastDetailPage({
  children,
  refreshing = false,
  onRefresh,
  title = 'Chi tiết dự báo',
  eyebrow = 'DỰ BÁO MÙA VỤ',
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  title?: string;
  eyebrow?: string;
}) {
  return (
    <SafeAreaView style={s.forecastDetailPage}>
      <PageBackdrop />
      <AppHeader
        title={title}
        eyebrow={eyebrow}
        strongEyebrow
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/analysis'))}
        right={
          onRefresh ? (
            <HeaderIconButton
              icon="refresh-cw"
              label="Tải lại chi tiết dự báo"
              onPress={() => {
                if (!refreshing) onRefresh();
              }}
            />
          ) : undefined
        }
      />
      <ScrollView
        contentContainerStyle={s.forecastDetailScroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={detailColors.teal}
            />
          ) : undefined
        }
      >
        <View style={s.forecastDetailColumn}>{children}</View>
      </ScrollView>
      <BottomNavigation />
    </SafeAreaView>
  );
}

export function DetailButton({
  title,
  onPress,
  secondary = false,
  disabled = false,
  busy = false,
  icon,
  testID,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  busy?: boolean;
  icon?: IconName;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        s.forecastDetailButton,
        secondary && s.forecastDetailButtonOutline,
        (disabled || busy) && s.forecastDetailDisabled,
        pressed && s.forecastPressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={secondary ? detailColors.ink : '#ffffff'} />
      ) : (
        icon && <Icon name={icon} size={18} color={secondary ? detailColors.ink : '#ffffff'} />
      )}
      <Text style={[s.forecastDetailButtonText, secondary && s.forecastDetailButtonOutlineText]}>
        {title}
      </Text>
    </Pressable>
  );
}

export function DetailRiskBadge({ status }: { status: FieldStatus }) {
  return (
    <View
      style={[
        s.forecastDetailBadge,
        status.tone === 'high'
          ? s.forecastRiskHigh
          : status.tone === 'low'
            ? s.forecastRiskLow
            : s.forecastRiskPending,
      ]}
    >
      <Icon
        name={
          status.tone === 'high'
            ? 'alert-triangle'
            : status.tone === 'low'
              ? 'check-circle'
              : 'minus-circle'
        }
        size={14}
        color={detailColors[status.tone]}
      />
      <Text style={[s.forecastDetailBadgeText, { color: detailColors[status.tone] }]}>
        {status.label}
      </Text>
    </View>
  );
}

export function DetailCard({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <View style={s.forecastDetailCard}>
      {title && (
        <Text accessibilityRole="header" style={s.forecastDetailHeading}>
          {title}
        </Text>
      )}
      {children}
    </View>
  );
}

export function DetailMeta({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.forecastDetailMetaRow}>
      <Text style={s.forecastDetailMuted}>{label}</Text>
      <Text style={s.forecastDetailMetaValue}>{value}</Text>
    </View>
  );
}

// Same tiles as the home screen, so a reading looks identical on both.
export function DetailReadings({ readings, plotId }: { readings: IotReadings; plotId?: string }) {
  const { fontScale, width } = useWindowDimensions();
  const single = fontScale > 1.8 || width < 300;
  const simulated = useMemo(
    () => (plotId ? simulatedSensors.get(plotId, readings.observedAt ?? 'none') : null),
    [plotId, readings.observedAt],
  );
  const soilPh = readings.soilPh ?? simulated?.soilPh ?? null;
  const rainfall = readings.rainfall ?? simulated?.rainfall ?? null;
  return (
    <View style={s.homeMetrics}>
      <HomeMetric
        label="Nhiệt độ"
        value={readings.temperature}
        unit="°C"
        icon="thermometer"
        single={single}
        accent={colors.warning}
        min={15}
        max={40}
      />
      <HomeMetric
        label="Độ ẩm"
        value={readings.humidity}
        unit="%"
        icon="droplet"
        single={single}
        accent={colors.info}
        min={0}
        max={100}
      />
      <HomeMetric
        label="pH đất"
        value={soilPh}
        simulated
        unit="pH"
        icon="activity"
        single={single}
        accent="#7c3aed"
        min={4}
        max={9}
      />
      <HomeMetric
        label="Lượng mưa"
        value={rainfall}
        simulated
        unit="mm"
        icon="cloud-rain"
        single={single}
        accent="#0d9488"
        min={0}
        max={50}
      />
    </View>
  );
}

export function DetailReadingsHeader({
  onRefresh,
  busy = false,
}: {
  onRefresh: () => void;
  busy?: boolean;
}) {
  return (
    <View style={s.forecastDetailReadingsHeader}>
      <Text accessibilityRole="header" style={[s.forecastDetailSectionTitle, s.forecastGrow]}>
        Chỉ số môi trường
      </Text>
      <Pressable
        testID="forecast-refresh-readings"
        accessibilityRole="button"
        accessibilityLabel="Lấy số đo mới nhất của ruộng"
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={onRefresh}
        style={({ pressed }) => [s.forecastDetailReadingsRefresh, pressed && s.forecastPressed]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={detailColors.teal} />
        ) : (
          <Icon name="refresh-cw" size={17} color={detailColors.teal} />
        )}
        <Text style={s.forecastDetailRefreshText}>Tải mới</Text>
      </Pressable>
    </View>
  );
}

const levelWords = { danger: 'Cao', warning: 'Chú ý', safe: 'Thấp', pending: 'Chờ' } as const;
const levelIcons = {
  danger: 'alert-triangle',
  warning: 'alert-circle',
  safe: 'check-circle',
  pending: 'clock',
} as const;

export function DetailHero({
  status,
  title,
  time,
  note,
  farm,
  plot,
  season,
  profile,
  readState,
  score,
}: {
  status: FieldStatus;
  title: string;
  time: string;
  note: string;
  farm: Farm;
  plot: FarmPlot;
  season: FarmSeason | null;
  profile?: CultivationSummary | null;
  readState: string;
  score?: number | null;
}) {
  const level = riskLevel(status);
  const risk = riskColors[level];
  // The model score is uncalibrated, so it is labelled as a score and never shown as a percentage.
  const hasScore = typeof score === 'number';
  return (
    <View style={[s.forecastHero, { borderColor: risk.accent }]} testID="forecast-current-plot">
      <View style={s.forecastHeroMain}>
        <View style={s.forecastGrow}>
          <Text numberOfLines={1} style={s.forecastHeroPlotName}>
            {plot.name}
          </Text>
          <Text style={s.forecastHeroTitle}>{title}</Text>
          <Text numberOfLines={2} style={s.forecastDetailMuted}>
            {[
              farm.name,
              plot.area_ha === null ? null : `${forecastNumber(plot.area_ha, 2)} ha`,
              season?.name ?? 'Chưa có mùa vụ',
              profile?.rice_variety,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        <View
          style={[
            s.forecastHeroRing,
            { borderColor: risk.accent, backgroundColor: risk.background },
          ]}
          accessible
          accessibilityLabel={`${status.label}${hasScore ? `, điểm mô hình ${forecastNumber(score, 2)}` : ''}`}
        >
          {hasScore ? (
            <Text
              maxFontSizeMultiplier={keepSize(1)}
              style={[s.forecastHeroScore, { color: risk.text }]}
            >
              {forecastNumber(score, 2)}
            </Text>
          ) : (
            <Icon name={levelIcons[level]} size={20} color={risk.text} />
          )}
          <Text
            maxFontSizeMultiplier={keepSize(1)}
            style={[s.forecastHeroLevel, { color: risk.text }]}
          >
            {hasScore ? 'điểm' : levelWords[level]}
          </Text>
        </View>
      </View>
      <View style={s.forecastDetailTimeRow}>
        <Icon name="clock" size={13} color={detailColors.muted} />
        <Text style={[s.forecastDetailMuted, s.forecastGrow]}>{time}</Text>
        <View style={s.forecastDetailReadState}>
          <View style={s.forecastDetailReadDot} />
          <Text style={s.forecastDetailReadText}>{readState}</Text>
        </View>
      </View>
      <Text style={s.forecastHeroNote}>{note}</Text>
    </View>
  );
}

export function DetailPlotSummary({
  farm,
  plot,
  season,
  profile,
}: {
  farm: Farm;
  plot: FarmPlot;
  season: FarmSeason | null;
  profile?: CultivationSummary | null;
}) {
  return (
    <>
      <View style={s.forecastDetailPlot} testID="forecast-current-plot">
        <DetailPlantIcon />
        <View style={s.forecastGrow}>
          <Text style={s.forecastDetailPlotName}>{plot.name}</Text>
          <Text style={s.forecastDetailMuted}>
            {[
              plot.area_ha === null
                ? 'Chưa nhập diện tích'
                : `${forecastNumber(plot.area_ha, 2)} ha`,
              profile?.province_or_city || farm.name,
              profile?.rice_variety,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
      </View>
      <Text style={s.forecastDetailSeasonLine}>{season?.name ?? 'Chưa có mùa vụ'}</Text>
    </>
  );
}

export type DetailStep = {
  title: string;
  body: string;
  action?: { label: string; onPress: () => void };
};

export function DetailChecklist({ steps }: { steps: DetailStep[] }) {
  return (
    <View style={s.forecastChecklist}>
      {steps.map((step, index) => (
        <View key={step.title} style={[s.forecastStep, index > 0 && s.forecastStepDivided]}>
          <View style={s.forecastStepNumber}>
            <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.forecastStepNumberText}>
              {index + 1}
            </Text>
          </View>
          <View style={s.forecastGrow}>
            <Text style={s.forecastStepTitle}>{step.title}</Text>
            <Text style={s.forecastDetailMuted}>{step.body}</Text>
            {step.action && (
              <Pressable
                accessibilityRole="button"
                onPress={step.action.onPress}
                hitSlop={6}
                style={({ pressed }) => [s.forecastStepAction, pressed && s.forecastPressed]}
              >
                <Icon name="camera" size={14} color={colors.textOnPrimary} />
                <Text style={s.forecastStepActionText}>{step.action.label}</Text>
              </Pressable>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

export function DetailPlantIcon() {
  return (
    <Image
      source={require('../../../../assets/icons/navigation/sprout.png')}
      style={s.forecastDetailPlant}
      resizeMode="contain"
    />
  );
}

export function DetailNotice({ message }: { message: string }) {
  return (
    <View accessibilityRole="alert" style={s.forecastDetailError}>
      <Icon name="alert-circle" size={18} color="#dc2626" />
      <Text style={s.forecastDetailErrorText}>{message}</Text>
    </View>
  );
}
