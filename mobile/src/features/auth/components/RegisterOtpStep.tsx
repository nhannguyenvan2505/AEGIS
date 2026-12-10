import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Alert, Pressable, Text } from 'react-native';
import { Icon } from '../../../components/Design';
import { ApiError, confirmRegisterOtp, requestRegisterOtp } from '../../../services/api';
import { s } from '../../../styles/generated/styles';
import { useAuthForm } from '../useAuthForm';
import { validateRegisterOtp, type RegisterOtpValues } from '../validation';
import { ShellNote } from './AuthPageShell';
import { LoginField } from './LoginField';
import { RegisterLayout, RegisterSubmitButton } from './RegisterLayout';

export type RegisterOtpChallenge = {
  fullName: string;
  email: string;
  password: string;
  challengeToken: string;
  maskedEmail: string;
  resendAfter: number;
  deliveryMode: 'smtp' | 'dev_log' | 'test';
};

const initialValues: RegisterOtpValues = { otp: '' };

export function RegisterOtpStep({
  challenge,
  onChallengeUpdated,
  onBack,
}: {
  challenge: RegisterOtpChallenge;
  onChallengeUpdated: (next: RegisterOtpChallenge) => void;
  onBack: () => void;
}) {
  const [cooldown, setCooldown] = useState(challenge.resendAfter);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown(current => (current <= 1 ? 0 : current - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const { values, errors, setField, submit, busy, error } = useAuthForm(
    initialValues,
    validateRegisterOtp,
    async formValues => {
      await confirmRegisterOtp(challenge.challengeToken, formValues.otp);
      Alert.alert('Đăng ký thành công', 'Tài khoản đã được xác thực. Hãy đăng nhập để tiếp tục.');
      router.replace('/login');
    },
  );

  async function resendOtp() {
    if (sending || cooldown > 0) return;
    setSending(true);
    setSendError('');
    try {
      const res = await requestRegisterOtp(challenge.fullName, challenge.email, challenge.password);
      onChallengeUpdated({
        ...challenge,
        challengeToken: res.challenge_token,
        maskedEmail: res.masked_email,
        resendAfter: res.resend_after,
        deliveryMode: res.delivery_mode,
      });
      setCooldown(res.resend_after);
    } catch (err) {
      if (err instanceof ApiError && err.status === 429 && err.code === 'otp_cooldown') {
        const seconds = Number.parseInt(err.retryAfter ?? '', 10);
        if (Number.isFinite(seconds) && seconds > 0) setCooldown(seconds);
      }
      setSendError(err instanceof Error ? err.message : 'Không thể gửi lại mã OTP lúc này.');
    } finally {
      setSending(false);
    }
  }

  const visibleError = error || sendError;
  const resendDisabled = sending || cooldown > 0;

  return (
    <RegisterLayout
      title="Nhập mã OTP"
      subtitle={`Mã 6 chữ số đã được gửi tới ${challenge.maskedEmail}. Hãy kiểm tra cả mục thư rác. Mã có hiệu lực trong 5 phút.`}
      onBack={onBack}
    >
      <LoginField
        label="Mã OTP"
        icon="shield"
        placeholder="Nhập 6 chữ số"
        keyboardType="number-pad"
        maxLength={6}
        value={values.otp}
        error={errors.otp}
        onChangeText={value => setField('otp', value.replace(/\D/g, '').slice(0, 6))}
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
      />

      {challenge.deliveryMode === 'dev_log' && (
        <ShellNote text="Chế độ thử nghiệm chưa cấu hình SMTP: xem mã OTP trong terminal Backend." />
      )}

      {!!visibleError && (
        <Text accessibilityRole="alert" style={s.shellError}>
          {visibleError}
        </Text>
      )}

      <RegisterSubmitButton
        title={busy ? 'Đang xác nhận…' : 'Xác nhận tạo tài khoản'}
        icon="check"
        busy={busy}
        onPress={() => void submit()}
      />

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: resendDisabled }}
        disabled={resendDisabled}
        onPress={() => void resendOtp()}
        style={({ pressed }) => [s.shellTextButton, pressed && s.shellPressed]}
      >
        <Text style={[s.shellLinkText, resendDisabled && s.shellLinkDisabled]}>
          {sending
            ? 'Đang gửi lại…'
            : cooldown > 0
              ? `Gửi lại mã (${cooldown}s)`
              : 'Gửi lại mã OTP'}
        </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        onPress={onBack}
        style={({ pressed }) => [s.shellTextButton, pressed && s.shellPressed]}
      >
        <Icon name="arrow-left" size={17} color="#033d28" />
        <Text style={s.shellLinkText}>Quay lại sửa thông tin</Text>
      </Pressable>
    </RegisterLayout>
  );
}
