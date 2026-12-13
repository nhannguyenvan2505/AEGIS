import { useCallback } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { ApiError } from '../../../services/api';
import { useAuth } from '../../../state/AuthContext';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import { diseaseName } from '../../diagnosis/scanHelpers';
import { useFarmData } from '../../farms/useFarmData';
import { fetchEsp32InfectionRisk, type Esp32InfectionRisk } from '../../prediction/iotClient';

type Level = 'safe' | 'warning' | 'danger' | 'critical' | 'none';
type RiskLook = { label: string; icon: IconName; color: string; background: string; border: string };
// Muted tints that sit with the grey sensor tiles; green, amber and red still tell the level apart.
const danger = { icon: 'alert-octagon', color: '#93342c', background: '#f5e5e3', border: '#dcb4ae' } as const;
const looks: Record<Level, RiskLook> = {
  safe: { label: 'An toàn', icon: 'check-circle', color: '#05532f', background: '#e4efe7', border: '#c3dacb' },
  warning: { label: 'Cần chú ý', icon: 'alert-triangle', color: '#7d5c14', background: '#f5efdd', border: '#ddcb97' },
  danger: { label: 'Nguy cơ cao', ...danger },
  critical: { label: 'Nguy cơ rất cao', ...danger },
  none: { label: 'Chưa đủ dữ liệu', icon: 'minus', color: '#52645a', background: '#eceeed', border: '#dcdfdd' },
};
const RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;
const LEVELS = ['safe', 'warning', 'danger', 'critical'] as const;

/** The worst disease level of the assessment decides the colour, as on the forecast screen. */
function summarize(risk?: Esp32InfectionRisk): { level: Level; disease?: string } {
  if (!risk || risk.status !== 'forecast_ready') return { level: 'none' };
  const worst = Object.entries(risk.diseases).sort(
    (a, b) => RANK[b[1].risk_level] - RANK[a[1].risk_level],
  )[0];
  if (!worst) return { level: 'none' };
  const rank = RANK[worst[1].risk_level];
  return { level: LEVELS[rank], disease: rank > 0 ? diseaseName(worst[0]) : undefined };
}

/** The whole section is one line: safe, or the risk level with the disease. */
function RiskLine({ level, text, onPress }: { level: Level; text: string; onPress?: () => void }) {
  const look = looks[level];
  return (
    <Pressable
      accessible
      accessibilityRole={onPress ? 'button' : 'text'}
      disabled={!onPress}
      onPress={onPress}
      style={s.dashCard}
    >
      <View style={[s.dashRiskBox, { backgroundColor: look.background, borderColor: look.border }]}>
        <Icon name={look.icon} size={16} color={look.color} />
        <Text maxFontSizeMultiplier={keepSize(1.15)} style={[s.dashRiskLevel, { color: look.color }]}>
          {text}
        </Text>
      </View>
    </Pressable>
  );
}

// The same infection assessment as the forecast screen, so both pages always agree.
function LiveRisk({ token, plotId }: { token: string; plotId: string }) {
  const { expireSession } = useAuth();
  const loader = useCallback(async () => {
    try {
      return { plotId, risk: await fetchEsp32InfectionRisk(token, plotId) };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401)
        void expireSession(token).catch(() => {});
      throw error;
    }
  }, [token, plotId, expireSession]);
  const { data, error, reload } = useFarmData(loader);
  // Never show the previous plot's result while the next one loads.
  const risk = data?.plotId === plotId ? data.risk : undefined;
  const { level, disease } = summarize(risk);

  if (error)
    return <RiskLine level="none" text="Chưa tải được · Chạm để thử lại" onPress={reload} />;
  if (!risk) return <RiskLine level="none" text="Đang đánh giá nguy cơ…" />;
  // Without the projection the level rests on measured hours only, so no 72 hours are promised.
  // The heading already says 72 hours, so say when the level rests on measured hours only.
  const basis = risk.projection_status === 'forecast_ready' ? '' : ' theo số đo đã có';
  const text = disease
    ? `${looks[level].label}: ${disease}`
    : level === 'safe'
      ? `${looks.safe.label}${basis}`
      : looks.none.label;
  return <RiskLine level={level} text={text} />;
}

export function HomeRisk({ token, plotId }: { token?: string; plotId?: string }) {
  return (
    <View testID="home-risk">
      <View style={s.dashSection}>
        <Text accessibilityRole="header" style={s.dashSectionTitle}>
          Nguy cơ 72 giờ tới
        </Text>
      </View>
      {token && plotId ? (
        <LiveRisk token={token} plotId={plotId} />
      ) : (
        <RiskLine level="none" text={looks.none.label} />
      )}
    </View>
  );
}
