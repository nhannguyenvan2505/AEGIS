import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { useCompactLayout } from '../../../components/useCompactLayout';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import { simulatedSensors } from '../../dashboard/simulatedSensors';
import { fieldLooks, fieldStatus } from '../../farms/fieldStatus';
import { Reading } from '../../farms/components/PlotCard';
import { forecastNumber, type ForecastField } from '../forecastFields';
import type { FieldReading } from '../useFieldReadings';

/** One plot in the forecast list; opens its forecast. */
export function ForecastFieldCard({
  farmId,
  field,
  data,
  loadedAt,
}: {
  farmId: string;
  field: ForecastField;
  /** Undefined while the first read is still running. */
  data?: FieldReading;
  loadedAt: number;
}) {
  const compact = useCompactLayout();
  const { plot, season } = field;
  const reading = data?.reading ?? null;
  const status = fieldStatus(reading, loadedAt);
  const level = status.level;
  const look = fieldLooks[level];
  const label = !data ? 'Đang tải số đo…' : data.failed ? 'Chưa tải được số đo' : status.label;
  const area =
    plot.area_ha === null ? 'Chưa nhập diện tích' : `${forecastNumber(plot.area_ha, 2)} ha`;
  const measured = reading ? new Date(reading.observed_at) : null;
  const stamp = measured
    ? `${measured.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ngày ${measured.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`
    : '';
  // pH đất và lượng mưa: số mô phỏng, cùng nguồn với trang chủ (xem simulatedSensors.ts).
  const simulated = reading ? simulatedSensors.get(plot.id, reading.observed_at) : null;
  return (
    <Pressable
      testID={`forecast-field-${plot.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${plot.name}, ${area}, ${label}`}
      accessibilityHint="Mở chi tiết dự báo của ruộng này"
      onPress={() =>
        router.push({ pathname: '/analysis/[plotId]', params: { plotId: plot.id, farmId } })
      }
      style={({ pressed }) => [
        s.flPlot,
        compact && s.flPlotCompact,
        level === 'safe' && s.flPlotSafe,
        level === 'warning' && s.flPlotWarning,
        level === 'danger' && s.flPlotDanger,
        pressed && s.farmPressed,
      ]}
    >
      <Text style={[s.flPlotName, compact && s.flPlotNameCompact]}>{plot.name}</Text>
      <Text style={[s.flRowText, compact && s.fcSmallCompact]}>
        {area}
        {season ? ` · ${season.name.split(' (')[0]}` : ''}
      </Text>
      <View
        style={[s.flStatus, compact && s.flStatusCompact, { backgroundColor: look.background }]}
      >
        <Icon name={look.icon} size={compact ? 16 : 18} color={look.color} />
        <Text
          maxFontSizeMultiplier={compact ? keepSize(1.1) : 1.2}
          style={[s.flStatusText, compact && s.flStatusTextCompact, { color: look.color }]}
        >
          {label}
        </Text>
      </View>
      {reading && simulated ? (
        <>
          <View style={[s.flReadings, compact && s.flReadingsCompact]}>
            <Reading
              icon="thermometer"
              color="#d2570c"
              label="Nhiệt độ"
              value={`${forecastNumber(reading.temperature)}°C`}
            />
            <Reading
              icon="droplet"
              color="#0b6a99"
              label="Độ ẩm"
              value={`${forecastNumber(reading.humidity)}%`}
            />
          </View>
          <View style={[s.flReadings, compact && s.flReadingsCompact]}>
            <Reading
              icon="activity"
              color="#1f9d47"
              label="pH đất"
              simulated
              value={simulated.soilPh.toFixed(1).replace('.', ',')}
            />
            <Reading
              icon="cloud-rain"
              color="#6c4ce0"
              label="Lượng mưa"
              simulated
              value={`${forecastNumber(simulated.rainfall)} mm`}
            />
          </View>
          <Text style={[s.flStale, compact && s.fcSmallCompact]}>
            {status.stale
              ? `Số đo cũ lúc ${stamp}, thiết bị đang ngoại tuyến`
              : `Cập nhật lúc ${stamp}`}
          </Text>
        </>
      ) : (
        data &&
        !data.failed && (
          <Text style={s.flStale}>Ruộng này chưa nhận được số đo từ thiết bị.</Text>
        )
      )}
      <View style={[s.flOpen, compact && s.flOpenCompact]}>
        <Text maxFontSizeMultiplier={compact ? keepSize(1.1) : 1.2} style={s.flOpenText}>
          Xem dự báo
        </Text>
        <Icon name="arrow-right" size={18} color="#05532f" />
      </View>
    </Pressable>
  );
}
