import type { ReactNode } from 'react';
import { router } from 'expo-router';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';

type AuthPageShellProps = {
  eyebrow: string;
  title: string;
  actionTitle: string;
  actionIcon: IconName;
  onAction: () => void;
  busy?: boolean;
  /** Defaults to going back to the previous screen. */
  onBack?: () => void;
  children: ReactNode;
};

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/login');
}

export function AuthPageShell({
  eyebrow,
  title,
  actionTitle,
  actionIcon,
  onAction,
  busy = false,
  onBack = goBack,
  children,
}: AuthPageShellProps) {
  return (
    <SafeAreaView style={s.shellPage} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={s.shellKeyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={s.shellHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            onPress={onBack}
            style={({ pressed }) => [s.shellBack, pressed && s.shellPressed]}
          >
            <Icon name="arrow-left" size={24} color="#132b23" />
          </Pressable>
          <View style={s.shellHeading}>
            <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.shellEyebrow}>
              {eyebrow}
            </Text>
            <Text
              accessibilityRole="header"
              maxFontSizeMultiplier={keepSize(1.2)}
              style={s.shellTitle}
            >
              {title}
            </Text>
          </View>
        </View>
        <ScrollView
          contentContainerStyle={s.shellContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
        <View style={s.shellBottomBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={actionTitle}
            accessibilityState={{ disabled: busy, busy }}
            disabled={busy}
            onPress={onAction}
            style={({ pressed }) => [
              s.shellButton,
              pressed && s.shellPressed,
              busy && s.shellDisabled,
            ]}
          >
            <Icon name={actionIcon} size={20} color="#ffffff" />
            <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.shellButtonText}>
              {actionTitle}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function ShellNote({ text }: { text: string }) {
  return (
    <View style={s.shellNote}>
      <Icon name="info" size={20} color="#09567a" />
      <Text maxFontSizeMultiplier={keepSize(1.3)} style={s.shellNoteText}>
        {text}
      </Text>
    </View>
  );
}
