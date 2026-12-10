import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../../../components/Design';
import { s } from '../../../../styles/generated/styles';
import { Sparkline } from '../../../dashboard/components/Sparkline';
import type { PlotLive } from '../../usePlotLive';

const number = (value: number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value);

function Chart({
  title,
  unit,
  color,
  values,
}: {
  title: string;
  unit: string;
  color: string;
  /** Oldest first. */
  values: number[];
}) {
  const average = values.reduce((total, value) => total + value, 0) / values.length;
  const stats = [
    { label: 'Thấp nhất', value: Math.min(...values) },
    { label: 'Trung bình', value: average },
    { label: 'Cao nhất', value: Math.max(...values) },
  ];
  return (
    <View style={s.pdChart}>
      <Text style={s.flRowTitle}>{title}</Text>
      <Text style={[s.pdChartValue, { color }]}>
        {number(values[values.length - 1])}
        {unit}
      </Text>
      <Sparkline values={values} color={color} />
      <View style={s.pdDates}>
        {stats.map(item => (
          <View key={item.label} style={s.pdDate}>
            <Text style={s.pdDateLabel}>{item.label}</Text>
            <Text style={s.pdDateValue}>
              {number(item.value)}
              {unit}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Recent temperature and humidity, plus the way to the full report and PDF export. */
export function ReportTab({ live }: { live: PlotLive }) {
  const history = [...(live.live?.history ?? [])].reverse();
  return (
    <>
      <Text accessibilityRole="header" style={s.pdTitle}>
        Báo cáo theo dõi
      </Text>
      {history.length ? (
        <>
          <Text style={s.pdHint}>
            {history.length} lần đo gần nhất · lần cuối lúc {live.measuredAt}
          </Text>
          <Chart
            title="Nhiệt độ"
            unit="°C"
            color="#e2620d"
            values={history.map(item => item.temperature)}
          />
          <Chart
            title="Độ ẩm không khí"
            unit="%"
            color="#1280e0"
            values={history.map(item => item.humidity)}
          />
        </>
      ) : (
        <View style={s.pdNote}>
          <Icon name="info" size={18} color="#0b6a99" />
          <Text style={s.pdNoteText}>Chưa có số đo để vẽ biểu đồ cho ruộng này.</Text>
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/reports')}
        style={({ pressed }) => [s.farmFab, s.pdButton, pressed && s.farmFabPressed]}
      >
        <Icon name="file-text" size={19} color="#ffffff" />
        <Text style={s.farmFabText}>Mở báo cáo và xuất PDF</Text>
      </Pressable>
    </>
  );
}
