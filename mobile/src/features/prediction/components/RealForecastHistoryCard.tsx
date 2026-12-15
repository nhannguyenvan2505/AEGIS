import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { colors } from '../../../constants/theme';
import { s } from '../../../styles/generated/styles';
import { diseaseName } from '../../diagnosis/scanHelpers';
import type {
  Esp32DiseaseRisk,
  Esp32InfectionHistory,
  Esp32InfectionHistoryItem,
} from '../iotClient';
import { detailColors } from './ForecastDetailUI';

const RANK: Record<Esp32DiseaseRisk['risk_level'], number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

const LEVEL_TEXT: Record<Esp32DiseaseRisk['risk_level'], { label: string; color: string }> = {
  low: { label: 'Thấp', color: '#0a6e3f' },
  medium: { label: 'Chú ý', color: '#8a5b08' },
  high: { label: 'Cao', color: '#b92b1d' },
  critical: { label: 'Rất cao', color: '#8e190f' },
};

function formatIssued(iso: string) {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return `${dt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${dt.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`;
}

function summarizeItem(item: Esp32InfectionHistoryItem) {
  const entries = Object.entries(item.diseases);
  if (!entries.length) return { title: 'Chưa có dữ liệu', level: 'low' as const, score: 0 };
  const [key, info] = entries.sort((a, b) => RANK[b[1]!.risk_level] - RANK[a[1]!.risk_level])[0];
  return {
    title: info!.risk_level === 'low' ? 'Ổn định (3 bệnh mức thấp)' : diseaseName(key),
    level: info!.risk_level,
    score: info!.score,
  };
}

export function RealForecastHistoryCard({
  history,
  loading,
  failed,
}: {
  history?: Esp32InfectionHistory;
  loading: boolean;
  failed: boolean;
}) {
  const [open, setOpen] = useState(false);
  const count = history?.items.length ?? 0;

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Lịch sử đánh giá 72 giờ"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(v => !v)}
        style={s.forecastDetailHistoryToggle}
      >
        <Icon name="clock" size={18} color={detailColors.muted} />
        <Text style={[s.forecastDetailHeading, s.forecastGrow]}>
          Lịch sử dự báo 72 giờ{count > 0 ? ` (${count}h)` : ''}
        </Text>
        <Icon
          name={open ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={detailColors.muted}
        />
      </Pressable>

      {open && (
        <View style={styles.body}>
          {loading && !history ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={detailColors.teal} />
              <Text style={s.forecastDetailMuted}>Đang tải lịch sử dự báo…</Text>
            </View>
          ) : failed ? (
            <Text style={s.forecastDetailBody}>Không tải được lịch sử dự báo của ruộng này.</Text>
          ) : !history || history.items.length === 0 ? (
            <Text style={s.forecastDetailBody}>
              Chưa có bản dự báo 72 giờ nào được lưu. Hệ thống tự lưu mỗi giờ khi ruộng có đủ từ 24
              giờ có số đo.
            </Text>
          ) : (
            <>
              <ScrollView
                style={styles.scrollFrame}
                contentContainerStyle={styles.scrollContent}
                nestedScrollEnabled
                showsVerticalScrollIndicator
              >
                {history.items.map(item => {
                  const summary = summarizeItem(item);
                  const meta = LEVEL_TEXT[summary.level];
                  return (
                    <View key={item.issued_at} style={styles.itemRow}>
                      <View style={styles.itemLeft}>
                        <Text style={styles.itemTitle}>{summary.title}</Text>
                        <Text style={styles.itemTime}>
                          Phát lúc {formatIssued(item.issued_at)} ·{' '}
                          {item.season === 'he_thu' ? 'Vụ Hè Thu' : 'Vụ Đông Xuân'}
                        </Text>
                      </View>
                      <Text style={[styles.itemBadge, { color: meta.color }]}>
                        {meta.label} ({Math.round(summary.score * 100)}%)
                      </Text>
                    </View>
                  );
                })}
              </ScrollView>
              {count > 3 && (
                <Text style={styles.scrollHint}>
                  Cuộn trong khung để xem toàn bộ {count}/72 giờ gần nhất
                </Text>
              )}
            </>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#dce8e1',
  },
  body: {
    marginTop: 10,
    gap: 8,
  },
  scrollFrame: {
    maxHeight: 236,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e5efe9',
    backgroundColor: '#fbfdfc',
    padding: 6,
  },
  scrollContent: {
    gap: 7,
  },
  scrollHint: {
    fontSize: 11.5,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 11,
    borderRadius: 10,
    backgroundColor: '#f3f8f5',
    gap: 10,
  },
  itemLeft: {
    flex: 1,
    gap: 2,
  },
  itemTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  itemTime: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  itemBadge: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});
