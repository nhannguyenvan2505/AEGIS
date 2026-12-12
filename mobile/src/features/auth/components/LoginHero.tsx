import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AccessibilityInfo, Animated, Easing, Image, Text, View } from 'react-native';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';

const sprout = require('../../../../assets/icons/navigation/sprout.png');
const scrim = require('../../../../assets/images/login/scrim.png');
// Decorative photos; sources and licences are listed in assets/images/login/SOURCES.md.
const slides = [
  require('../../../../assets/images/login/ruong-bac-thang.jpg'),
  require('../../../../assets/images/rice-field-morning.jpg'),
  require('../../../../assets/images/login/gat-lua.jpg'),
  require('../../../../assets/images/login/thung-lung.jpg'),
];
const SLIDE_MS = 4500;
const FADE_MS = 1000;

/** `topInset` keeps the badge below the status bar, which the photo runs under. */
export function LoginHero({
  height,
  topInset,
  title = 'Đồng ruộng trong tay',
  text = 'Theo dõi ruộng lúa và biết khi nào cần kiểm tra lá.',
}: {
  height: number;
  topInset: number;
  title?: string;
  text?: string;
}) {
  const [index, setIndex] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [layers] = useState(() =>
    slides.map((_, i) => ({
      opacity: new Animated.Value(i === 0 ? 1 : 0),
      scale: new Animated.Value(1),
    })),
  );
  const previous = useRef(0);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => subscription.remove();
  }, []);

  // Only advance while the screen showing the slideshow is focused.
  useFocusEffect(
    useCallback(() => {
      if (reduceMotion) return;
      const timer = setInterval(() => setIndex(current => (current + 1) % slides.length), SLIDE_MS);
      return () => clearInterval(timer);
    }, [reduceMotion]),
  );

  useEffect(() => {
    const last = previous.current;
    previous.current = index;
    const current = layers[index];
    const animations = [
      Animated.timing(current.opacity, { toValue: 1, duration: FADE_MS, useNativeDriver: true }),
    ];
    if (last !== index) {
      animations.push(
        Animated.timing(layers[last].opacity, {
          toValue: 0,
          duration: FADE_MS,
          useNativeDriver: true,
        }),
      );
    }
    // Slow zoom on the visible photo.
    if (!reduceMotion) {
      current.scale.setValue(1);
      animations.push(
        Animated.timing(current.scale, {
          toValue: 1.12,
          duration: SLIDE_MS + FADE_MS,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
    }
    Animated.parallel(animations).start();
  }, [index, layers, reduceMotion]);

  return (
    <View style={[s.loginHero, { height }]}>
      {slides.map((source, i) => (
        <Animated.Image
          key={i}
          source={source}
          resizeMode="cover"
          accessible={false}
          style={[
            s.loginHeroImage,
            { opacity: layers[i].opacity, transform: [{ scale: layers[i].scale }] },
          ]}
        />
      ))}
      <Image source={scrim} resizeMode="stretch" style={s.loginHeroImage} accessible={false} />
      <View style={[s.loginHeroBody, { paddingTop: topInset + 12 }]}>
        <View style={s.loginHeroBadge}>
          <Image
            source={sprout}
            style={[s.loginHeroBadgeIcon, { tintColor: '#12332b' }]}
            resizeMode="contain"
            accessible={false}
          />
          <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.loginHeroBadgeText}>
            AEGIS / ĐỒNG RUỘNG
          </Text>
        </View>
        <View>
          <Text maxFontSizeMultiplier={keepSize(1.3)} style={s.loginHeroTitle}>
            {title}
          </Text>
          <Text maxFontSizeMultiplier={keepSize(1.3)} style={s.loginHeroText}>
            {text}
          </Text>
          <View
            style={s.loginHeroDots}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {slides.map((_, i) => (
              <View key={i} style={[s.loginHeroDot, i === index && s.loginHeroDotActive]} />
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}
