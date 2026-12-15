import { useEffect, useRef, useState, type ReactNode } from 'react';
import { router, type Href } from 'expo-router';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNavigation } from '../../../components/BottomNavigation';
import { colors } from '../../../constants/theme';
import { AppHeader } from '../../../components/AppHeader';
import { PageBackdrop } from '../../../components/PageBackdrop';
import { Icon, type IconName } from '../../../components/Design';
import { VietnameseTextInput } from '../../../components/VietnameseTextInput';
import { s } from '../../../styles/generated/styles';

export { DeleteFarmDialog, DeletePlotDialog, SeasonConfirmDialog } from './FarmDialogs';

export const farmColors = {
  text: colors.textPrimary,
  muted: colors.textSecondary,
  teal: colors.primary,
  mint: colors.primary,
  border: colors.border,
};
export const hectares = (area: number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(area) + ' ha';

export function FarmPage({
  title,
  root = false,
  backTo = '/farms',
  children,
  refreshing,
  onRefresh,
  headerRight,
  floatingAction,
  eyebrow,
  scrollTopKey,
}: {
  /** The page returns to the top whenever this changes. */
  scrollTopKey?: string;
  /** Green label above the title; the root page has its own. */
  eyebrow?: string;
  headerRight?: ReactNode;
  floatingAction?: ReactNode;
  title: string;
  root?: boolean;
  backTo?: Href;
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const scroll = useRef<ScrollView>(null);
  useEffect(() => {
    if (scrollTopKey) scroll.current?.scrollTo({ y: 0, animated: true });
  }, [scrollTopKey]);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    <SafeAreaView style={s.farmPage}>
      <PageBackdrop />
      <AppHeader
        title={title}
        eyebrow={root ? 'QUẢN LÝ ĐỒNG RUỘNG' : eyebrow}
        strongEyebrow
        avatar={root}
        right={headerRight}
        onBack={
          root
            ? undefined
            : () => {
                Keyboard.dismiss();
                if (router.canGoBack()) router.back();
                else router.replace(backTo);
              }
        }
      />
      <KeyboardAvoidingView
        style={s.farmKeyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[s.farmContent, !!floatingAction && s.farmContentWithFab]}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={!!refreshing}
                onRefresh={onRefresh}
                tintColor={farmColors.teal}
              />
            ) : undefined
          }
        >
          <View style={s.farmColumn}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
      {!keyboardOpen && floatingAction}
      {!keyboardOpen && <BottomNavigation />}
    </SafeAreaView>
  );
}

export function FarmButton({
  title,
  onPress,
  variant = 'mint',
  icon,
  disabled = false,
  testID,
}: {
  title: string;
  onPress: () => void;
  variant?: 'mint' | 'navy' | 'outline' | 'danger' | 'dangerOutline';
  icon?: IconName;
  disabled?: boolean;
  testID?: string;
}) {
  const light = variant === 'mint' || variant === 'navy' || variant === 'danger';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        s.farmButton,
        variant === 'navy' && s.farmButtonNavy,
        variant === 'outline' && s.farmButtonOutline,
        variant === 'danger' && s.farmButtonDanger,
        variant === 'dangerOutline' && s.farmButtonDangerOutline,
        disabled && s.farmDisabled,
        pressed && s.farmPressed,
      ]}
    >
      {icon && <Icon name={icon} size={20} color={light ? '#ffffff' : farmColors.text} />}
      <Text
        style={[
          s.farmButtonText,
          light && s.farmButtonLightText,
          variant === 'dangerOutline' && s.farmDangerText,
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function FarmField({
  label,
  error,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={s.farmField}>
      <Text style={s.farmFieldLabel}>{label}</Text>
      <VietnameseTextInput
        accessibilityLabel={label.replace(' *', '')}
        accessibilityHint={error || (label.endsWith('*') ? 'Bắt buộc' : undefined)}
        placeholderTextColor={farmColors.muted}
        selectionColor={farmColors.teal}
        underlineColorAndroid="transparent"
        autoCorrect={props.autoCorrect ?? false}
        autoCapitalize={props.autoCapitalize ?? 'none'}
        {...props}
        textAlignVertical={props.textAlignVertical ?? (props.multiline ? 'top' : 'center')}
        style={[
          s.farmInput,
          props.multiline ? s.farmTextArea : s.farmInputSingle,
          !!error && s.farmInputInvalid,
        ]}
      />
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={s.farmFieldError}>
          {error}
        </Text>
      )}
    </View>
  );
}

export function FarmIcon({
  large = false,
  add = false,
  icon,
}: {
  large?: boolean;
  add?: boolean;
  icon?: IconName;
}) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[s.farmIcon, large && s.farmLargeIcon]}
    >
      {icon ? (
        <Icon name={icon} size={large ? 30 : 23} color={farmColors.teal} />
      ) : (
        <Image
          source={require('../../../../assets/icons/navigation/house.png')}
          accessible={false}
          resizeMode="contain"
          style={[s.farmHouseImage, large && s.farmLargeHouseImage]}
        />
      )}
      {add && (
        <View style={s.farmIconAdd}>
          <Icon name="plus" size={17} color={farmColors.teal} />
        </View>
      )}
    </View>
  );
}

export function FarmEmpty({
  title,
  description,
  action,
  onPress,
  icon,
}: {
  title: string;
  description: string;
  action?: string;
  onPress?: () => void;
  icon?: IconName;
}) {
  return (
    <View style={[s.farmCard, s.farmEmpty]}>
      <FarmIcon large add={!icon} icon={icon} />
      <Text accessibilityRole="header" style={s.farmEmptyTitle}>
        {title}
      </Text>
      <Text style={s.farmEmptyDescription}>{description}</Text>
      {action && onPress && (
        <View style={s.farmEmptyAction}>
          <FarmButton title={action} icon="plus" onPress={onPress} />
        </View>
      )}
    </View>
  );
}

export function FarmError({ message, retry }: { message?: string; retry?: () => void }) {
  if (!message) return null;
  return (
    <View style={s.farmErrorBox}>
      <Text accessibilityRole="alert" style={s.farmFieldError}>
        {message}
      </Text>
      {retry && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tải lại dữ liệu"
          onPress={retry}
          style={s.farmRetry}
        >
          <Icon name="refresh-cw" size={16} color={farmColors.teal} />
          <Text style={s.farmCardLink}>Thử lại</Text>
        </Pressable>
      )}
    </View>
  );
}

export function FarmLoading() {
  return (
    <View style={s.farmLoading}>
      <ActivityIndicator color={farmColors.teal} />
      <Text style={s.farmMuted}>Đang tải dữ liệu…</Text>
    </View>
  );
}

