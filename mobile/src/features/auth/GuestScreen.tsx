import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import { keepSize } from '../../styles/scale';
import { AuthPageShell, ShellNote } from './components/AuthPageShell';
import { LoginHero } from './components/LoginHero';

function GuestRow({
  icon,
  title,
  text,
  onPress,
}: {
  icon: IconName;
  title: string;
  text: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [s.guestRow, pressed && s.shellPressed]}
    >
      <View style={s.guestRowIcon}>
        <Icon name={icon} size={24} color="#033d28" />
      </View>
      <View style={s.guestRowBody}>
        <Text maxFontSizeMultiplier={keepSize(1.3)} style={s.guestRowTitle}>
          {title}
        </Text>
        <Text maxFontSizeMultiplier={keepSize(1.3)} style={s.guestRowText}>
          {text}
        </Text>
      </View>
      <Icon name="chevron-right" size={20} color="#4f5f57" />
    </Pressable>
  );
}

export function GuestScreen() {
  return (
    <AuthPageShell
      eyebrow="AEGIS / TRẢI NGHIỆM"
      title="Chế độ khách"
      actionTitle="Đăng nhập"
      actionIcon="log-in"
      onAction={() => router.dismissTo('/login')}
    >
      <View style={s.guestHero}>
        <LoginHero
          height={240}
          topInset={0}
          title="Xem thử AEGIS"
          text="Bạn có thể xem ruộng mẫu mà không cần đăng nhập."
        />
      </View>
      <GuestRow
        icon="map"
        title="Xem ruộng mẫu"
        text="Dữ liệu minh họa"
        onPress={() => router.replace('/')}
      />
      <GuestRow
        icon="camera"
        title="Thử quét lá"
        text="Cần đăng nhập để phân tích ảnh"
        onPress={() => router.push('/diagnosis')}
      />
      <View style={s.guestNote}>
        <ShellNote text="Đăng nhập để lưu lần quét, thêm ruộng và nhận cảnh báo." />
      </View>
    </AuthPageShell>
  );
}
