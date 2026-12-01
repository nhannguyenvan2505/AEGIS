import type { ReactNode } from 'react';
import { router } from 'expo-router';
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
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { authThemes, type AuthVariant } from '../authTheme';

const appLogo = require('../../../../assets/icons/app-logo.png');

type AuthLayoutProps = {
  variant: AuthVariant;
  title: string;
  description: string;
  children: ReactNode;
  showBack?: boolean;
  onDemo?: () => void;
};

export function AuthLayout({
  variant,
  title,
  description,
  children,
  showBack = false,
  onDemo,
}: AuthLayoutProps) {
  const theme = authThemes[variant];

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
    <SafeAreaView style={[s.authPage, { backgroundColor: theme.background }]}>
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
          <View style={s.authHeader}>
            {showBack ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Quay lại đăng nhập"
                onPress={() => router.dismissTo('/login')}
                style={({ pressed }) => [s.authHeaderButton, pressed && s.authPagePressed]}
              >
                <Icon name="arrow-left" size={22} color={theme.text} />
              </Pressable>
            ) : (
              // Keeps the brand centred when there is nowhere to go back to.
              <View style={s.authHeaderButton} />
            )}
            <View style={s.authHeaderBrand}>
              <Image
                source={appLogo}
                style={s.authHeaderLogo}
                resizeMode="contain"
                accessible={false}
              />
              <View style={s.authHeaderText}>
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={[s.authHeaderName, { color: theme.primary }]}
                >
                  AEGIS
                </Text>
                <Text maxFontSizeMultiplier={1.1} style={s.authHeaderSlogan}>
                  Chăm lúa chủ động, an tâm mùa vụ.
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Hỗ trợ AEGIS"
              accessibilityHint={
                onDemo ? 'Xem hướng dẫn hoặc khám phá bản demo' : 'Xem hướng dẫn tạo tài khoản'
              }
              onPress={showHelp}
              style={({ pressed }) => [s.authHeaderButton, pressed && s.authPagePressed]}
            >
              <Icon name="help-circle" size={22} color={theme.text} />
            </Pressable>
          </View>
          <View style={s.authPageColumn}>
            <Text
              accessibilityRole="header"
              style={[s.authPageFormTitle, { color: theme.primary }]}
            >
              {title}
            </Text>
            <Text style={s.authPageFormDescription}>{description}</Text>
            <View>
              {/* Drawn first so the form sits on top of the faded logo. */}
              <View pointerEvents="none" style={s.authWatermark}>
                <Image
                  source={appLogo}
                  style={s.authWatermarkImage}
                  resizeMode="contain"
                  accessible={false}
                />
              </View>
              {children}
            </View>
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
      <Icon name="arrow-right" size={18} color="#ffffff" />
    </Pressable>
  );
}

export function AuthSecurityNote({ variant }: { variant: AuthVariant }) {
  return (
    <View style={s.authSecurityNote}>
      <Icon name="lock" size={14} color={authThemes[variant].placeholder} />
      <Text style={[s.authSecurityText, { color: authThemes[variant].placeholder }]}>
        Thông tin của bạn được bảo mật
      </Text>
    </View>
  );
}
