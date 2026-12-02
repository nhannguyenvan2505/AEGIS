import { colors } from '../../constants/theme';
import type { FieldStatus } from './forecastFields';

export type RiskLevel = 'danger' | 'warning' | 'safe' | 'pending';

// A "high" tone also covers sensor warnings ("Cần chú ý"), which are shown in amber.
export function riskLevel(status: FieldStatus): RiskLevel {
  if (status.tone === 'low') return 'safe';
  if (status.tone !== 'high') return 'pending';
  return status.label === 'Nguy cơ cao' ? 'danger' : 'warning';
}

export const riskColors: Record<RiskLevel, { text: string; accent: string; background: string }> = {
  danger: { text: colors.danger, accent: colors.danger, background: colors.dangerBg },
  warning: { text: colors.warningText, accent: colors.warning, background: colors.warningBg },
  safe: { text: colors.primary, accent: colors.primary, background: colors.primaryTint },
  pending: { text: colors.textSecondary, accent: colors.border, background: colors.background },
};
