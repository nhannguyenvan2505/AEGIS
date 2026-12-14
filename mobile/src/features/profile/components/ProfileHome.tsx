import type { ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { hectares } from '../../farms/components/FarmUI';
import { useFarmWorkspace } from '../../farms/FarmWorkspace';
import { profileName, type PersonalProfile } from '../profileModel';
import { ProfileAvatar } from './ProfileUI';

/** Cover photo behind the avatar and name. */
export function ProfileCover({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Photo credit: assets/images/farm/SOURCES.md */}
      <Image
        source={require('../../../../assets/images/farm/canh-dong.jpg')}
        resizeMode="cover"
        style={s.pfBannerFill}
        accessible={false}
      />
      <View style={[s.pfBannerFill, s.pfBannerWash]} />
      <View style={s.pfBannerBody}>{children}</View>
    </>
  );
}

/** Photo card with the signed-in user; opens the personal information page. */
export function ProfileBanner({
  profile,
  signedIn,
  loading,
  onPress,
}: {
  profile: PersonalProfile;
  signedIn: boolean;
  loading: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID="profile-open-details"
      accessibilityRole="button"
      accessibilityLabel={signedIn ? 'Xem thông tin cá nhân' : 'Đăng nhập'}
      onPress={onPress}
      style={({ pressed }) => [s.pfBanner, pressed && s.profilePressed]}
    >
      <ProfileCover>
        <View style={s.pfAvatarRing}>
          <ProfileAvatar profile={profile} large />
        </View>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={s.pfName}>
          {signedIn ? profileName(profile) : 'Chào bạn!'}
        </Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          ellipsizeMode="middle"
          style={s.pfEmail}
        >
          {signedIn ? profile.email : 'Đăng nhập để quản lý tài khoản'}
        </Text>
        <View style={s.pfBadge}>
          {loading ? (
            <ActivityIndicator color="#05532f" size="small" />
          ) : (
            <>
              <Icon name={signedIn ? 'check-circle' : 'log-in'} size={16} color="#05532f" />
              <Text style={s.pfBadgeText}>{signedIn ? 'Đã đăng nhập' : 'Đăng nhập'}</Text>
            </>
          )}
        </View>
      </ProfileCover>
    </Pressable>
  );
}

/** Totals of the user's own farms; hidden until they have loaded. */
export function ProfileTotals() {
  const { farms, loaded } = useFarmWorkspace();
  if (!loaded) return null;
  const plots = farms.reduce((total, farm) => total + farm.plot_count, 0);
  const area = farms.reduce((total, farm) => total + farm.area_ha, 0);
  // Plots without an area are not in the sum, so say the total is incomplete.
  const partial = farms.some(farm => farm.plots_without_area > 0);
  const totals = [
    { label: 'Nông trại', value: String(farms.length) },
    { label: 'Ruộng', value: String(plots) },
    { label: partial ? 'Diện tích đã nhập' : 'Diện tích', value: hectares(area) },
  ];
  return (
    <View style={s.pfTotals}>
      {totals.map((item, index) => (
        <View key={item.label} style={[s.pfTotal, index > 0 && s.pfTotalDivider]}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={s.pfTotalValue}>
            {item.value}
          </Text>
          <Text style={s.pfTotalLabel}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}
