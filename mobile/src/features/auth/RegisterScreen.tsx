import { useCallback, useRef, useState } from 'react';
import { Link, useFocusEffect } from 'expo-router';
import { Pressable, Text, TextInput, View } from 'react-native';
import { requestRegisterOtp } from '../../services/api';
import { s } from '../../styles/generated/styles';
import { authThemes } from './authTheme';
import { AuthField } from './components/AuthField';
import { AuthLayout, AuthSecurityNote, AuthSubmitButton } from './components/AuthLayout';
import { RegisterOtpStep, type RegisterOtpChallenge } from './components/RegisterOtpStep';
import { useAuthForm } from './useAuthForm';
import { validateRegister, type RegisterValues } from './validation';

const initialValues: RegisterValues = {
  fullName: '',
  email: '',
  password: '',
  confirmPassword: '',
};

export function RegisterScreen() {
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);
  const [challenge, setChallenge] = useState<RegisterOtpChallenge | null>(null);

  useFocusEffect(
    useCallback(() => {
      return () => setChallenge(null);
    }, []),
  );

  const { values, errors, setField, submit, busy, error } = useAuthForm(
    initialValues,
    validateRegister,
    async formValues => {
      const res = await requestRegisterOtp(
        formValues.fullName,
        formValues.email,
        formValues.password,
      );
      setChallenge({
        fullName: formValues.fullName,
        email: formValues.email,
        password: formValues.password,
        challengeToken: res.challenge_token,
        maskedEmail: res.masked_email,
        resendAfter: res.resend_after,
        deliveryMode: res.delivery_mode,
      });
    },
  );

  function handleBackToForm() {
    if (challenge) {
      setField('fullName', challenge.fullName);
      setField('email', challenge.email);
    }
    setChallenge(null);
  }

  return (
    <AuthLayout
      variant="register"
      title="Đăng ký"
      description={
        challenge
          ? 'Nhập mã xác thực 6 chữ số đã gửi tới email của bạn để hoàn tất đăng ký.'
          : 'Tạo tài khoản để theo dõi ruộng và nhận cảnh báo sớm cho mùa vụ.'
      }
      showBack
    >
      {challenge ? (
        <RegisterOtpStep
          challenge={challenge}
          onChallengeUpdated={setChallenge}
          onBack={handleBackToForm}
        />
      ) : (
        <View>
        <AuthField
          variant="register"
          label="Họ và tên"
          icon="user"
          placeholder="Nhập họ và tên"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="name"
          value={values.fullName}
          error={errors.fullName}
          onChangeText={value => setField('fullName', value)}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => emailRef.current?.focus()}
        />
        <AuthField
          ref={emailRef}
          variant="register"
          label="Email"
          icon="mail"
          placeholder="Nhập email"
          keyboardType="email-address"
          autoComplete="email"
          value={values.email}
          error={errors.email}
          onChangeText={value => setField('email', value)}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <AuthField
          ref={passwordRef}
          variant="register"
          label="Mật khẩu"
          icon="lock"
          placeholder="Nhập mật khẩu"
          password
          value={values.password}
          error={errors.password}
          onChangeText={value => setField('password', value)}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => confirmRef.current?.focus()}
        />
        <AuthField
          ref={confirmRef}
          variant="register"
          label="Xác nhận mật khẩu"
          icon="lock"
          placeholder="Nhập lại mật khẩu"
          password
          value={values.confirmPassword}
          error={errors.confirmPassword}
          onChangeText={value => setField('confirmPassword', value)}
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        {!!error && (
          <Text accessibilityRole="alert" style={s.error}>
            {error}
          </Text>
        )}
        <AuthSubmitButton
          variant="register"
          title={busy ? 'Đang gửi mã…' : 'Gửi mã OTP'}
          disabled={busy}
          onPress={() => void submit()}
        />
        <Link href="/login" dismissTo asChild>
          <Pressable accessibilityRole="link" style={s.authPageSwitch}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              maxFontSizeMultiplier={1.15}
              style={[s.authPageSwitchText, { color: authThemes.register.muted }]}
            >
              Đã có tài khoản?{' '}
              <Text style={[s.authPageSwitchEmphasis, { color: authThemes.register.link }]}>
                Đăng nhập
              </Text>
            </Text>
          </Pressable>
        </Link>
        <AuthSecurityNote variant="register" />
        </View>
      )}
    </AuthLayout>
  );
}
