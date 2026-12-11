import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { useCompactLayout } from '../../../components/useCompactLayout';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import { forecastNumber } from '../../prediction/forecastFields';
import { RAINFALL_RANGE, SOIL_PH_RANGE, type SimulatedSoilRain } from '../simulatedSensors';
import { SimulatedTag } from './SimulatedTag';
import { Sparkline } from './Sparkline';

const SPARK_POINTS = 18;

// pH and rainfall have no sensor history: draw a gentle curve that ends at the current value.
function simulatedSeries(value: number, swing: number, min: number, max: number, pace = 0.7) {
  return Array.from({ length: SPARK_POINTS }, (_, index) => {
    const back = SPARK_POINTS - 1 - index;
    const next = value + Math.sin(back * pace) * swing;
    return Math.min(max, Math.max(min, next));
  });
}

type CardLook = { icon: IconName; color: string };
// The tiles share one grey background; only the figures and charts carry the sensor's colour.
const looks: Record<'temperature' | 'humidity' | 'soilPh' | 'rainfall', CardLook> = {
  temperature: { icon: 'thermometer', color: '#d2570c' },
  humidity: { icon: 'droplet', color: '#0b6a99' },
  soilPh: { icon: 'activity', color: '#178a3c' },
  rainfall: { icon: 'cloud-rain', color: '#6c4ce0' },
};

function SensorCard({
  label,
  look,
  unit,
  value,
  history,
  footer,
  online,
  simulated,
  onPress,
}: {
  label: string;
  look: CardLook;
  unit: string;
  value: number | null;
  history: number[];
  footer: string;
  /** Only device readings carry a connection dot. */
  online?: boolean;
  simulated?: boolean;
  onPress: () => void;
}) {
  const reading = value === null ? 'Chưa có số đo' : `${forecastNumber(value)} ${unit}`;
  const tagged = simulated && value !== null;
  const shown = tagged ? `${reading}, số mô phỏng` : reading;
  const compact = useCompactLayout();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${shown}. ${footer}`}
      accessibilityHint="Xem chi tiết cảm biến"
      onPress={onPress}
      style={({ pressed }) => [
        s.dashSensor,
        compact && s.dashSensorCompact,
        pressed && s.homePressed,
      ]}
    >
      <View style={s.dashSensorHead}>
        <View style={[s.dashSensorIcon, { backgroundColor: look.color }]}>
          <Icon name={look.icon} size={11} color="#ffffff" />
        </View>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={keepSize(1.15)}
          style={[s.dashSensorLabel, { color: look.color }]}
        >
          {label}
        </Text>
      </View>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={keepSize(1.1)}
        style={[s.dashSensorValue, compact && s.dashSensorValueCompact, { color: look.color }]}
      >
        {value === null ? '—' : forecastNumber(value)}
        {value !== null && !!unit && <Text style={s.dashSensorUnit}> {unit}</Text>}
      </Text>
      <Sparkline values={history} color={look.color} height={compact ? 16 : 18} />
      <View style={s.dashState}>
        {online !== undefined && <View style={[s.dashStateDot, !online && s.dashStateDotIdle]} />}
        <Text
          // An offline reading carries its time and date, which need a second line.
          numberOfLines={2}
          maxFontSizeMultiplier={keepSize(compact ? 1 : 1.15)}
          style={s.dashStateText}
        >
          {footer}
        </Text>
        {tagged && <SimulatedTag />}
      </View>
    </Pressable>
  );
}

export function HomeSensors({
  temperature,
  humidity,
  history,
  online,
  connection,
  simulated,
  onPress,
}: {
  temperature: number | null;
  humidity: number | null;
  /** Newest first, as the API returns it. */
  history: { temperature: number; humidity: number }[];
  online: boolean;
  connection: string;
  simulated: SimulatedSoilRain | null;
  onPress: () => void;
}) {
  const compact = useCompactLayout();
  const recent = history.slice(0, SPARK_POINTS).reverse();
  const soilPh = simulated?.soilPh ?? null;
  const rainfall = simulated?.rainfall ?? null;
  return (
    <View style={[s.dashCard, s.dashSensors, compact && s.dashSensorsCompact]}>
      <SensorCard
        label="Nhiệt độ"
        look={looks.temperature}
        unit="°C"
        value={temperature}
        history={recent.map(item => item.temperature)}
        footer={connection}
        online={online}
        onPress={onPress}
      />
      <SensorCard
        label="Độ ẩm"
        look={looks.humidity}
        unit="%"
        value={humidity}
        history={recent.map(item => item.humidity)}
        footer={connection}
        online={online}
        onPress={onPress}
      />
      <SensorCard
        label="pH đất"
        look={looks.soilPh}
        unit="pH"
        simulated
        value={soilPh}
        history={
          soilPh === null ? [] : simulatedSeries(soilPh, 0.2, SOIL_PH_RANGE.min, SOIL_PH_RANGE.max)
        }
        footer={`Phù hợp ${forecastNumber(SOIL_PH_RANGE.min)}–${forecastNumber(SOIL_PH_RANGE.max)}`}
        onPress={onPress}
      />
      <SensorCard
        label="Lượng mưa"
        look={looks.rainfall}
        unit="mm"
        simulated
        value={rainfall}
        history={
          rainfall === null
            ? []
            : simulatedSeries(rainfall, 2, RAINFALL_RANGE.min, RAINFALL_RANGE.max, 0.45)
        }
        footer={rainfall === null ? 'Chưa có số đo' : rainfall < 6 ? 'Mưa nhẹ' : 'Mưa vừa'}
        onPress={onPress}
      />
    </View>
  );
}
