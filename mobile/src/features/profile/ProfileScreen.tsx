import { useState } from 'react';
import { router } from 'expo-router';
import { Switch, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { useAuth } from '../../state/AuthContext';
import { useDemo } from '../../state/DemoContext';
import { s } from '../../styles/generated/styles';
import { useProfile } from './ProfileContext';
import { ImageConsentToggle } from './components/ImageConsentToggle';
import { ProfileBanner, ProfileTotals } from './components/ProfileHome';
import {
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
  const [sheet, setSheet] = useState<'notifications' | 'consent' | 'help'>();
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
    <ProfilePage title="Cá nhân" eyebrow="TÀI KHOẢN CỦA TÔI" onHelp={() => setSheet('help')}>
      <ProfileBanner
        profile={profile}
        signedIn={!!session}
        loading={!ready || loading}
        onPress={() => router.push(session ? '/profile/details' : '/login')}
      />
      {!!session && <ProfileTotals />}
      {!!error && (
        <>
          <ProfileNotice message={error} />
          <ProfileButton title="Tải lại hồ sơ" outline onPress={reload} />
        </>
      )}
      <View>
        <ProfileSetting
          title="Thông tin cá nhân"
          subtitle="Họ tên, email và số điện thoại"
          icon="person"
          onPress={() => router.push(session ? '/profile/details' : '/login')}
        />
        <ProfileSetting
          title="Báo cáo thống kê"
          subtitle="Tổng quan ruộng và mùa vụ"
          icon="stats-chart"
          testID="profile-reports"
          onPress={() => router.push('/reports')}
        />
        <ProfileSetting
          title="Lịch sử quét lá"
          subtitle="Xem lại các lần kiểm tra bệnh"
          icon="time"
          onPress={() => router.push('/history')}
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
        {!!session && (
          <ProfileSetting
            title="Góp ảnh cải thiện AI"
            subtitle="Cho phép dùng ảnh quét để huấn luyện"
            icon="camera"
            testID="profile-image-consent"
            onPress={() => setSheet('consent')}
          />
        )}
        <ProfileSetting
          title="Hỗ trợ & giới thiệu"
          subtitle="Góp ý và thông tin về AEGIS"
          icon="information-circle"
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
          title={
            sheet === 'notifications'
              ? 'Cài đặt thông báo'
              : sheet === 'consent'
                ? 'Góp ảnh cải thiện AI'
                : 'Hỗ trợ & giới thiệu'
          }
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
          {sheet === 'consent' && session && <ImageConsentToggle token={session.access_token} />}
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
