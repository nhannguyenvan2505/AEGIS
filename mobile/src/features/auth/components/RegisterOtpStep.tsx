import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { authThemes } from '../authTheme';
import { validateOtp } from '../validation';
import { AuthField } from './AuthField';
import { AuthSubmitButton } from './AuthLayout';

const theme = authThemes.register;
// Resend sits small on the left, the main action fills the rest of the row.
const local = StyleSheet.create({
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Fixed width so the row does not shift while the countdown text changes.
  resend: { width: 112, height: 48, marginTop: 6, paddingVertical: 0, paddingHorizontal: 8, borderRadius: 24 },
  resendText: { fontSize: 13, textAlign: 'center', fontVariant: ['tabular-nums'] },
  confirm: { flex: 1 },
});

type Props = {
  maskedEmail: string;
  deliveryMode?: 'smtp' | 'dev_log' | 'test';
  cooldown: number;
  sending: boolean;
  sendError: string;
  onResend: () => void;
  onConfirm: (otp: string) => Promise<void>;
  onEdit: () => void;
};

/** Second sign-up step: the emailed code only proves the address is real; it is not a sign-in. */
export function RegisterOtpStep({
  maskedEmail,
  deliveryMode,
  cooldown,
  sending,
  sendError,
  onResend,
  onConfirm,
  onEdit,
}: Props) {
  const [otp, setOtp] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const otpError = submitted ? validateOtp(otp) : undefined;
  const resendDisabled = sending || busy || cooldown > 0;
  const visibleError = error || sendError;

  async function confirm() {
    if (submitting.current) return;
    setSubmitted(true);
    if (validateOtp(otp)) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await onConfirm(otp.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xác thực mã OTP lúc này.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <View>
      <View style={s.forgotEmail}>
        <Icon name="mail" size={19} color={theme.link} />
        <Text numberOfLines={1} style={s.forgotEmailText}>
          {maskedEmail}
        </Text>
      </View>
      <AuthField
        variant="register"
        label="Mã OTP"
        icon="shield"
        placeholder="Nhập 6 chữ số"
        keyboardType="number-pad"
        maxLength={6}
        value={otp}
        error={otpError}
        onChangeText={value => setOtp(value.replace(/\D/g, '').slice(0, 6))}
        returnKeyType="done"
        onSubmitEditing={() => void confirm()}
      />
      {deliveryMode === 'dev_log' && (
        <View style={s.pwNote}>
          <Icon name="info" size={15} color="#4b5563" />
          <Text style={s.pwNoteText}>Chưa cấu hình SMTP: xem mã trong terminal Backend.</Text>
        </View>
      )}
      {!!visibleError && (
        <Text accessibilityRole="alert" style={s.error}>
          {visibleError}
        </Text>
      )}
      <View style={local.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={resendDisabled}
          onPress={onResend}
          style={({ pressed }) => [
            s.forgotResend,
            local.resend,
            resendDisabled && s.pwOtpResendDisabled,
            pressed && !resendDisabled && s.authPagePressed,
          ]}
        >
          <Text
            numberOfLines={1}
            style={[s.forgotResendText, local.resendText, resendDisabled && s.pwOtpResendTextDisabled]}
          >
            {sending ? 'Đang gửi…' : cooldown > 0 ? `Gửi lại ${cooldown}s` : 'Gửi lại'}
          </Text>
        </Pressable>
        <View style={local.confirm}>
          <AuthSubmitButton
            variant="register"
            title={busy ? 'Đang xác nhận…' : 'Xác nhận'}
            disabled={busy}
            onPress={() => void confirm()}
          />
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={s.forgotBack}
        onPress={onEdit}
      >
        <Icon name="arrow-left" size={17} color={theme.link} />
        <Text style={s.forgotBackText}>Sửa thông tin</Text>
      </Pressable>
    </View>
  );
}
