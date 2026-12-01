import { colors } from '../../constants/theme';

const base = {
  background: colors.background,
  text: colors.textPrimary,
  muted: colors.textSecondary,
  placeholder: colors.textMuted,
  border: colors.border,
  primary: colors.primary,
  link: colors.primary,
};

export const authThemes = {
  login: { ...base, iconBackground: colors.primary, icon: colors.textOnPrimary },
  register: { ...base, iconBackground: colors.primaryTint, icon: colors.primary },
} as const;

export type AuthVariant = keyof typeof authThemes;
