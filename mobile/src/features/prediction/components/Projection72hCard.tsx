import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { colors } from '../../../constants/theme';
import { s } from '../../../styles/generated/styles';
import { diseaseName } from '../../diagnosis/scanHelpers';
import { forecastNumber } from '../forecastFields';
import type {
  Esp32DiseaseKey,
  Esp32HourlyProjection,
  Esp32InfectionRisk,
  Esp32ProjectedSlot,
} from '../iotClient';
import { detailColors } from './ForecastDetailUI';

const DISEASES: Esp32DiseaseKey[] = ['rice_blast', 'sheath_blight', 'brown_spot'];

const LEVEL_META = {
  low: { label: 'Thấp', bg: '#e8f5ee', text: '#0a6e3f', border: '#b8e0ca' },
  medium: { label: 'Chú ý', bg: '#fef6e2', text: '#8a5b08', border: '#f3d48a' },
  high: { label: 'Cao', bg: '#fdebe8', text: '#b92b1d', border: '#f4b7af' },
  critical: { label: 'Rất cao', bg: '#fbe0dd', text: '#8e190f', border: '#eb9a90' },
} as const;

type WindowBlock = {
  label: string;
  minTemp: number;
  maxTemp: number;
  avgRh: number;
  maxRh: number;
  totalRain: number;
  rainSimulated: boolean;
};

function summarizeBlocks(slots: Esp32ProjectedSlot[]): WindowBlock[] {
  const ranges: [string, number, number][] = [
    ['1 – 24 giờ tới', 1, 24],
    ['25 – 48 giờ tới', 25, 48],
    ['49 – 72 giờ tới', 49, 72],
  ];
  return ranges
    .map(([label, from, to]) => {
      const slice = slots.filter(item => item.lead_hours >= from && item.lead_hours <= to);
      if (!slice.length) return null;
      const temps = slice.map(item => item.temperature_c);
      const rhs = slice.map(item => item.humidity_pct);
      const totalRain = slice.reduce((acc, item) => acc + (item.simulated_rainfall_mm ?? 0), 0);
      return {
        label,
        minTemp: Math.min(...temps),
        maxTemp: Math.max(...temps),
        avgRh: rhs.reduce((a, b) => a + b, 0) / rhs.length,
        maxRh: Math.max(...rhs),
        totalRain,
        rainSimulated: slice.some(item => item.rainfall_simulated !== false),
      };
    })
    .filter((block): block is WindowBlock => block !== null);
}

const dayMonth = (date: string) => date.slice(5).split('-').reverse().join('/');

export function Projection72hCard({
  risk,
  projection,
  loading,
  failed,
}: {
  risk?: Esp32InfectionRisk;
  projection?: Esp32HourlyProjection;
  loading: boolean;
  failed: boolean;
}) {
  const blocks = projection?.status === 'forecast_ready'
    ? summarizeBlocks(projection.projected_series)
    : [];
  const hasData = Boolean(risk || projection);
  const hours72 = Math.min(
    72,
    Math.max(
      0,
      risk?.observed_hours_72h ??
        projection?.observed_hours_72h ??
        projection?.basis?.complete_hours ??
        risk?.observed_hours ??
        0,
    ),
  );

  return (
    <View testID="projection-72h-card" style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Icon name="activity" size={16} color={detailColors.teal} />
          <Text style={styles.eyebrow}>CHI TIẾT DỰ BÁO 72 GIỜ</Text>
        </View>
        <View style={styles.hoursPill}>
          <Text style={styles.hoursPillText}>
            {loading && !hasData ? '…/72h gần nhất' : `${hours72}/72h gần nhất`}
          </Text>
        </View>
      </View>

      {risk?.status === 'forecast_ready' && (
        <View style={styles.diseaseSection}>
          <Text style={styles.sectionHeading}>Đánh giá 3 bệnh lúa chính</Text>
          {DISEASES.map(key => {
            const info = risk.diseases[key];
            if (!info) return null;
            const meta = LEVEL_META[info.risk_level];
            return (
              <View key={key} style={[styles.diseaseRow, { borderColor: meta.border }]}>
                <View style={styles.diseaseMain}>
                  <Text style={styles.diseaseTitle}>{info.label ?? diseaseName(key)}</Text>
                  <Text style={styles.diseaseSub}>
                    {info.symptom_window
                      ? `Cửa sổ triệu chứng: ${dayMonth(info.symptom_window.from)} – ${dayMonth(info.symptom_window.to)}`
                      : info.episodes
                        ? `${info.episodes} đợt ẩm kéo dài`
                        : 'Chưa có đợt đủ ngưỡng xâm nhiễm'}
                  </Text>
                </View>
                <View style={[styles.badge, { backgroundColor: meta.bg }]}>
                  <Text style={[styles.badgeText, { color: meta.text }]}>
                    {meta.label}
                    {typeof info.score === 'number'
                      ? ` · ${Math.round(info.score * 100)}%`
                      : ''}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      )}

      <View style={styles.climateSection}>
        <Text style={styles.sectionHeading}>Dự phóng vi khí hậu 72 giờ tới</Text>
        {loading && !projection ? (
          <View style={styles.stateRow}>
            <ActivityIndicator size="small" color={detailColors.teal} />
            <Text style={s.forecastDetailMuted}>Đang tính dự phóng 72 giờ…</Text>
          </View>
        ) : failed ? (
          <Text style={s.forecastDetailBody}>
            Không tải được chuỗi dự phóng 72 giờ. Kéo xuống để tải lại.
          </Text>
        ) : projection?.status === 'forecast_ready' && blocks.length > 0 ? (
          <>
            <View style={styles.blockList}>
              {blocks.map(block => (
                <View key={block.label} style={styles.blockCard}>
                  <Text style={styles.blockTitle}>{block.label}</Text>
                  <View style={styles.blockMetrics}>
                    <Text style={styles.blockValue}>
                      {forecastNumber(block.minTemp, 1)}–{forecastNumber(block.maxTemp, 1)}°C
                    </Text>
                    <Text style={styles.blockValue}>
                      Ẩm TB {forecastNumber(block.avgRh, 0)}% (đỉnh {forecastNumber(block.maxRh, 0)}%)
                    </Text>
                    <Text style={styles.blockRain}>
                      Mưa {forecastNumber(block.totalRain, 1)} mm
                    </Text>
                  </View>
                </View>
              ))}
            </View>
            <Text style={s.forecastDetailFootnote}>
              Đã lấy {hours72}/72h gần nhất theo chu kỳ ngày–đêm của ruộng. Lượng mưa 72 giờ tới là
              ước lượng mô phỏng theo độ ẩm khi chưa có cảm biến mưa vật lý.
            </Text>
          </>
        ) : (
          <Text style={s.forecastDetailBody}>
            {projection?.message ??
              `Cần tối thiểu 48 giờ có số đo phủ đủ chu kỳ ngày–đêm để dự phóng 72 giờ tới (đã lấy ${hours72}/72h gần nhất).`}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#dce8e1',
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  eyebrow: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: colors.primaryDark,
  },
  hoursPill: {
    backgroundColor: '#e8f5ee',
    borderColor: '#bfe3ce',
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  hoursPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0a6e3f',
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  diseaseSection: {
    gap: 8,
  },
  diseaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#fafcfb',
    gap: 10,
  },
  diseaseMain: {
    flex: 1,
    gap: 2,
  },
  diseaseTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  diseaseSub: {
    fontSize: 12.5,
    color: colors.textSecondary,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  climateSection: {
    gap: 8,
  },
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  blockList: {
    gap: 8,
  },
  blockCard: {
    padding: 11,
    borderRadius: 12,
    backgroundColor: '#f4f8f6',
    gap: 4,
  },
  blockTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  blockMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 6,
  },
  blockValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  blockRain: {
    fontSize: 12,
    color: colors.textSecondary,
  },
});
