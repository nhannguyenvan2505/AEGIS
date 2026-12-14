import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { AccessibilityInfo, Animated, Easing, Image, Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';

export function LensHeader({
  eyebrow,
  title,
  disabled = false,
}: {
  eyebrow: string;
  title: string;
  disabled?: boolean;
}) {
  return (
    <View style={s.lensHeader}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Quay lại"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        style={({ pressed }) => [s.lensIconButton, pressed && s.lensPressed]}
      >
        <Icon name="arrow-left" size={22} color="#132b23" />
      </Pressable>
      <View style={s.lensHeading}>
        <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.lensEyebrow}>
          {eyebrow}
        </Text>
        <Text accessibilityRole="header" maxFontSizeMultiplier={keepSize(1.2)} style={s.lensTitle}>
          {title}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Lịch sử quét"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => router.push('/history')}
        style={({ pressed }) => [
          s.lensIconButton,
          disabled && s.lensDisabled,
          pressed && s.lensPressed,
        ]}
      >
        <Icon name="clock" size={22} color="#132b23" />
      </Pressable>
    </View>
  );
}

export function LensCorners() {
  return (
    <>
      {[s.lensCornerTL, s.lensCornerTR, s.lensCornerBL, s.lensCornerBR].map((corner, index) => (
        <View key={index} pointerEvents="none" style={[s.lensCorner, corner]} />
      ))}
    </>
  );
}

/** Round button of the capture bar; `primary` is the shutter. */
export function LensRound({
  label,
  icon,
  primary = false,
  disabled,
  onPress,
}: {
  label: string;
  icon: IconName;
  primary?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.lensRound, disabled && s.lensDisabled, pressed && s.lensPressed]}
    >
      <View style={[s.lensRoundCircle, primary && s.lensShutter]}>
        <Icon name={icon} size={primary ? 30 : 22} color={primary ? '#ffffff' : '#0a7544'} />
      </View>
      <Text maxFontSizeMultiplier={keepSize(1.1)} style={s.lensRoundText}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Indeterminate bar: the server reports no progress, so it only shows that work continues. */
export function LensProgress() {
  const [position] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(0);
  useEffect(() => {
    let animation: Animated.CompositeAnimation | undefined;
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduce => {
      if (reduce || !active) return;
      animation = Animated.loop(
        Animated.timing(position, {
          toValue: 1,
          duration: 1300,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      );
      animation.start();
    });
    return () => {
      active = false;
      animation?.stop();
    };
  }, [position]);
  return (
    <View
      accessibilityRole="progressbar"
      style={s.lensProgress}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
    >
      <Animated.View
        style={[
          s.lensProgressFill,
          {
            transform: [
              {
                translateX: position.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-width * 0.4, width],
                }),
              },
            ],
          },
        ]}
      />
    </View>
  );
}

const tips = [
  ['sun', 'Đủ sáng'],
  ['crosshair', 'Lấy nét'],
  ['eye', 'Gần một lá'],
] as const;
const diseases = [
  {
    name: 'Đạo ôn lá',
    sign: 'Vết hình thoi, giữa xám trắng, viền nâu.',
    photo: require('../../../../assets/images/disease/dao-on.jpg'),
  },
  {
    name: 'Đốm nâu',
    sign: 'Nhiều đốm tròn nhỏ màu nâu rải trên lá.',
    photo: require('../../../../assets/images/disease/dom-nau.jpg'),
  },
  {
    name: 'Khô vằn',
    sign: 'Vết loang vằn vện trên bẹ lá gần gốc.',
    photo: require('../../../../assets/images/disease/kho-van.jpg'),
  },
];

/** The three diseases with a photo and their signs, so a farmer can compare with the leaf in hand. */
export function DiseaseGuide({ title }: { title: string }) {
  return (
    <View>
      <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.lensSectionTitle}>
        {title}
      </Text>
      <View style={s.lensDiseases}>
        {diseases.map(item => (
          <View key={item.name} style={s.lensDisease}>
            <Image
              source={item.photo}
              resizeMode="cover"
              style={s.lensDiseasePhoto}
              accessible={false}
            />
            <View style={s.lensDiseaseBody}>
              <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.lensDiseaseName}>
                {item.name}
              </Text>
              <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.lensDiseaseText}>
                {item.sign}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Shown before a photo is chosen: how to shoot it and what the model can recognise. */
export function LensGuide() {
  return (
    <>
      <View
        style={s.lensTips}
        accessible
        accessibilityLabel="Mẹo chụp: đủ sáng, lấy nét, chụp gần một lá, vết bệnh chiếm rõ trong khung hình"
      >
        {tips.map(([icon, label]) => (
          <View key={label} style={s.lensTip}>
            <View style={s.lensTipIcon}>
              <Icon name={icon} size={18} color="#0a7544" />
            </View>
            <Text maxFontSizeMultiplier={keepSize(1.1)} style={s.lensTipText}>
              {label}
            </Text>
          </View>
        ))}
      </View>
      <DiseaseGuide title="AI nhận diện được 3 bệnh" />
    </>
  );
}
