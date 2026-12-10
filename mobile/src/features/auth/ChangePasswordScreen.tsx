import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { Icon } from '../../components/Design';
import { ApiError, changePassword } from '../../services/api';
import { useAuth } from '../../state/AuthContext';
import { ProfileButton, ProfilePage } from '../profile/components/ProfileUI';
import { s } from '../../styles/generated/styles';
import { AuthField } from './components/AuthField';
import { ForgotCurrentPasswordFlow } from './components/ForgotCurrentPasswordFlow';
import {
  PasswordRulesChecklist,
  PasswordStrengthMeter,
} from './components/PasswordStrengthBlock';
import { useAuthForm } from './useAuthForm';
import { validateChangePassword, type ChangePasswordValues } from './validation';

const initialValues: ChangePasswordValues = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
};

export function ChangePasswordScreen() {
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const newPasswordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);
  const { session, expireSession } = useAuth();
  const { values, errors, setField, submit, busy, error } = useAuthForm(
    initialValues,
    validateChangePassword,
    async formValues => {
      if (!session?.access_token) {
        throw new Error('Vui lòng đăng nhập trước khi đổi mật khẩu.');
      }
      try {
        await changePassword(
          session.access_token,
          formValues.currentPassword,
          formValues.newPassword,
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 401 && err.code === 'unauthorized') {
          await expireSession(session.access_token);
          router.replace('/login');
          return;
        }
        throw err;
      }
      Alert.alert('Đổi mật khẩu', 'Mật khẩu đã được cập nhật.');
      router.replace('/profile');
    },
  );

  return (
    <ProfilePage title="Đổi mật khẩu" backTo="/profile" form>
      <View style={s.pwHero}>
        <View style={s.pwHeroIcon}>
          <Icon name="shield" size={26} color="#ffffff" />
        </View>
        <View style={s.profileGrow}>
          <Text style={s.pwHeroTitle}>Bảo vệ tài khoản</Text>
          <Text style={s.pwHeroText}>
            Dùng mật khẩu dài, khó đoán và không dùng lại ở nơi khác.
          </Text>
        </View>
      </View>

      {mode === 'otp' ? (
        <ForgotCurrentPasswordFlow onBack={() => setMode('password')} />
      ) : (
        <>
          <View style={s.profileCard}>
            <AuthField
              label="Mật khẩu hiện tại"
              icon="lock"
              placeholder="Mật khẩu hiện tại"
              password
              value={values.currentPassword}
              error={errors.currentPassword}
              onChangeText={value => setField('currentPassword', value)}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => newPasswordRef.current?.focus()}
            />
            <View style={s.pwForgotRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Quên mật khẩu hiện tại? Xác thực qua OTP"
                style={({ pressed }) => [s.pwForgotLink, pressed && s.authPagePressed]}
                onPress={() => setMode('otp')}
              >
                <Icon name="mail" size={14} color="#15803d" />
                <Text style={s.pwForgotLinkText}>Quên mật khẩu hiện tại?</Text>
              </Pressable>
            </View>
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

          <View style={s.pfNote}>
            <Icon name="info" size={18} color="#0b6a99" />
            <Text style={s.pfNoteText}>Nên chọn mật khẩu khác với mật khẩu cũ.</Text>
          </View>

          {!!error && (
            <Text accessibilityRole="alert" style={s.error}>
              {error}
            </Text>
          )}
          <ProfileButton
            title={busy ? 'Đang lưu…' : 'Đổi mật khẩu'}
            icon="check"
            busy={busy}
            onPress={() => void submit()}
          />
        </>
      )}
    </ProfilePage>
  );
}
