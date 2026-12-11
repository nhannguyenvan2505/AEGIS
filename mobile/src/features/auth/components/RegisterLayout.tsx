import { useCallback, type ReactNode } from 'react';
import { useFocusEffect } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';

const appLogo = require('../../../../assets/icons/app-logo.png');
const photo = require('../../../../assets/images/login/ruong-bac-thang.jpg');

type RegisterLayoutProps = {
  title: string;
  subtitle: string;
  onBack: () => void;
  children: ReactNode;
};

export function RegisterLayout({ title, subtitle, onBack, children }: RegisterLayoutProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const headerHeight = Math.round(Math.min(310, Math.max(220, windowHeight * 0.28)));

  // Light status bar icons over the photo; the rest of the app uses dark ones.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  return (
    <SafeAreaView style={s.regPage} edges={['bottom']}>
      <KeyboardAvoidingView
        style={s.regKeyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={s.regContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[s.regHeader, { height: headerHeight }]}>
            <Image source={photo} resizeMode="cover" style={s.regHeaderImage} accessible={false} />
            <View style={s.regHeaderShade} />
            <View style={[s.regBrand, { paddingTop: insets.top }]}>
              <View style={s.regLogoCircle}>
                <Image source={appLogo} resizeMode="contain" style={s.regLogo} accessible={false} />
              </View>
              <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.regBrandName}>
                AEGIS
              </Text>
              <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.regSlogan}>
                Chăm lúa chủ động, an tâm mùa vụ.
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Quay lại"
              onPress={onBack}
              style={({ pressed }) => [
                s.regBack,
                { top: insets.top + 12 },
                pressed && s.shellPressed,
              ]}
            >
              <Icon name="arrow-left" size={22} color="#132b23" />
            </Pressable>
          </View>
          <View style={s.regSheet}>
            <Text
              accessibilityRole="header"
              maxFontSizeMultiplier={keepSize(1.2)}
              style={s.regTitle}
            >
              {title}
            </Text>
            <Text maxFontSizeMultiplier={keepSize(1.3)} style={s.regSubtitle}>
              {subtitle}
            </Text>
            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function RegisterSubmitButton({
  title,
  icon,
  busy,
  onPress,
}: {
  title: string;
  icon: IconName;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.shellButton,
        s.regSubmit,
        pressed && s.shellPressed,
        busy && s.shellDisabled,
      ]}
    >
      <Icon name={icon} size={20} color="#ffffff" />
      <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.shellButtonText}>
        {title}
      </Text>
    </Pressable>
  );
}
