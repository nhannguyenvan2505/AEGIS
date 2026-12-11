import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Image, Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { useCompactLayout } from '../../../components/useCompactLayout';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import type { Esp32Alert } from '../../prediction/iotClient';

const photo = require('../../../../assets/images/login/ruong-bac-thang.jpg');

export type HomeStatus = 'safe' | 'warning' | 'danger' | 'unknown';

type Look = { wash: string; border: string; icon: IconName; accent: string };

const looks: Record<HomeStatus, Look> = {
  safe: {
    wash: 'rgba(4, 122, 72, 0.78)',
    border: '#12a863',
    icon: 'check-circle',
    accent: '#047a48',
  },
  warning: {
    wash: 'rgba(158, 96, 18, 0.8)',
    border: '#e0a84a',
    icon: 'alert-triangle',
    accent: '#8f5200',
  },
  danger: {
    wash: 'rgba(150, 44, 38, 0.8)',
    border: '#d9766c',
    icon: 'alert-octagon',
    accent: '#a02c24',
  },
  unknown: {
    wash: 'rgba(28, 98, 92, 0.84)',
    border: '#3b8f86',
    icon: 'radio',
    accent: '#1c625c',
  },
};

// Each disease has its own symptom photo and muted warning colour. The washes are light
// enough to keep the symptoms visible. Photo credits: assets/images/disease/SOURCES.md.
const diseases: Record<
  NonNullable<Esp32Alert['disease']>,
  { photo: number; wash: string; border: string; accent: string }
> = {
  sheath_blight: {
    photo: require('../../../../assets/images/disease/kho-van.jpg'),
    wash: 'rgba(112, 78, 14, 0.6)',
    border: '#d3a53c',
    accent: '#7a5610',
  },
  brown_spot: {
    photo: require('../../../../assets/images/disease/dom-nau.jpg'),
    wash: 'rgba(118, 56, 24, 0.6)',
    border: '#cd7f4e',
    accent: '#8a431c',
  },
  rice_blast: {
    photo: require('../../../../assets/images/disease/dao-on.jpg'),
    wash: 'rgba(104, 30, 48, 0.62)',
    border: '#c4667c',
    accent: '#8a2a42',
  },
};

/** Pulsing badge shown only while the plot is in a warning state. */
function AlertBadge({ label, icon, color }: { label: string; icon: IconName; color: string }) {
  const [pulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    let animation: Animated.CompositeAnimation | undefined;
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduce => {
      if (reduce || !active) return;
      animation = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1.25, duration: 550, useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 1, duration: 550, useNativeDriver: true }),
        ]),
      );
      animation.start();
    });
    return () => {
      active = false;
      animation?.stop();
    };
  }, [pulse]);
  const compact = useCompactLayout();
  return (
    <View style={[s.dashAlertBadge, compact && s.dashAlertBadgeCompact]} accessibilityRole="alert">
      <Animated.View style={{ transform: [{ scale: pulse }] }}>
        <Icon name={icon} size={compact ? 11 : 12} color={color} />
      </Animated.View>
      <Text
        maxFontSizeMultiplier={compact ? keepSize(1) : keepSize(1.2)}
        style={[s.dashAlertBadgeText, { color }]}
      >
        {label}
      </Text>
    </View>
  );
}

type HomeStatusHeroProps = {
  status: HomeStatus;
  /** Disease named by the sensor alert; picks the photo and colour while warning. */
  disease?: Esp32Alert['disease'];
  title: string;
  text: string;
  plotName: string;
  plotMeta: string;
  hasPlot: boolean;
  sample: boolean;
  /** Left out on a page that already belongs to one plot; hides the plot picker. */
  onSelectPlot?: () => void;
  onOpenForecast: () => void;
  /** Overrides the button text when the page behind it is not the forecast. */
  actionLabel?: string;
};

export function HomeStatusHero({
  status,
  disease,
  title,
  text,
  plotName,
  plotMeta,
  hasPlot,
  sample,
  onSelectPlot,
  onOpenForecast,
  actionLabel,
}: HomeStatusHeroProps) {
  const compact = useCompactLayout();
  const alerting = status === 'warning' || status === 'danger';
  const symptom = alerting && disease ? diseases[disease] : undefined;
  const look = { ...looks[status], ...symptom };
  return (
    <View style={[s.dashHero, { borderColor: look.border }, alerting && s.dashHeroAlert]}>
      <Image
        source={symptom?.photo ?? photo}
        resizeMode="cover"
        style={s.dashHeroFill}
        accessible={false}
      />
      <View style={[s.dashHeroFill, { backgroundColor: look.wash }]} />
      <View style={[s.dashHeroBody, compact && s.dashHeroBodyCompact]}>
        {sample && (
          <View style={s.dashSample}>
            <Text style={s.dashSampleText}>Dữ liệu minh họa</Text>
          </View>
        )}
        {onSelectPlot && (
          <Pressable
            testID="home-field-selector"
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={
              hasPlot ? `Đổi ruộng đang theo dõi, ${plotName}` : 'Chọn ruộng đang theo dõi'
            }
            accessibilityHint="Mở danh sách nông trại và ruộng"
            onPress={onSelectPlot}
            style={({ pressed }) => [
              s.dashPlot,
              compact && s.dashPlotCompact,
              pressed && s.homePressed,
            ]}
          >
            <Icon name="map-pin" size={13} color="#ffffff" />
            <View style={s.homeGrow}>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={compact ? keepSize(1) : keepSize(1.2)}
                style={s.dashPlotName}
              >
                {plotName}
              </Text>
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={compact ? keepSize(1) : keepSize(1.2)}
                style={s.dashPlotMeta}
              >
                {plotMeta}
              </Text>
            </View>
            <Icon name="chevron-down" size={14} color="#ffffff" />
          </Pressable>
        )}
        {alerting ? (
          <AlertBadge
            label={status === 'danger' ? 'CẢNH BÁO KHẨN' : 'CẢNH BÁO'}
            icon={look.icon}
            color={look.accent}
          />
        ) : (
          <View style={s.dashStatusLabel}>
            <Icon name={look.icon} size={12} color="#ffffff" />
            <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.dashStatusLabelText}>
              TÌNH TRẠNG RUỘNG
            </Text>
          </View>
        )}
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={compact ? keepSize(1.15) : keepSize(1.3)}
          style={[s.dashStatusTitle, compact && s.dashStatusTitleCompact]}
        >
          {title}
        </Text>
        <Text
          maxFontSizeMultiplier={compact ? keepSize(1.15) : keepSize(1.3)}
          style={[s.dashStatusText, compact && s.dashStatusTextCompact]}
        >
          {text}
        </Text>
        <Pressable
          testID="home-open-forecast"
          hitSlop={8}
          accessibilityRole="button"
          onPress={onOpenForecast}
          style={({ pressed }) => [
            s.dashHeroButton,
            compact && s.dashHeroButtonCompact,
            pressed && s.homePressed,
          ]}
        >
          <Text
            maxFontSizeMultiplier={keepSize(1.2)}
            style={[s.dashHeroButtonText, { color: look.accent }]}
          >
            {actionLabel ?? (alerting ? 'Xem cách xử lý' : 'Xem dự báo')}
          </Text>
          <Icon name="arrow-right" size={13} color={look.accent} />
        </Pressable>
        {/* Bottom right corner, clear of the button on the left. */}
        {symptom && (
          <View style={s.dashPhotoNote} pointerEvents="none">
            <Text maxFontSizeMultiplier={keepSize(1.1)} style={s.dashPhotoNoteText}>
              Ảnh minh họa triệu chứng
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}
