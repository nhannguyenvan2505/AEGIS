import { useCallback } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { ApiError } from '../../../services/api';
import { useAuth } from '../../../state/AuthContext';
import { s } from '../../../styles/generated/styles';
import { diseaseName } from '../../diagnosis/scanHelpers';
import { useFarmData } from '../../farms/useFarmData';
import { fetchEsp32HourlyRisk, type Esp32HourlyRisk } from '../../prediction/iotClient';

type Level = 'safe' | 'warning' | 'danger' | 'none';
const looks: Record<Level, { label: string; icon: IconName; color: string; background: string }> = {
  safe: { label: 'Ổn định', icon: 'check-circle', color: '#087a3e', background: '#d6f5df' },
  warning: { label: 'Cần chú ý', icon: 'alert-triangle', color: '#8a5a00', background: '#ffe98a' },
  danger: { label: 'Nguy cơ cao', icon: 'alert-octagon', color: '#ffffff', background: '#e5352b' },
  none: { label: 'Chưa có số đo', icon: 'minus', color: '#5b6b62', background: '#e9eee9' },
};
const DAYS = ['Hôm nay', 'Ngày mai', 'Ngày kia'];
const RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;

/** The worst disease level of the assessment decides the colour. */
function summarize(risk?: Esp32HourlyRisk): { level: Level; disease?: string } {
  if (!risk || risk.status !== 'forecast_ready') return { level: 'none' };
  const worst = Object.entries(risk.diseases).sort(
    (a, b) => RANK[b[1].risk_level] - RANK[a[1].risk_level],
  )[0];
  if (!worst) return { level: 'none' };
  const rank = RANK[worst[1].risk_level];
  if (rank === 0) return { level: 'safe' };
  return { level: rank === 1 ? 'warning' : 'danger', disease: diseaseName(worst[0]) };
}

function DayBoxes({ level }: { level: Level }) {
  const look = looks[level];
  return (
    <View style={s.dashRisks}>
      {DAYS.map(day => (
        <View
          key={day}
          accessible
          accessibilityLabel={`${day}: ${look.label}`}
          style={[s.dashRisk, { backgroundColor: look.background }]}
        >
          <Text maxFontSizeMultiplier={1.15} style={[s.dashRiskName, { color: look.color }]}>
            {day}
          </Text>
          <Icon name={look.icon} size={22} color={look.color} />
          <Text maxFontSizeMultiplier={1.15} style={[s.dashRiskLevel, { color: look.color }]}>
            {look.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

function RiskHeading({ note }: { note?: string }) {
  return (
    <View style={s.dashSection}>
      <Text accessibilityRole="header" style={s.dashSectionTitle}>
        Nguy cơ 72 giờ
      </Text>
      {!!note && <Text style={s.dashSectionNote}>{note}</Text>}
    </View>
  );
}

// Threshold rules over the plot's hourly ESP32 readings (same source as the forecast screen).
// The backend gives one assessment for the whole 72 hours, so the three days share it.
function LiveRisk({ token, plotId }: { token: string; plotId: string }) {
  const { expireSession } = useAuth();
  const loader = useCallback(async () => {
    try {
      return { plotId, risk: await fetchEsp32HourlyRisk(token, plotId) };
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

  return (
    <>
      <RiskHeading
        note={
          risk
            ? `${risk.coverage.complete_hours}/${risk.coverage.window_hours} giờ có số đo`
            : undefined
        }
      />
      <DayBoxes level={level} />
      {!!disease && <Text style={s.dashRiskNote}>Đáng lo nhất: {disease}</Text>}
      {!!error && (
        <View style={s.dashRiskError} accessibilityRole="alert">
          <Text style={s.dashMessageText}>Chưa tải được đánh giá nguy cơ.</Text>
          <Pressable accessibilityRole="button" onPress={reload} style={s.homeRetry}>
            <Text style={s.homeLinkText}>Thử lại</Text>
          </Pressable>
        </View>
      )}
    </>
  );
}

export function HomeRisk({ token, plotId }: { token?: string; plotId?: string }) {
  return (
    <View testID="home-risk">
      {token && plotId ? (
        <LiveRisk token={token} plotId={plotId} />
      ) : (
        <>
          <RiskHeading />
          <DayBoxes level="none" />
        </>
      )}
    </View>
  );
}
