import { useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, Switch, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { useAuth } from '../../state/AuthContext';
import { useDemo } from '../../state/DemoContext';
import { s } from '../../styles/generated/styles';
import { useProfile } from './ProfileContext';
import { profileName } from './profileModel';
import {
  ProfileAvatar,
  ProfileButton,
  ProfileNotice,
  ProfilePage,
  ProfileSetting,
  ProfileSheet,
  profileColors,
} from './components/ProfileUI';

export function ProfileScreen() {
  const { session, ready, signOut } = useAuth();
  const { profile, loading, error, reload } = useProfile();
  const { reset } = useDemo();
  const [sheet, setSheet] = useState<'notifications' | 'help'>();
  const [notifications, setNotifications] = useState(true);
  const [reminders, setReminders] = useState(true);
  const [busy, setBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  async function logout() {
    if (busy) return;
    setBusy(true);
    setLogoutError('');
    try {
      await signOut();
      reset();
      router.dismissAll();
      router.replace('/login');
    } catch {
      setLogoutError('Chưa thể đăng xuất. Vui lòng kiểm tra kết nối và thử lại.');
      setBusy(false);
    }
  }
  return (
    <ProfilePage title="Tài khoản" onHelp={() => setSheet('help')}>
      <Pressable
        testID="profile-open-details"
        accessibilityRole="button"
        accessibilityLabel="Xem thông tin cá nhân"
        onPress={() => router.push(session ? '/profile/details' : '/login')}
        style={({ pressed }) => [s.profileIdentity, pressed && s.profilePressed]}
      >
        <View style={s.profileIdentityRing}>
          <ProfileAvatar profile={profile} />
        </View>
        <Text numberOfLines={1} style={s.profileIdentityName}>
          {session ? profileName(profile) : 'Chào bạn!'}
        </Text>
        <Text numberOfLines={1} style={s.profileIdentityEmail}>
          {session ? profile.email : 'Đăng nhập để quản lý tài khoản'}
        </Text>
        <View style={s.profileIdentityAction}>
          {!ready || loading ? (
            <ActivityIndicator color={profileColors.teal} size="small" />
          ) : (
            <>
              <Text style={s.profileIdentityActionText}>{session ? 'Xem hồ sơ' : 'Đăng nhập'}</Text>
              <Icon name="chevron-right" color={profileColors.teal} size={14} />
            </>
          )}
        </View>
      </Pressable>
      {!!error && (
        <>
          <ProfileNotice message={error} />
          <ProfileButton title="Tải lại hồ sơ" outline onPress={reload} />
        </>
      )}
      <View style={s.profileMenu}>
        <ProfileSetting
          title="Báo cáo thống kê"
          subtitle="Tổng quan ruộng và mùa vụ"
          icon="stats-chart"
          testID="profile-reports"
          onPress={() => router.push('/reports')}
        />
        <ProfileSetting
          title="Đổi mật khẩu"
          subtitle="Cập nhật mật khẩu đăng nhập"
          icon="lock-closed"
          onPress={() => router.push('/change-password')}
        />
        <ProfileSetting
          title="Cài đặt thông báo"
          subtitle="Quản lý cảnh báo và nhắc nhở"
          icon="notifications"
          onPress={() => setSheet('notifications')}
        />
        <ProfileSetting
          title="Hỗ trợ & giới thiệu"
          subtitle="Góp ý và thông tin về AEGIS"
          icon="information-circle"
          last
          onPress={() => setSheet('help')}
        />
      </View>
      {!!logoutError && <ProfileNotice message={logoutError} />}
      <ProfileButton
        title={session ? 'Đăng xuất' : 'Đăng nhập'}
        icon={session ? 'log-out' : 'log-in'}
        outline
        danger={!!session}
        busy={busy}
        disabled={!ready}
        onPress={() => (session ? void logout() : router.push('/login'))}
      />

      {sheet && (
        <ProfileSheet
          title={sheet === 'notifications' ? 'Cài đặt thông báo' : 'Hỗ trợ & giới thiệu'}
          onClose={() => setSheet(undefined)}
        >
          {sheet === 'notifications' && (
            <>
              <Text style={s.profileMuted}>
                Chọn loại thông báo bạn muốn theo dõi trong phiên sử dụng này.
              </Text>
              <View style={s.profileToggleRow}>
                <Text style={s.profileSettingTitle}>Cảnh báo của ruộng</Text>
                <Switch
                  accessibilityLabel="Cảnh báo của ruộng"
                  value={notifications}
                  onValueChange={setNotifications}
                  trackColor={{ false: '#d1d5db', true: '#0b7a54' }}
                  thumbColor="#ffffff"
                />
              </View>
              <View style={s.profileToggleRow}>
                <Text style={s.profileSettingTitle}>Nhắc nhở chăm sóc</Text>
                <Switch
                  accessibilityLabel="Nhắc nhở chăm sóc"
                  value={reminders}
                  onValueChange={setReminders}
                  trackColor={{ false: '#d1d5db', true: '#0b7a54' }}
                  thumbColor="#ffffff"
                />
              </View>
            </>
          )}
          {sheet === 'help' && (
            <>
              <View style={s.profileAbout}>
                <View style={s.profileAboutIcon}>
                  <Icon name="shield" color={profileColors.green} size={24} />
                </View>
                <View style={s.profileGrow}>
                  <Text style={s.profileTitleDark}>AEGIS</Text>
                  <Text style={s.profileMuted}>
                    Đồng hành cùng bạn chăm sóc ruộng lúa, theo dõi môi trường và nhận cảnh báo sớm
                    cho mùa vụ.
                  </Text>
                </View>
              </View>
              <View style={s.profileSupport}>
                <Text style={s.profileSettingTitle}>Hỗ trợ / góp ý</Text>
                <Text style={s.profileMuted}>
                  Khi cần hỗ trợ, hãy ghi lại màn hình gặp vấn đề, thời gian xảy ra và các bước bạn
                  đã thực hiện để nhóm có thể kiểm tra.
                </Text>
                <Text style={s.profileFootnote}>Nhóm AEGIS · C1SE.21 · Đại học Duy Tân</Text>
              </View>
            </>
          )}
          <ProfileButton title="Đóng" outline onPress={() => setSheet(undefined)} />
        </ProfileSheet>
      )}
    </ProfilePage>
  );
}
