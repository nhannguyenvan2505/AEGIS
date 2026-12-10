// AEGIS design tokens (Modern AgriTech / Clean Bento).
// Used by TSX; src/styles/app.scss declares the same values for style rules.
// Keep the two files in sync.

export const colors = {
  background: '#f6f7f5',
  surface: '#ffffff',
  border: '#e5e9e6',

  primary: '#0b7a54',
  primaryDark: '#12332b',
  primaryTint: '#eaf6ef',

  textPrimary: '#111827',
  textSecondary: '#4b5563',
  // Placeholders, disabled and decorative icons only: too light for readable text.
  textMuted: '#9ca3af',
  textOnPrimary: '#ffffff',

  danger: '#dc2626',
  dangerBg: '#fef2f2',
  warning: '#d97706',
  warningBg: '#fffbeb',
  // Darker amber for text on warningBg (#d97706 is for icons and bars).
  warningText: '#92400e',
  info: '#0284c7',
  infoBg: '#f0f9ff',

  switchTrackOff: '#d1d5db',
} as const;

export const typography = {
  pageTitle: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  cardTitle: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  body: { fontSize: 13, lineHeight: 19, fontWeight: '400' },
  caption: { fontSize: 11, lineHeight: 16, fontWeight: '500' },
  kpi: { fontSize: 24, lineHeight: 30, fontWeight: '700' },
} as const;

export const spacing = { page: 16, card: 16 } as const;

export const radius = { card: 16, cardSmall: 14, control: 12 } as const;

export const sizes = { control: 48 } as const;

export const tabBar = {
  height: 70,
  scanSize: 68,
  scanLift: 26,
  // Bottom padding for scroll content on screens that show the tab bar.
  contentInset: 112,
} as const;
