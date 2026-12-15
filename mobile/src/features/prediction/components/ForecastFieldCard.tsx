import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import { simulatedSensors } from '../../dashboard/simulatedSensors';
import { fieldLooks, fieldStatus } from '../../farms/fieldStatus';
import { buildDemoForecastSnapshot, isDemoForecastPlot } from '../demoForecast72h';
import { forecastNumber, type ForecastField } from '../forecastFields';
import { summarizeField72hStatus, type FieldReading } from '../useFieldReadings';

// A soft ring and glow in the level's colour around the card.
const glows = {
  safe: '0px 0px 0px 3px rgba(18, 160, 90, 0.12), 0px 6px 16px rgba(18, 160, 90, 0.16)',
  warning: '0px 0px 0px 3px rgba(217, 151, 6, 0.16), 0px 6px 16px rgba(217, 151, 6, 0.22)',
  danger: '0px 0px 0px 3px rgba(229, 53, 43, 0.16), 0px 6px 16px rgba(229, 53, 43, 0.24)',
  none: '0px 4px 12px rgba(18, 51, 43, 0.07)',
} as const;

const metrics = {
  temperature: { label: 'Nhiệt độ', icon: 'thermometer' },
  humidity: { label: 'Độ ẩm', icon: 'droplet' },
  soilPh: { label: 'pH đất', icon: 'activity' },
  rainfall: { label: 'Mưa', icon: 'cloud-rain' },
} satisfies Record<string, { label: string; icon: IconName }>;

function Value({ metric, value }: { metric: keyof typeof metrics; value: string }) {
  const { label, icon } = metrics[metric];
  return (
    <View style={s.fcValue}>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={keepSize(1.15)}
        style={s.fcValueNumber}
      >
        {value}
      </Text>
      <View style={s.fcValueRow}>
        <Icon name={icon} size={11} color="#52645a" />
        <Text numberOfLines={1} maxFontSizeMultiplier={keepSize(1.15)} style={s.fcValueLabel}>
          {label}
        </Text>
      </View>
    </View>
  );
}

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
  const { plot, season } = field;
  const demo = isDemoForecastPlot(plot.name) ? buildDemoForecastSnapshot(plot.id) : null;
  const effectiveData: FieldReading | undefined = demo
    ? { reading: demo.reading, infectionRisk: demo.infectionRisk, sensorDevices: data?.sensorDevices, failed: false }
    : data;
  const reading = effectiveData?.reading ?? null;
  const status = fieldStatus(reading, loadedAt);
  const summary72h = summarizeField72hStatus(effectiveData, loadedAt);
  const level = summary72h.level;
  const look = fieldLooks[level];
  const label = !effectiveData
    ? 'Đang tải dự báo…'
    : effectiveData.failed
      ? 'Chưa tải được dữ liệu'
      : summary72h.label;
  const area =
    plot.area_ha === null ? 'Chưa nhập diện tích' : `${forecastNumber(plot.area_ha, 2)} ha`;
  const measured = reading ? new Date(reading.observed_at) : null;
  const stamp = measured
    ? `${measured.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ngày ${measured.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`
    : '';
  // pH đất và lượng mưa: ưu tiên số đo từ thiết bị đăng ký trên Web Admin, dự phòng simulatedSensors.
  const fallbackSim = reading ? simulatedSensors.get(plot.id, reading.observed_at) : null;
  const soilPhDev = data?.sensorDevices?.find(
    d => d.sensor_type === 'soil_ph' && d.plot_id === plot.id,
  );
  const rainDev = data?.sensorDevices?.find(
    d => d.sensor_type === 'rainfall' && d.plot_id === plot.id,
  );
  const simulated =
    fallbackSim || soilPhDev?.last_value != null || rainDev?.last_value != null
      ? {
          soilPh: soilPhDev?.last_value ?? fallbackSim?.soilPh ?? 6.2,
          rainfall: rainDev?.last_value ?? fallbackSim?.rainfall ?? 0,
        }
      : null;
  const values = [
    {
      metric: 'temperature' as const,
      value: reading ? `${forecastNumber(reading.temperature)}°C` : '—',
    },
    { metric: 'humidity' as const, value: reading ? `${forecastNumber(reading.humidity)}%` : '—' },
    {
      metric: 'soilPh' as const,
      value: simulated ? simulated.soilPh.toFixed(1).replace('.', ',') : '—',
    },
    {
      metric: 'rainfall' as const,
      value: simulated ? `${forecastNumber(simulated.rainfall)} mm` : '—',
    },
  ];
  return (
    <Pressable
      testID={`forecast-field-${plot.id}`}
      accessibilityRole="button"
      accessibilityLabel={[
        plot.name,
        area,
        label,
        ...values.map(item => `${metrics[item.metric].label} ${item.value}`),
      ].join(', ')}
      accessibilityHint="Mở chi tiết dự báo của ruộng này"
      onPress={() =>
        router.push({ pathname: '/analysis/[plotId]', params: { plotId: plot.id, farmId } })
      }
      style={({ pressed }) => [
        s.fcCard,
        level === 'safe' && s.fcCardSafe,
        level === 'warning' && s.fcCardWarning,
        level === 'danger' && s.fcCardDanger,
        { boxShadow: glows[level] },
        pressed && s.farmPressed,
      ]}
    >
      <View style={s.fcCardBody}>
        <View style={s.fcCardInfo}>
          <Text style={s.fcCardName}>{plot.name}</Text>
          <Text style={s.fcCardMeta}>{area}</Text>
          {season && <Text style={s.fcCardMeta}>{season.name.split(' (')[0]}</Text>}
          <View style={[s.fcChip, { backgroundColor: look.background }]}>
            <Icon name={look.icon} size={13} color={look.color} />
            <Text
              maxFontSizeMultiplier={keepSize(1.2)}
              style={[s.fcChipText, { color: look.color }]}
            >
              {label}
            </Text>
          </View>
        </View>
        <View style={s.fcValues}>
          {values.map(item => (
            <Value key={item.metric} metric={item.metric} value={item.value} />
          ))}
        </View>
      </View>
      {reading ? (
        <Text style={s.fcCardMeta}>
          {status.stale ? `Số đo cũ lúc ${stamp}, thiết bị ngoại tuyến` : `Cập nhật lúc ${stamp}`}
          {summary72h.forecastNote ? ` · ${summary72h.forecastNote}` : ''}
        </Text>
      ) : (
        data && !data.failed && <Text style={s.fcCardMeta}>Chưa nhận được số đo từ thiết bị.</Text>
      )}
    </Pressable>
  );
}
