import { useEffect, useRef, useState } from 'react';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Icon } from '../../components/Design';
import { confirmPasswordReset, requestPasswordReset } from '../../services/api';
import { s } from '../../styles/generated/styles';
import { authThemes } from './authTheme';
import { AuthField } from './components/AuthField';
import { AuthLayout, AuthSecurityNote } from './components/AuthLayout';
import { PasswordRulesChecklist, PasswordStrengthMeter } from './components/PasswordStrengthBlock';
import { useAuthForm } from './useAuthForm';
import { validateOtpChangePassword, type OtpChangePasswordValues } from './validation';

const theme = authThemes.register;
const initialValues: OtpChangePasswordValues = { otp: '', newPassword: '', confirmPassword: '' };
const descriptions = {
  email: 'Nhập email đã đăng ký để nhận mã OTP đặt lại mật khẩu.',
  reset: 'Nhập mã OTP trong email và đặt mật khẩu mới.',
  done: 'Mật khẩu của bạn đã được cập nhật.',
};

function SubmitButton({
  title,
  busy,
  onPress,
}: {
  title: string;
  busy: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.authPageSubmit,
        { backgroundColor: theme.primary },
        (pressed || busy) && s.authPagePressed,
      ]}
    >
      <Text style={s.authPageSubmitText}>{title}</Text>
    </Pressable>
  );
}

function BackToLogin() {
  // <Link asChild> goes through <Slot>, which rejects style arrays.
  return (
    <Link href="/login" dismissTo asChild>
      <Pressable
        accessibilityRole="link"
        style={StyleSheet.flatten([s.forgotBack, s.forgotSuccessBack])}
      >
        <Icon name="arrow-left" size={17} color={theme.link} />
        <Text style={s.forgotBackText}>Quay lại đăng nhập</Text>
      </Pressable>
    </Link>
  );
}

export function ForgotPasswordScreen() {
  const [step, setStep] = useState<keyof typeof descriptions>('email');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [sendError, setSendError] = useState('');
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const passwordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const { values, errors, setField, submit, busy, error } = useAuthForm(
    initialValues,
    validateOtpChangePassword,
    async form => {
      await confirmPasswordReset(email, form.otp, form.newPassword);
      setStep('done');
    },
  );

  async function sendOtp() {
    if (sending) return;
    const value = email.trim();
    if (!value) {
      setEmailError('Vui lòng nhập email.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setEmailError('Email không đúng định dạng.');
      return;
    }
    setEmailError('');
    setSendError('');
    setSending(true);
    try {
      const result = await requestPasswordReset(value);
      setEmail(value);
      setCooldown(result.resend_after);
      setStep('reset');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Không thể gửi mã OTP lúc này.');
    } finally {
      setSending(false);
    }
  }

  const visibleError = step === 'email' ? sendError : error || sendError;
  const resendDisabled = sending || cooldown > 0;

  return (
    <AuthLayout variant="register" title="Quên mật khẩu" description={descriptions[step]} showBack>
      {step === 'email' && (
        <View>
          <AuthField
            variant="register"
            label="Email"
            icon="mail"
            placeholder="Nhập email đã đăng ký"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            value={email}
            error={emailError}
            onChangeText={value => {
              setEmail(value);
              setEmailError('');
            }}
            returnKeyType="send"
            onSubmitEditing={() => void sendOtp()}
          />
          {!!visibleError && (
            <Text accessibilityRole="alert" style={s.error}>
              {visibleError}
            </Text>
          )}
          <SubmitButton
            title={sending ? 'Đang gửi mã…' : 'Gửi mã OTP'}
            busy={sending}
            onPress={() => void sendOtp()}
          />
          <BackToLogin />
        </View>
      )}

      {step === 'reset' && (
        <View>
          <Text style={s.forgotMessage}>
            Nếu {email} đã được đăng ký, mã OTP 6 số sẽ được gửi tới email này. Hãy kiểm tra cả mục
            thư rác.
          </Text>
          <AuthField
            variant="register"
            label="Mã OTP"
            icon="shield"
            placeholder="Nhập 6 chữ số"
            keyboardType="number-pad"
            maxLength={6}
            value={values.otp}
            error={errors.otp}
            onChangeText={value => setField('otp', value.replace(/\D/g, ''))}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
          <AuthField
            ref={passwordRef}
            variant="register"
            label="Mật khẩu mới"
            icon="key"
            placeholder="Từ 12 ký tự"
            password
            value={values.newPassword}
            error={errors.newPassword}
            onChangeText={value => setField('newPassword', value)}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => confirmRef.current?.focus()}
          />
          <PasswordStrengthMeter password={values.newPassword} />
          <AuthField
            ref={confirmRef}
            variant="register"
            label="Xác nhận mật khẩu mới"
            icon="check"
            placeholder="Nhập lại"
            password
            value={values.confirmPassword}
            error={errors.confirmPassword}
            onChangeText={value => setField('confirmPassword', value)}
            returnKeyType="done"
            onSubmitEditing={() => void submit()}
          />
          <PasswordRulesChecklist
            password={values.newPassword}
            confirmPassword={values.confirmPassword}
          />
          {!!visibleError && (
            <Text accessibilityRole="alert" style={s.error}>
              {visibleError}
            </Text>
          )}
          <SubmitButton
            title={busy ? 'Đang xác nhận…' : 'Đặt lại mật khẩu'}
            busy={busy}
            onPress={() => void submit()}
          />
          <Pressable
            accessibilityRole="button"
            disabled={resendDisabled}
            onPress={() => void sendOtp()}
            style={({ pressed }) => [
              s.forgotResend,
              resendDisabled && s.pwOtpResendDisabled,
              pressed && s.authPagePressed,
            ]}
          >
            <Text style={[s.forgotResendText, resendDisabled && s.pwOtpResendTextDisabled]}>
              {sending
                ? 'Đang gửi lại…'
                : cooldown > 0
                  ? `Gửi lại mã (${cooldown}s)`
                  : 'Gửi lại mã OTP'}
            </Text>
          </Pressable>
          <BackToLogin />
        </View>
      )}

      {step === 'done' && (
        <View style={s.forgotSuccessCard}>
          <View style={s.forgotStatus}>
            <Icon name="check-circle" size={16} color={theme.link} />
            <Text style={s.forgotStatusText}>Đặt lại mật khẩu thành công</Text>
          </View>
          <Text style={s.forgotMessage}>Hãy đăng nhập bằng mật khẩu mới.</Text>
          <BackToLogin />
        </View>
      )}
      <AuthSecurityNote variant="register" />
    </AuthLayout>
  );
}
