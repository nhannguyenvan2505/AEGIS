// Auth screens have their own forest green palette.
// Keep in sync with the $auth* tokens in src/styles/_tokens.scss.
const muted = '#52665c';

const base = {
  background: '#f8faf9',
  heading: '#162b22',
  text: '#2c3e35',
  muted,
  placeholder: muted,
  border: '#d1d5db',
  primary: '#195e3e',
  onPrimary: '#f8faf9',
  link: '#15803d',
};

export const authThemes = {
  login: base,
  register: base,
} as const;

export type AuthVariant = keyof typeof authThemes;
