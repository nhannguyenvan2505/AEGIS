import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { Image, Keyboard, Pressable, Text, View } from 'react-native';
import { useAuth } from '../../../state/AuthContext';
import { s } from '../../../styles/generated/styles';
import { requestGoogleExchangeCode } from '../googleAuth';

export function GoogleLoginButton() {
  const { signInWithGoogleCode, ready } = useAuth();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function onPress() {
    if (inFlight.current || !ready) return;
    Keyboard.dismiss();
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const code = await requestGoogleExchangeCode();
      if (!code) return;
      const { isNewUser } = await signInWithGoogleCode(code);
      router.replace(isNewUser ? '/set-initial-password' : '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể đăng nhập bằng Google lúc này.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const disabled = busy || !ready;

  return (
    <>
      <View style={s.authDivider}>
        <View style={s.authDividerLine} />
        <Text style={s.authDividerText}>hoặc</Text>
        <View style={s.authDividerLine} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy, disabled }}
        disabled={disabled}
        onPress={() => void onPress()}
        style={({ pressed }) => [s.authGoogleButton, (pressed || disabled) && s.authPressed]}
      >
        <Image
          source={require('../../../../assets/icons/logo-google-cutout.png')}
          style={s.authGoogleLogo}
          resizeMode="contain"
          accessible={false}
        />
        <Text style={s.authGoogleText}>
          {busy ? 'Đang kết nối Google…' : 'Đăng nhập với Google'}
        </Text>
      </Pressable>
      {!!error && (
        <Text accessibilityRole="alert" style={s.error}>
          {error}
        </Text>
      )}
    </>
  );
}
