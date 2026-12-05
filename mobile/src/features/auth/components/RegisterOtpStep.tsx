import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Alert, Pressable, Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { ApiError, confirmRegisterOtp, requestRegisterOtp } from '../../../services/api';
import { s } from '../../../styles/generated/styles';
import { authThemes } from '../authTheme';
import { useAuthForm } from '../useAuthForm';
import { validateRegisterOtp, type RegisterOtpValues } from '../validation';
import { AuthField } from './AuthField';
import { AuthSecurityNote, AuthSubmitButton } from './AuthLayout';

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
    <View>
      <View style={s.forgotStatus}>
        <Icon name="check-circle" size={16} color={authThemes.register.link} />
        <Text style={s.forgotStatusText}>Đã gửi mã OTP 6 số</Text>
      </View>
      <View style={s.forgotEmail}>
        <Icon name="mail" size={19} color={authThemes.register.link} />
        <Text numberOfLines={1} style={s.forgotEmailText}>
          {challenge.maskedEmail}
        </Text>
      </View>
      <Text style={s.forgotMessage}>
        Nhập mã xác thực trong email (kiểm tra cả mục thư rác). Mã có hiệu lực trong 5 phút.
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
        onChangeText={value => setField('otp', value.replace(/\D/g, '').slice(0, 6))}
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
      />

      {challenge.deliveryMode === 'dev_log' && (
        <View style={s.pwNote}>
          <Icon name="info" size={15} color="#4b5563" />
          <Text style={s.pwNoteText}>
            Chế độ thử nghiệm chưa cấu hình SMTP: xem mã OTP trong terminal Backend.
          </Text>
        </View>
      )}

      {!!visibleError && (
        <Text accessibilityRole="alert" style={s.error}>
          {visibleError}
        </Text>
      )}

      <AuthSubmitButton
        variant="register"
        title={busy ? 'Đang xác nhận…' : 'Xác nhận tạo tài khoản'}
        disabled={busy}
        onPress={() => void submit()}
      />

      <Pressable
        accessibilityRole="button"
        disabled={resendDisabled}
        onPress={() => void resendOtp()}
        style={({ pressed }) => [
          s.forgotResend,
          resendDisabled && s.pwOtpResendDisabled,
          pressed && !resendDisabled && s.authPagePressed,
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

      <Pressable accessibilityRole="button" style={s.forgotBack} onPress={onBack}>
        <Icon name="arrow-left" size={17} color={authThemes.register.link} />
        <Text style={s.forgotBackText}>Quay lại sửa thông tin</Text>
      </Pressable>

      <AuthSecurityNote variant="register" />
    </View>
  );
}
