import { forwardRef, useState, type ReactNode } from 'react';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNavigation } from '../../../components/BottomNavigation';
import { colors } from '../../../constants/theme';
import { AppHeader, HeaderIconButton } from '../../../components/AppHeader';
import { PageBackdrop } from '../../../components/PageBackdrop';
import { Icon, type IconName } from '../../../components/Design';
import { VietnameseTextInput } from '../../../components/VietnameseTextInput';
import { SENSOR_COLOR } from '../../dashboard/sensorLook';
import { s } from '../../../styles/generated/styles';
import { profileInitial, profilePhone, type PersonalProfile } from '../profileModel';

export const profileColors = {
  ink: colors.textPrimary,
  muted: colors.textSecondary,
  teal: colors.primary,
  green: colors.primary,
  red: colors.danger,
};

export function ProfilePage({
  title,
  eyebrow = 'TÀI KHOẢN',
  children,
  footer,
  backTo,
  onBack,
  backDisabled = false,
  onHelp,
  form = false,
}: {
  title: string;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
  backTo?: Href;
  onBack?: () => void;
  backDisabled?: boolean;
  onHelp?: () => void;
  form?: boolean;
}) {
  return (
    <SafeAreaView style={s.profilePage}>
      <PageBackdrop />
      <AppHeader
        title={title}
        eyebrow={eyebrow}
        strongEyebrow
        backTo={backTo}
        onBack={
          backTo
            ? (onBack ?? (() => (router.canGoBack() ? router.back() : router.replace(backTo))))
            : undefined
        }
        right={
          onHelp ? (
            <HeaderIconButton icon="help-circle" label="Trợ giúp tài khoản" onPress={onHelp} />
          ) : undefined
        }
      />
      <KeyboardAvoidingView
        style={s.profileKeyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : form ? 'height' : undefined}
      >
        <ScrollView
          contentContainerStyle={[s.profileScroll, !!footer && s.profileScrollAboveFooter]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={form ? 'on-drag' : 'none'}
          showsVerticalScrollIndicator={false}
        >
          <View style={s.profileColumn}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
      {!!footer && (
        <View style={s.profileFooter}>
          <View style={s.profileFooterColumn}>{footer}</View>
        </View>
      )}
      <BottomNavigation />
    </SafeAreaView>
  );
}

export function ProfileAvatar({
  profile,
  large = false,
  camera = false,
}: {
  profile: PersonalProfile;
  large?: boolean;
  camera?: boolean;
}) {
  const [failedUri, setFailedUri] = useState<string>();
  return (
    <View style={[s.profileAvatar, large && s.profileAvatarLarge]}>
      {profile.avatarUri && failedUri !== profile.avatarUri ? (
        <Image
          source={{ uri: profile.avatarUri }}
          accessibilityLabel="Ảnh đại diện"
          style={s.profileAvatarImage}
          onError={() => setFailedUri(profile.avatarUri!)}
        />
      ) : (
        <Text style={[s.profileAvatarInitial, large && s.profileAvatarInitialLarge]}>
          {profileInitial(profile)}
        </Text>
      )}
      {camera && (
        <View style={s.profileAvatarCamera}>
          <Icon name="camera" size={13} color="#ffffff" />
        </View>
      )}
    </View>
  );
}

export function ProfileCard({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={s.profileCard}>
      {title && (
        <Text accessibilityRole="header" style={s.profileCardTitle}>
          {title}
        </Text>
      )}
      {children}
    </View>
  );
}

export function ProfileSetting({
  title,
  subtitle,
  icon,
  onPress,
  color = SENSOR_COLOR,
  tint = '#dcf3e3',
  testID,
}: {
  title: string;
  subtitle?: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  /** Icon colour and the tile behind it. */
  color?: string;
  tint?: string;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [s.profileSetting, pressed && s.profilePressed]}
    >
      <View style={[s.profileSettingIcon, { backgroundColor: tint }]}>
        <Ionicons name={icon} size={22} color={color} />
      </View>
      <View style={s.profileGrow}>
        <Text style={s.profileSettingTitle}>{title}</Text>
        {subtitle && <Text style={s.profileSettingSubtitle}>{subtitle}</Text>}
      </View>
      <Icon name="chevron-right" size={20} color={profileColors.muted} />
    </Pressable>
  );
}

export function ProfileButton({
  title,
  onPress,
  icon,
  outline = false,
  danger = false,
  busy = false,
  disabled = false,
  testID,
}: {
  title: string;
  onPress: () => void;
  icon?: IconName;
  outline?: boolean;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  testID?: string;
}) {
  const color = danger ? profileColors.red : outline ? '#05532f' : '#ffffff';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.profileButton,
        outline && s.profileButtonOutline,
        danger && s.profileButtonDanger,
        (disabled || busy) && s.profileDisabled,
        pressed && s.profilePressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} size="small" />
      ) : (
        icon && <Icon name={icon} size={19} color={color} />
      )}
      <Text style={[s.profileButtonText, { color }]}>{title}</Text>
    </Pressable>
  );
}

export function ProfileNotice({ message }: { message: string }) {
  return (
    <View style={s.profileNotice} accessibilityRole="alert">
      <Icon name="alert-circle" size={19} color={profileColors.red} />
      <Text style={s.profileNoticeText}>{message}</Text>
    </View>
  );
}

export function ProfileFacts({ profile }: { profile: PersonalProfile }) {
  return (
    <View style={s.profileFacts}>
      {[
        ['Họ và tên', profile.fullName || 'Chưa cập nhật', 'user'],
        ['Email', profile.email || 'Chưa cập nhật', 'mail'],
        ['Số điện thoại', profilePhone(profile.phone), 'phone'],
      ].map(([label, value, icon]) => (
        <View key={label} style={s.profileFact}>
          <View style={s.profileSettingIcon}>
            <Icon name={icon as IconName} size={20} color="#0a7544" />
          </View>
          <View style={s.profileGrow}>
            <Text style={s.profileFactLabel}>{label}</Text>
            {/* One line: shrinks first, then cuts the middle of an email so the domain stays. */}
            <Text
              style={s.profileFactValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              ellipsizeMode={icon === 'mail' ? 'middle' : 'tail'}
            >
              {value}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

export function ProfileSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.profileModal}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Đóng bảng lựa chọn"
          style={s.profileBackdrop}
          onPress={onClose}
        />
        <SafeAreaView edges={['bottom']} style={s.profileSheet} accessibilityViewIsModal>
          <View style={s.profileSheetHandle} />
          <ScrollView
            contentContainerStyle={s.profileSheetContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <Text accessibilityRole="header" style={s.profileCardTitle}>
              {title}
            </Text>
            {children}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export const ProfileField = forwardRef<
  TextInput,
  TextInputProps & { label: string; icon: IconName; error?: string; locked?: boolean }
>(function ProfileField({ label, icon, error, locked = false, ...props }, ref) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={s.profileField}>
      <Text style={s.profileFieldLabel}>
        {label} <Text style={s.profileRequired}>*</Text>
      </Text>
      <View
        style={[
          s.profileInputRow,
          focused && s.profileInputFocused,
          locked && s.profileInputReadOnly,
          !!error && s.profileInputError,
        ]}
      >
        <Icon name={icon} size={19} color={error ? profileColors.red : profileColors.muted} />
        {locked ? (
          // Plain text, not an input: a long value shrinks to stay whole on one line.
          <Text
            testID={props.testID}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            accessibilityLabel={`${label}: ${props.value}`}
            accessibilityHint="Email đăng nhập, không thể chỉnh sửa"
            style={[s.profileInput, s.profileReadOnlyText]}
          >
            {props.value}
          </Text>
        ) : (
          <VietnameseTextInput
            {...props}
            ref={ref}
            accessibilityLabel={label}
            placeholderTextColor="#9ca3af"
            selectionColor={profileColors.teal}
            onFocus={event => {
              setFocused(true);
              props.onFocus?.(event);
            }}
            onBlur={event => {
              setFocused(false);
              props.onBlur?.(event);
            }}
            style={s.profileInput}
          />
        )}
        {locked && <Icon name="lock" size={16} color={profileColors.muted} />}
        {!!error && <Icon name="alert-circle" size={18} color={profileColors.red} />}
      </View>
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={s.profileFieldError}>
          {error}
        </Text>
      )}
    </View>
  );
});
