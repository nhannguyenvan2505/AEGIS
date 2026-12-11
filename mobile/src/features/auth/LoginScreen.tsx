import { useCallback, useRef } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import { keepSize } from '../../styles/scale';
import { useAuth } from '../../state/AuthContext';
import { GoogleLoginButton } from './components/GoogleLoginButton';
import { LoginField } from './components/LoginField';
import { LoginHero } from './components/LoginHero';
import { useAuthForm } from './useAuthForm';
import { validateLogin, type LoginValues } from './validation';

const initialValues: LoginValues = { email: '', password: '' };
const linkColor = '#033d28';

export function LoginScreen({ onDemo }: { onDemo: () => void }) {
  const passwordRef = useRef<TextInput>(null);
  const { signIn, ready, error: restoreError } = useAuth();
  const { values, errors, setField, submit, busy, error } = useAuthForm(
    initialValues,
    validateLogin,
    async values => {
      await signIn(values.email, values.password);
      router.replace('/');
    },
  );
  const disabled = busy || !ready;
  const submitTitle = busy ? 'Đang xử lý…' : 'Đăng nhập';
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  // A bit over a third of the screen, within limits for short and very tall phones.
  const heroHeight = Math.round(Math.min(390, Math.max(250, windowHeight * 0.36)));

  // Light status bar icons over the photo; the rest of the app uses dark ones.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('light');
      return () => setStatusBarStyle('dark');
    }, []),
  );

  return (
    <SafeAreaView style={s.loginPage} edges={['bottom']}>
      <KeyboardAvoidingView
        style={s.loginKeyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={s.loginContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <LoginHero height={heroHeight} topInset={insets.top} />
          <View style={s.loginSheet}>
            <View>
              <Text
                accessibilityRole="header"
                maxFontSizeMultiplier={keepSize(1.2)}
                style={s.loginTitle}
              >
                Đăng nhập
              </Text>
              <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.loginSubtitle}>
                Chào mừng bạn trở lại với ruộng lúa của mình.
              </Text>
              <LoginField
                label="Email"
                icon="mail"
                placeholder="Nhập email"
                keyboardType="email-address"
                autoComplete="email"
                textContentType="emailAddress"
                value={values.email}
                error={errors.email}
                onChangeText={value => setField('email', value)}
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
              <LoginField
                ref={passwordRef}
                label="Mật khẩu"
                placeholder="Nhập mật khẩu"
                password
                value={values.password}
                error={errors.password}
                onChangeText={value => setField('password', value)}
                returnKeyType="done"
                onSubmitEditing={submit}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/forgot-password')}
                style={({ pressed }) => [s.loginForgot, pressed && s.loginPressed]}
              >
                <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.loginLinkText}>
                  Quên mật khẩu?
                </Text>
              </Pressable>
            </View>
            <View>
              {!!(error || restoreError) && (
                <Text accessibilityRole="alert" style={s.loginError}>
                  {error || restoreError}
                </Text>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={submitTitle}
                accessibilityState={{ disabled, busy }}
                disabled={disabled}
                onPress={() => void submit()}
                style={({ pressed }) => [
                  s.loginPrimaryButton,
                  pressed && s.loginPressed,
                  disabled && s.loginDisabled,
                ]}
              >
                <Icon name="log-in" size={20} color="#ffffff" />
                <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.loginPrimaryText}>
                  {submitTitle}
                </Text>
              </Pressable>
              <GoogleLoginButton />
            </View>
            <View style={s.loginFooter}>
              <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.loginFooterText}>
                Chưa có tài khoản?
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/register')}
                style={({ pressed }) => [s.loginTonalButton, pressed && s.loginPressed]}
              >
                <Icon name="user-plus" size={20} color={linkColor} />
                <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.loginTonalText}>
                  Tạo tài khoản
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityHint="Xem ruộng mẫu và thử quét lá mà không cần đăng nhập"
                onPress={onDemo}
                style={({ pressed }) => [s.loginGuest, pressed && s.loginPressed]}
              >
                <Icon name="arrow-right" size={20} color={linkColor} />
                <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.loginLinkText}>
                  Tiếp tục với tư cách khách
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
