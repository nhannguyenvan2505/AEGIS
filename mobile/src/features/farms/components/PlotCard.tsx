import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { useCompactLayout } from '../../../components/useCompactLayout';
import { s } from '../../../styles/generated/styles';
import { keepSize } from '../../../styles/scale';
import { SENSOR_COLOR } from '../../dashboard/sensorLook';
import { resolveConfiguredPlotSensors } from '../../dashboard/simulatedSensors';
import { fieldLooks, fieldStatus } from '../fieldStatus';
import type { FieldItem } from '../useFarmPlots';
import { hectares } from './FarmUI';

const number = (value: number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value);

export function Reading({
  icon,
  label,
  value,
}: {
  icon: IconName;
  label: string;
  value: string;
}) {
  const compact = useCompactLayout();
  return (
    <View
      style={[s.flReading, compact && s.flReadingCompact]}
      accessible
      accessibilityLabel={`${label} ${value}`}
    >
      <Icon name={icon} size={compact ? 16 : 20} color={SENSOR_COLOR} />
      <View style={s.farmGrow}>
        <Text
          maxFontSizeMultiplier={compact ? keepSize(1) : keepSize(1.2)}
          style={[s.flReadingValue, compact && s.flReadingValueCompact]}
        >
          {value}
        </Text>
        <Text
          maxFontSizeMultiplier={compact ? keepSize(1) : keepSize(1.2)}
          style={s.flReadingLabel}
        >
          {label}
        </Text>
      </View>
    </View>
  );
}

/** One plot: its state, season and latest sensor reading. */
export function PlotCard({
  farmId,
  item,
  loadedAt,
}: {
  farmId: string;
  item: FieldItem;
  loadedAt: number;
}) {
  const compact = useCompactLayout();
  const { plot, season, reading } = item;
  const status = fieldStatus(reading, loadedAt);
  const inactive = plot.status === 'inactive';
  const level = inactive || item.readingFailed ? 'none' : status.level;
  const look = fieldLooks[level];
  const label = inactive
    ? 'Ngừng sử dụng'
    : item.readingFailed
      ? 'Chưa tải được số đo'
      : status.label;
  const measured = reading ? new Date(reading.observed_at) : null;
  const measuredAt = measured
    ? `${measured.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ngày ${measured.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`
    : '';
  const open = () => router.push(`/farms/${farmId}/plots/${plot.id}`);
  const configured = resolveConfiguredPlotSensors(plot.id, item.sensorDevices);
  const soilPhDev = configured.soilPhDevice;
  const rainDev = configured.rainfallDevice;
  const hasCompanionSensors = Boolean(soilPhDev || rainDev);

  return (
    <View
      style={[
        s.flPlot,
        compact && s.flPlotCompact,
        level === 'safe' && s.flPlotSafe,
        level === 'warning' && s.flPlotWarning,
        level === 'danger' && s.flPlotDanger,
      ]}
    >
      <View style={[s.flPlotHeading, compact && s.flPlotHeadingCompact]}>
        <View style={[s.flTile, compact && s.flTileCompact]}>
          <Icon name="layers" size={compact ? 18 : 22} color="#0a7544" />
        </View>
        <View style={s.farmGrow}>
          <Text style={[s.flPlotName, compact && s.flPlotNameCompact]}>{plot.name}</Text>
          <Text style={s.flRowText}>
            {plot.area_ha === null ? 'Chưa nhập diện tích' : hectares(plot.area_ha)}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Sửa ruộng ${plot.name}`}
          onPress={() => router.push(`/farms/${farmId}/plots/${plot.id}/edit`)}
          style={({ pressed }) => [s.flEdit, compact && s.flEditCompact, pressed && s.farmPressed]}
        >
          <Icon name="edit-2" size={17} color="#0a7544" />
        </Pressable>
      </View>

      <View
        style={[s.flStatus, compact && s.flStatusCompact, { backgroundColor: look.background }]}
      >
        <Icon name={look.icon} size={compact ? 16 : 18} color={look.color} />
        <Text
          maxFontSizeMultiplier={compact ? keepSize(1.1) : keepSize(1.2)}
          style={[s.flStatusText, compact && s.flStatusTextCompact, { color: look.color }]}
        >
          {label}
        </Text>
      </View>

      <View style={s.flSeason}>
        <Icon name="calendar" size={16} color="#0a7544" />
        <Text style={s.flSeasonText}>
          {season ? season.name : item.seasonsFailed ? 'Chưa tải được mùa vụ' : 'Chưa có mùa vụ'}
        </Text>
      </View>

      {reading || hasCompanionSensors ? (
        <>
          {reading && (
            <View style={[s.flReadings, compact && s.flReadingsCompact]}>
              <Reading
                icon="thermometer"
                label="Nhiệt độ"
                value={`${number(reading.temperature)}°C`}
              />
              <Reading
                icon="droplet"
                label="Độ ẩm"
                value={`${number(reading.humidity)}%`}
              />
            </View>
          )}
          {hasCompanionSensors && (
            <View style={[s.flReadings, compact && s.flReadingsCompact]}>
              {soilPhDev && (
                <Reading
                  icon="activity"
                  label="pH đất"
                  value={
                    configured.soilPh !== null
                      ? configured.soilPh.toFixed(1).replace('.', ',')
                      : '—'
                  }
                />
              )}
              {rainDev && (
                <Reading
                  icon="cloud-rain"
                  label="Lượng mưa"
                  value={configured.rainfall !== null ? `${number(configured.rainfall)} mm` : '—'}
                />
              )}
            </View>
          )}
          {!!measuredAt && (
            <Text style={s.flStale}>
              {status.stale
                ? `Số đo cũ lúc ${measuredAt}, thiết bị đang ngoại tuyến`
                : `Cập nhật lúc ${measuredAt}`}
            </Text>
          )}
        </>
      ) : (
        !item.readingFailed && (
          <Text style={s.flStale}>Ruộng này chưa nhận được số đo từ thiết bị.</Text>
        )
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Mở ruộng ${plot.name}`}
        onPress={open}
        style={({ pressed }) => [s.flOpen, compact && s.flOpenCompact, pressed && s.farmPressed]}
      >
        <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.flOpenText}>
          Xem chi tiết ruộng
        </Text>
        <Icon name="arrow-right" size={18} color="#05532f" />
      </Pressable>
    </View>
  );
}
