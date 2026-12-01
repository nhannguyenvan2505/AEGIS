import { colors } from '../../constants/theme';

// Auth screens use a white page and a deeper green than the rest of the app.
const authGreen = '#14532d';

const base = {
  background: colors.surface,
  text: colors.textPrimary,
  muted: colors.textSecondary,
  placeholder: '#6b7280',
  border: '#d1d5db',
  primary: authGreen,
  link: authGreen,
};

export const authThemes = {
  login: base,
  register: base,
} as const;

export type AuthVariant = keyof typeof authThemes;
