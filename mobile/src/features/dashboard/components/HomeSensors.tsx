import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { useCompactLayout } from '../../../components/useCompactLayout';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import { forecastNumber } from '../../prediction/forecastFields';
import type { PlotSensorDevice } from '../../prediction/iotClient';
import { RAINFALL_RANGE, SOIL_PH_RANGE, type SimulatedSoilRain } from '../simulatedSensors';
import { SENSOR_COLOR } from '../sensorLook';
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
// The tiles share one grey background and one dark green, to keep the home page calm.
const looks: Record<'temperature' | 'humidity' | 'soilPh' | 'rainfall', CardLook> = {
  temperature: { icon: 'thermometer', color: SENSOR_COLOR },
  humidity: { icon: 'droplet', color: SENSOR_COLOR },
  soilPh: { icon: 'activity', color: SENSOR_COLOR },
  rainfall: { icon: 'cloud-rain', color: SENSOR_COLOR },
};

function SensorCard({
  label,
  look,
  unit,
  value,
  history,
  footer,
  online,
  simulatedTag,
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
  simulatedTag?: boolean;
  onPress: () => void;
}) {
  const shown = value === null ? 'Chưa có số đo' : `${forecastNumber(value)} ${unit}`;
  const compact = useCompactLayout();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${shown}. ${footer}${simulatedTag ? ', Mô phỏng' : ''}`}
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
          style={s.dashSensorLabel}
        >
          {label}
        </Text>
      </View>
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={keepSize(1.1)}
        style={[s.dashSensorValue, compact && s.dashSensorValueCompact]}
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
        {simulatedTag && <SimulatedTag />}
      </View>
    </Pressable>
  );
}

function formatDeviceConnection(device: PlotSensorDevice | undefined, fallbackConnection: string) {
  if (!device) return null;
  if (!device.observed_at) {
    return device.online ? 'Trực tuyến' : fallbackConnection;
  }
  const dt = new Date(device.observed_at);
  if (Number.isNaN(dt.getTime())) {
    return device.online ? 'Trực tuyến' : fallbackConnection;
  }
  const hhmm = dt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  return `${device.online ? 'Trực tuyến' : 'Ngoại tuyến'} · ${hhmm}`;
}

export function HomeSensors({
  temperature,
  humidity,
  history,
  online,
  connection,
  simulated,
  sensorDevices = [],
  onPress,
}: {
  temperature: number | null;
  humidity: number | null;
  /** Newest first, as the API returns it. */
  history: { temperature: number; humidity: number }[];
  online: boolean;
  connection: string;
  simulated: SimulatedSoilRain | null;
  sensorDevices?: PlotSensorDevice[];
  onPress: () => void;
}) {
  const compact = useCompactLayout();
  const recent = history.slice(0, SPARK_POINTS).reverse();
  const soilPhDev = sensorDevices.find(d => d.sensor_type === 'soil_ph');
  const rainDev = sensorDevices.find(d => d.sensor_type === 'rainfall');
  const soilPh = soilPhDev?.last_value ?? simulated?.soilPh ?? null;
  const rainfall = rainDev?.last_value ?? simulated?.rainfall ?? null;
  const soilPhConn = formatDeviceConnection(soilPhDev, connection);
  const rainConn = formatDeviceConnection(rainDev, connection);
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
        value={soilPh}
        history={
          soilPh === null ? [] : simulatedSeries(soilPh, 0.2, SOIL_PH_RANGE.min, SOIL_PH_RANGE.max)
        }
        footer={
          soilPhConn ??
          `Phù hợp ${forecastNumber(SOIL_PH_RANGE.min)}–${forecastNumber(SOIL_PH_RANGE.max)}`
        }
        online={soilPhDev ? soilPhDev.online : undefined}
        simulatedTag={soilPhDev?.is_simulated}
        onPress={onPress}
      />
      <SensorCard
        label="Lượng mưa"
        look={looks.rainfall}
        unit="mm"
        value={rainfall}
        history={
          rainfall === null
            ? []
            : simulatedSeries(rainfall, 2, RAINFALL_RANGE.min, RAINFALL_RANGE.max, 0.45)
        }
        footer={
          rainConn ??
          (rainfall === null ? 'Chưa có số đo' : rainfall < 6 ? 'Mưa nhẹ' : 'Mưa vừa')
        }
        online={rainDev ? rainDev.online : undefined}
        simulatedTag={rainDev?.is_simulated}
        onPress={onPress}
      />
    </View>
  );
}
