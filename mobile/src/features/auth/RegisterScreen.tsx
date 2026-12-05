import { useEffect, useRef, useState } from 'react';
import { Link, router } from 'expo-router';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Icon } from '../../components/Design';
import { ApiError, confirmRegister, requestRegisterOtp } from '../../services/api';
import { s } from '../../styles/generated/styles';
import { authThemes } from './authTheme';
import { AuthField } from './components/AuthField';
import { AuthLayout, AuthSecurityNote, AuthSubmitButton } from './components/AuthLayout';
import { RegisterOtpStep } from './components/RegisterOtpStep';
import { useAuthForm } from './useAuthForm';
import { validateRegister, type RegisterValues } from './validation';

const initialValues: RegisterValues = {
  fullName: '',
  email: '',
  password: '',
  confirmPassword: '',
};
const descriptions = {
  form: 'Tạo tài khoản để theo dõi ruộng và nhận cảnh báo sớm cho mùa vụ.',
  otp: 'Nhập mã 6 số đã gửi tới email của bạn.',
  done: 'Đăng ký thành công.',
};

type Pending = {
  form: RegisterValues;
  ticket: string;
  maskedEmail: string;
  deliveryMode: 'smtp' | 'dev_log' | 'test';
};

const toRegisterForm = (values: RegisterValues) => ({
  email: values.email,
  password: values.password,
  fullName: values.fullName,
});
const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const retrySeconds = (err: ApiError) => {
  const seconds = Number.parseInt(err.retryAfter ?? '', 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
};

export function RegisterScreen() {
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);
  const [step, setStep] = useState<keyof typeof descriptions>('form');
  const [pending, setPending] = useState<Pending | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown(current => Math.max(0, current - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function sendOtp(form: RegisterValues) {
    const result = await requestRegisterOtp(toRegisterForm(form));
    setPending({
      form,
      ticket: result.ticket,
      maskedEmail: result.masked_email,
      deliveryMode: result.delivery_mode,
    });
    setCooldown(result.resend_after);
    setSendError('');
    setStep('otp');
  }

  const { values, errors, setField, submit, busy, error } = useAuthForm(
    initialValues,
    validateRegister,
    async form => {
      try {
        await sendOtp(form);
      } catch (err) {
        // The code sent a moment ago is still valid for the same email: go back to entering it.
        const isCooldown = err instanceof ApiError && err.code === 'otp_cooldown';
        if (isCooldown && pending && sameEmail(pending.form.email, form.email)) {
          setPending({ ...pending, form });
          setCooldown(retrySeconds(err));
          setStep('otp');
          return;
        }
        throw err;
      }
    },
  );

  async function resendOtp() {
    if (!pending || sending) return;
    setSending(true);
    setSendError('');
    try {
      await sendOtp(pending.form);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'otp_cooldown') setCooldown(retrySeconds(err));
      setSendError(err instanceof Error ? err.message : 'Không thể gửi mã OTP lúc này.');
    } finally {
      setSending(false);
    }
  }

  async function confirmOtp(otp: string) {
    if (!pending) throw new Error('Vui lòng gửi lại mã OTP.');
    await confirmRegister(toRegisterForm(pending.form), otp, pending.ticket);
    setPending(null);
    setStep('done');
  }

  function editForm() {
    if (pending) {
      (Object.keys(pending.form) as (keyof RegisterValues)[]).forEach(key =>
        setField(key, pending.form[key]),
      );
    }
    setSendError('');
    setStep('form');
  }

  return (
    <AuthLayout variant="register" title="Đăng ký" description={descriptions[step]} showBack>
      {step === 'otp' && pending && (
        <RegisterOtpStep
          maskedEmail={pending.maskedEmail}
          deliveryMode={pending.deliveryMode}
          cooldown={cooldown}
          sending={sending}
          sendError={sendError}
          onResend={() => void resendOtp()}
          onConfirm={confirmOtp}
          onEdit={editForm}
        />
      )}

      {step === 'done' && (
        <View style={s.forgotSuccessCard}>
          <View style={s.forgotStatus}>
            <Icon name="check-circle" size={16} color={authThemes.register.link} />
            <Text style={s.forgotStatusText}>Email đã được xác thực</Text>
          </View>
          <AuthSubmitButton
            variant="register"
            title="Đăng nhập"
            disabled={false}
            onPress={() => router.replace('/login')}
          />
        </View>
      )}

      {step === 'form' && (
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
            title={busy ? 'Đang gửi mã OTP…' : 'Tiếp tục'}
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
        </View>
      )}
      <AuthSecurityNote variant="register" />
    </AuthLayout>
  );
}
