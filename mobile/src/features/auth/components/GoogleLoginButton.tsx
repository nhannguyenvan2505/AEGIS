import { Image, Pressable, Text, View } from 'react-native';
import { s } from '../../../styles/generated/styles';
import { handleGoogleLogin } from '../authActions';

export function GoogleLoginButton() {
  return (
    <>
      <View style={s.authDivider}>
        <View style={s.authDividerLine} />
        <Text style={s.authDividerText}>hoặc</Text>
        <View style={s.authDividerLine} />
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={handleGoogleLogin}
        style={({ pressed }) => [s.authGoogleButton, pressed && s.authPressed]}
      >
        <Image
          source={require('../../../../assets/icons/logo-google-cutout.png')}
          style={s.authGoogleLogo}
          resizeMode="contain"
          accessible={false}
        />
        <Text style={s.authGoogleText}>Đăng nhập với Google</Text>
      </Pressable>
    </>
  );
}
