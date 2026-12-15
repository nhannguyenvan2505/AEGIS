import { Text, View } from 'react-native';
import { s } from '../../../styles/generated/styles';
import type { ConfiguredPlotSensors } from '../../dashboard/simulatedSensors';
import type { Farm, FarmPlot, FarmSeason } from '../../farms/client';
import type { FieldLevel } from '../../farms/fieldStatus';
import type { FieldStatus } from '../forecastFields';
import { forecastNumber } from '../forecastFields';
import type { Esp32InfectionRisk, Esp32Reading } from '../iotClient';
import { DetailHero } from './ForecastDetailUI';
import { ForecastOutlookCard } from './ForecastOutlookCard';

const STATUS: Record<FieldLevel, FieldStatus> = {
  safe: { tone: 'low', label: 'Ổn định' },
  warning: { tone: 'high', label: 'Cần chú ý' },
  danger: { tone: 'high', label: 'Nguy cơ cao' },
  none: { tone: 'pending', label: 'Chưa có số đo' },
};

/** The coming warning first, then how the plot is now; another plot is chosen one step back. */
export function ForecastPlotCard({
  farm,
  plot,
  season,
  risk,
  failed,
  level,
  label,
  reading,
  configuredSensors,
  online,
  measuredAt,
}: {
  farm: Farm;
  plot: FarmPlot;
  season: FarmSeason | null;
  risk?: Esp32InfectionRisk;
  failed: boolean;
  /** The latest reading's own verdict. */
  level: FieldLevel;
  label: string;
  reading: Esp32Reading | null | undefined;
  configuredSensors?: ConfiguredPlotSensors;
  online: boolean;
  measuredAt?: string | null;
}) {
  const metrics = [
    { label: 'Nhiệt độ', value: reading?.temperature, digits: 1, unit: '°C' },
    { label: 'Độ ẩm', value: reading?.humidity, digits: 1, unit: '%' },
    ...(configuredSensors?.soilPhDevice
      ? [{ label: 'pH đất', value: configuredSensors.soilPh ?? undefined, digits: 1, unit: '' }]
      : []),
    ...(configuredSensors?.rainfallDevice
      ? [{ label: 'Mưa', value: configuredSensors.rainfall ?? undefined, digits: 1, unit: ' mm' }]
      : []),
  ];
  const alerting = level === 'warning' || level === 'danger';
  return (
    <>
      <ForecastOutlookCard risk={risk} failed={failed} />
      <DetailHero
        status={STATUS[level]}
        title={`Hiện tại: ${(alerting && reading?.alert.title) || label}`}
        time={reading ? (measuredAt ?? '') : 'Chưa có số đo'}
        note={reading?.alert.message ?? 'Ruộng này chưa nhận được số đo từ thiết bị.'}
        farm={farm}
        plot={plot}
        season={season}
        readState={online ? 'Đang theo dõi' : 'Ngoại tuyến'}
      >
        <View style={s.fpMetrics}>
          {metrics.map(({ label: name, value, digits, unit }) => (
            <View key={name} style={s.fpMetric}>
              <Text style={s.fpMetricValue}>
                {typeof value === 'number' ? `${forecastNumber(value, digits)}${unit}` : '—'}
              </Text>
              <Text style={s.fpMetricLabel}>{name}</Text>
            </View>
          ))}
        </View>
      </DetailHero>
    </>
  );
}
