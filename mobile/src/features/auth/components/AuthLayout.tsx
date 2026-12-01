import { useCallback, type ReactNode } from 'react';
import { useFocusEffect } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../../constants/theme';
import { Icon } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { authThemes, type AuthVariant } from '../authTheme';

type AuthLayoutProps = {
  variant: AuthVariant;
  title: string;
  description: string;
  children: ReactNode;
  onDemo?: () => void;
};

export function AuthLayout({ variant, title, description, children, onDemo }: AuthLayoutProps) {
  const theme = authThemes[variant];
  const { top } = useSafeAreaInsets();
  // Light status bar over the dark header; other screens keep the dark one.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  function showHelp() {
    Alert.alert(
      'Hỗ trợ AEGIS',
      'Dùng email và mật khẩu để đăng nhập, hoặc chọn Đăng ký để tạo tài khoản. Nếu cần hỗ trợ, liên hệ nhóm dự án C1SE.21 tại Đại học Duy Tân.',
      onDemo
        ? [
            { text: 'Đóng', style: 'cancel' },
            { text: 'Khám phá bản demo', onPress: onDemo },
          ]
        : [{ text: 'Đóng' }],
    );
  }

  return (
    <SafeAreaView
      edges={['left', 'right', 'bottom']}
      style={[s.authPage, { backgroundColor: theme.background }]}
    >
      {/* Stays put so the status bar always has a dark backdrop. */}
      <View style={[s.authStatusBackdrop, { height: top }]} />
      <KeyboardAvoidingView
        style={s.authPageKeyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={s.authPageContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View style={s.authBanner}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Hỗ trợ AEGIS"
              accessibilityHint={
                onDemo ? 'Xem hướng dẫn hoặc khám phá bản demo' : 'Xem hướng dẫn tạo tài khoản'
              }
              onPress={showHelp}
              style={({ pressed }) => [s.authBannerHelp, pressed && s.authPagePressed]}
            >
              <Icon name="help-circle" size={20} color={colors.textOnPrimary} />
            </Pressable>
            <View style={s.authBannerLogo}>
              <Image
                source={require('../../../../assets/icons/app-logo.png')}
                style={s.authBannerLogoImage}
                resizeMode="contain"
                accessible={false}
              />
            </View>
            <Text maxFontSizeMultiplier={1.2} style={s.authBannerBrand}>
              AEGIS
            </Text>
            <Text maxFontSizeMultiplier={1.2} style={s.authBannerSlogan}>
              Chăm lúa chủ động, an tâm mùa vụ.
            </Text>
          </View>
          <View style={s.authPageColumn}>
            <Text accessibilityRole="header" style={s.authPageFormTitle}>
              {title}
            </Text>
            <Text style={s.authPageFormDescription}>{description}</Text>
            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function AuthSubmitButton({
  title,
  disabled,
  onPress,
  variant,
}: {
  title: string;
  disabled: boolean;
  onPress: () => void;
  variant: AuthVariant;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled, busy: disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.authPageSubmit,
        { backgroundColor: authThemes[variant].primary },
        pressed && s.authPagePressed,
        disabled && s.authPageDisabled,
      ]}
    >
      <Text style={s.authPageSubmitText}>{title}</Text>
    </Pressable>
  );
}

export function AuthSecurityNote({ variant }: { variant: AuthVariant }) {
  return (
    <View style={s.authSecurityNote}>
      <Icon name="lock" size={15} color={authThemes[variant].placeholder} />
      <Text style={[s.authSecurityText, { color: authThemes[variant].muted }]}>
        Thông tin ruộng của bạn được bảo vệ
      </Text>
    </View>
  );
}
