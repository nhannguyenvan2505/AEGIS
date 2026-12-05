import { useRef } from 'react';
import { Redirect, router } from 'expo-router';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { Icon } from '../../components/Design';
import { ApiError, setInitialGooglePassword } from '../../services/api';
import { useAuth } from '../../state/AuthContext';
import { s } from '../../styles/generated/styles';
import { authThemes } from './authTheme';
import { AuthField } from './components/AuthField';
import { AuthLayout, AuthSecurityNote, AuthSubmitButton } from './components/AuthLayout';
import { PasswordRulesChecklist, PasswordStrengthMeter } from './components/PasswordStrengthBlock';
import { useAuthForm } from './useAuthForm';
import { validateInitialPassword, type InitialPasswordValues } from './validation';

const initialValues: InitialPasswordValues = {
  newPassword: '',
  confirmPassword: '',
};

export function SetInitialPasswordScreen() {
  const confirmRef = useRef<TextInput>(null);
  const { session, pendingPasswordSetupToken, clearPendingPasswordSetup, expireSession } = useAuth();

  const { values, errors, setField, submit, busy, error } = useAuthForm(
    initialValues,
    validateInitialPassword,
    async formValues => {
      if (!session?.access_token || !pendingPasswordSetupToken) {
        clearPendingPasswordSetup();
        router.replace('/');
        return;
      }
      try {
        await setInitialGooglePassword(
          session.access_token,
          pendingPasswordSetupToken,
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
      clearPendingPasswordSetup();
      Alert.alert(
        'Đã tạo mật khẩu',
        'Lần sau bạn có thể đăng nhập bằng Email + Mật khẩu hoặc tiếp tục dùng Google.',
      );
      router.replace('/');
    },
  );

  if (!session) return <Redirect href="/login" />;
  if (!pendingPasswordSetupToken) return <Redirect href="/" />;

  function skipSetup() {
    clearPendingPasswordSetup();
    router.replace('/');
  }

  return (
    <AuthLayout
      variant="register"
      title="Tạo mật khẩu"
      description="Thiết lập mật khẩu để đăng nhập bằng email bất cứ lúc nào, hoặc bỏ qua để vào app ngay."
    >
      <View>
        <View style={s.forgotEmail}>
          <Icon name="mail" size={19} color={authThemes.register.link} />
          <Text numberOfLines={1} style={s.forgotEmailText}>
            {session.user.email}
          </Text>
        </View>
        <AuthField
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
          label="Xác nhận mật khẩu"
          icon="check"
          placeholder="Nhập lại mật khẩu"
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
        {!!error && (
          <Text accessibilityRole="alert" style={s.error}>
            {error}
          </Text>
        )}
        <AuthSubmitButton
          variant="register"
          title={busy ? 'Đang lưu…' : 'Lưu mật khẩu & Vào app'}
          disabled={busy}
          onPress={() => void submit()}
        />
        <Pressable accessibilityRole="button" style={s.forgotBack} onPress={skipSetup}>
          <Text style={s.forgotBackText}>Bỏ qua để vào app ngay</Text>
          <Icon name="arrow-right" size={17} color={authThemes.register.link} />
        </Pressable>
        <AuthSecurityNote variant="register" />
      </View>
    </AuthLayout>
  );
}
