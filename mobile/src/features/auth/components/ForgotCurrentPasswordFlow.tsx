import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { Icon } from '../../../components/Design';
import {
  ApiError,
  confirmChangePasswordOtp,
  requestChangePasswordOtp,
} from '../../../services/api';
import { useAuth } from '../../../state/AuthContext';
import { s } from '../../../styles/generated/styles';
import { ProfileButton } from '../../profile/components/ProfileUI';
import { AuthField } from './AuthField';
import { PasswordRulesChecklist, PasswordStrengthMeter } from './PasswordStrengthBlock';
import { useAuthForm } from '../useAuthForm';
import { validateOtpChangePassword, type OtpChangePasswordValues } from '../validation';

const initialValues: OtpChangePasswordValues = {
  otp: '',
  newPassword: '',
  confirmPassword: '',
};

function maskEmailAddress(email: string) {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const maskedLocal = local.length <= 1 ? '*' : `${local[0]}***`;
  return `${maskedLocal}@${domain}`;
}

export function ForgotCurrentPasswordFlow({ onBack }: { onBack: () => void }) {
  const { session, expireSession } = useAuth();
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [maskedEmail, setMaskedEmail] = useState(() =>
    session?.user.email ? maskEmailAddress(session.user.email) : '***',
  );
  const [deliveryMode, setDeliveryMode] = useState<'smtp' | 'dev_log' | 'test'>();
  const [cooldown, setCooldown] = useState(0);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  const newPasswordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown(current => (current <= 1 ? 0 : current - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  async function handleAuthError(err: unknown) {
    if (err instanceof ApiError && err.status === 401 && err.code === 'unauthorized' && session) {
      await expireSession(session.access_token);
      router.replace('/login');
      return true;
    }
    return false;
  }

  async function sendOtp() {
    if (sending || cooldown > 0) return;
    if (!session?.access_token) {
      setSendError('Vui lòng đăng nhập trước khi xác thực OTP.');
      return;
    }
    setSending(true);
    setSendError('');
    try {
      const res = await requestChangePasswordOtp(session.access_token);
      setMaskedEmail(res.masked_email);
      setDeliveryMode(res.delivery_mode);
      setCooldown(res.resend_after);
      setStep('verify');
    } catch (err) {
      if (await handleAuthError(err)) return;
      if (err instanceof ApiError && err.status === 429 && err.code === 'otp_cooldown') {
        const seconds = Number.parseInt(err.retryAfter ?? '', 10);
        if (Number.isFinite(seconds) && seconds > 0) setCooldown(seconds);
        setStep('verify');
      }
      setSendError(err instanceof Error ? err.message : 'Không thể gửi mã OTP lúc này.');
    } finally {
      setSending(false);
    }
  }

  const { values, errors, setField, submit, busy, error } = useAuthForm(
    initialValues,
    validateOtpChangePassword,
    async formValues => {
      if (!session?.access_token) {
        throw new Error('Vui lòng đăng nhập trước khi đổi mật khẩu.');
      }
      try {
        await confirmChangePasswordOtp(
          session.access_token,
          formValues.otp,
          formValues.newPassword,
        );
      } catch (err) {
        if (await handleAuthError(err)) return;
        throw err;
      }
      Alert.alert('Đổi mật khẩu', 'Mật khẩu đã được cập nhật thành công.');
      router.replace('/profile');
    },
  );

  const visibleError = error || sendError;

  if (step === 'request') {
    return (
      <>
        <View style={s.profileCard}>
          <Text style={s.pwOtpCardTitle}>Xác thực qua mã OTP email</Text>
          <Text style={s.pwOtpCardDesc}>
            Hệ thống sẽ gửi mã xác thực 6 chữ số tới email đã đăng ký của tài khoản. Mã có hiệu lực
            trong 5 phút.
          </Text>
          <View style={s.forgotEmail}>
            <Icon name="mail" size={19} color="#15803d" />
            <Text numberOfLines={1} style={s.forgotEmailText}>
              {maskedEmail}
            </Text>
          </View>
          {!!sendError && (
            <Text accessibilityRole="alert" style={s.error}>
              {sendError}
            </Text>
          )}
        </View>
        <ProfileButton
          title={sending ? 'Đang gửi mã…' : 'Gửi mã OTP'}
          busy={sending}
          onPress={() => void sendOtp()}
        />
        <Pressable accessibilityRole="button" style={s.forgotBack} onPress={onBack}>
          <Icon name="arrow-left" size={17} color="#15803d" />
          <Text style={s.forgotBackText}>Quay lại nhập mật khẩu hiện tại</Text>
        </Pressable>
      </>
    );
  }

  return (
    <>
      <View style={s.profileCard}>
        <View style={s.forgotStatus}>
          <Icon name="check-circle" size={15} color="#15803d" />
          <Text style={s.forgotStatusText}>Đã gửi mã OTP 6 số</Text>
        </View>
        <View style={s.forgotEmail}>
          <Icon name="mail" size={19} color="#15803d" />
          <Text numberOfLines={1} style={s.forgotEmailText}>
            {maskedEmail}
          </Text>
        </View>
        <AuthField
          label="Mã OTP"
          icon="shield"
          placeholder="Nhập 6 chữ số"
          keyboardType="number-pad"
          maxLength={6}
          value={values.otp}
          error={errors.otp}
          onChangeText={value => setField('otp', value.replace(/\D/g, '').slice(0, 6))}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => newPasswordRef.current?.focus()}
        />
        <View style={s.pwDivider} />
        <AuthField
          ref={newPasswordRef}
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
      </View>

      {deliveryMode === 'dev_log' && (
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

      <ProfileButton
        title={busy ? 'Đang xác nhận…' : 'Xác nhận đổi mật khẩu'}
        busy={busy}
        onPress={() => void submit()}
      />

      <Pressable
        accessibilityRole="button"
        disabled={sending || cooldown > 0}
        onPress={() => void sendOtp()}
        style={({ pressed }) => [
          s.forgotResend,
          (sending || cooldown > 0) && s.pwOtpResendDisabled,
          pressed && !(sending || cooldown > 0) && s.authPagePressed,
        ]}
      >
        <Text
          style={[
            s.forgotResendText,
            (sending || cooldown > 0) && s.pwOtpResendTextDisabled,
          ]}
        >
          {sending
            ? 'Đang gửi lại…'
            : cooldown > 0
              ? `Gửi lại mã (${cooldown}s)`
              : 'Gửi lại mã OTP'}
        </Text>
      </Pressable>

      <Pressable accessibilityRole="button" style={s.forgotBack} onPress={onBack}>
        <Icon name="arrow-left" size={17} color="#15803d" />
        <Text style={s.forgotBackText}>Quay lại nhập mật khẩu hiện tại</Text>
      </Pressable>
    </>
  );
}
