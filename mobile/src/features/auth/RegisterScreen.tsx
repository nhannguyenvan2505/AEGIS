import { useCallback, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Icon, type IconName } from '../../components/Design';
import { requestRegisterOtp } from '../../services/api';
import { s } from '../../styles/generated/styles';
import { keepSize } from '../../styles/scale';
import { ShellNote } from './components/AuthPageShell';
import { LoginField } from './components/LoginField';
import { RegisterLayout, RegisterSubmitButton } from './components/RegisterLayout';
import { RegisterOtpStep, type RegisterOtpChallenge } from './components/RegisterOtpStep';
import { useAuthForm } from './useAuthForm';
import { validateRegister, type RegisterValues } from './validation';

const initialValues: RegisterValues = {
  fullName: '',
  email: '',
  password: '',
  confirmPassword: '',
};

const benefits: { icon: IconName; label: string }[] = [
  { icon: 'camera', label: 'Quét lá bằng AI' },
  { icon: 'bell', label: 'Cảnh báo sớm' },
  { icon: 'activity', label: 'Theo dõi ruộng' },
];

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/login');
}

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

  if (challenge) {
    return (
      <RegisterOtpStep
        challenge={challenge}
        onChallengeUpdated={setChallenge}
        onBack={handleBackToForm}
      />
    );
  }

  return (
    <RegisterLayout
      title="Tạo tài khoản"
      subtitle="Lưu lần quét và nhận cảnh báo theo từng ruộng."
      onBack={goBack}
    >
      <View style={s.regBenefits}>
        {benefits.map(item => (
          <View key={item.label} style={s.regBenefit}>
            <Icon name={item.icon} size={20} color="#033d28" />
            <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.regBenefitText}>
              {item.label}
            </Text>
          </View>
        ))}
      </View>
      <LoginField
        label="Họ và tên"
        icon="user"
        placeholder="Nhập họ và tên"
        autoCapitalize="words"
        autoComplete="name"
        value={values.fullName}
        error={errors.fullName}
        onChangeText={value => setField('fullName', value)}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => emailRef.current?.focus()}
      />
      <LoginField
        ref={emailRef}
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
      <LoginField
        ref={passwordRef}
        label="Mật khẩu"
        placeholder="Tối thiểu 12 ký tự"
        password
        value={values.password}
        error={errors.password}
        onChangeText={value => setField('password', value)}
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => confirmRef.current?.focus()}
      />
      <LoginField
        ref={confirmRef}
        label="Xác nhận mật khẩu"
        placeholder="Nhập lại mật khẩu"
        password
        value={values.confirmPassword}
        error={errors.confirmPassword}
        onChangeText={value => setField('confirmPassword', value)}
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <ShellNote text="Mã xác thực sẽ được gửi tới email của bạn." />
      {!!error && (
        <Text accessibilityRole="alert" style={s.shellError}>
          {error}
        </Text>
      )}
      <RegisterSubmitButton
        title={busy ? 'Đang gửi mã…' : 'Đăng ký'}
        icon="user-plus"
        busy={busy}
        onPress={() => void submit()}
      />
      <View style={s.regFooter}>
        <Pressable
          accessibilityRole="link"
          onPress={() => router.dismissTo('/login')}
          style={({ pressed }) => [s.shellTextButton, pressed && s.shellPressed]}
        >
          <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.shellMutedText}>
            Đã có tài khoản? <Text style={s.shellLinkText}>Đăng nhập</Text>
          </Text>
        </Pressable>
      </View>
    </RegisterLayout>
  );
}
