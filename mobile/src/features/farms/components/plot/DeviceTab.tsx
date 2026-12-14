import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../../components/Design';
import { s } from '../../../../styles/generated/styles';
import type { Esp32Reading, PlotSensorDevice } from '../../../prediction/iotClient';
import type { PlotLive } from '../../usePlotLive';

const number = (value: number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value);

const SENSOR_TYPE_META: Record<
  PlotSensorDevice['sensor_type'],
  { typeLabel: string; icon: IconName }
> = {
  air_climate: { typeLabel: 'Nhiệt độ & độ ẩm', icon: 'cpu' },
  temperature: { typeLabel: 'Nhiệt độ', icon: 'thermometer' },
  humidity: { typeLabel: 'Độ ẩm không khí', icon: 'droplet' },
  soil_ph: { typeLabel: 'pH đất', icon: 'activity' },
  rainfall: { typeLabel: 'Lượng mưa', icon: 'cloud-rain' },
};

function formatObservedStamp(iso: string | null | undefined) {
  if (!iso) return null;
  const observed = new Date(iso);
  if (Number.isNaN(observed.getTime())) return null;
  return `${observed.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ngày ${observed.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`;
}

function RegisteredDeviceCard({
  device,
  reading,
  readingOnline,
  measuredAt,
}: {
  device: PlotSensorDevice;
  reading: Esp32Reading | null;
  readingOnline: boolean;
  measuredAt: string;
}) {
  const meta = SENSOR_TYPE_META[device.sensor_type] ?? {
    typeLabel: 'Thiết bị IoT',
    icon: 'cpu' as IconName,
  };
  const matchesLiveEsp32 =
    !!reading && reading.device_uid.toUpperCase() === device.device_uid.toUpperCase();
  const isClimateType =
    device.sensor_type === 'air_climate' ||
    device.sensor_type === 'temperature' ||
    device.sensor_type === 'humidity';
  const useLiveReading = isClimateType && (matchesLiveEsp32 || !!reading);
  const isMaintenance = device.status === 'maintenance';
  const isOnline = !isMaintenance && (device.online || (matchesLiveEsp32 && readingOnline));
  const statusLabel = isMaintenance ? 'Bảo trì' : isOnline ? 'Trực tuyến' : 'Ngoại tuyến';
  const stamp =
    (matchesLiveEsp32 && measuredAt) ||
    formatObservedStamp(device.observed_at) ||
    (useLiveReading ? measuredAt : null);

  return (
    <View style={s.pdSeason}>
      <View style={s.pdDeviceHead}>
        <View style={s.flTile}>
          <Icon name={meta.icon} size={24} color="#0a7544" />
        </View>
        <View style={s.farmGrow}>
          <Text style={s.flRowTitle}>{device.device_name || device.device_code}</Text>
          <Text style={s.flRowText}>
            {device.device_code} · {meta.typeLabel}
          </Text>
        </View>
      </View>
      <View style={[s.pdChip, isOnline ? s.pdChipGreen : s.pdChipGrey]}>
        <Icon
          name={isOnline ? 'wifi' : 'wifi-off'}
          size={15}
          color={isOnline ? '#087a3e' : '#52645a'}
        />
        <Text style={[s.pdChipText, isOnline ? s.pdChipTextGreen : s.pdChipTextGrey]}>
          {statusLabel}
        </Text>
      </View>
      {!!stamp && <Text style={s.flRowText}>Cập nhật lúc {stamp}</Text>}
      <View style={s.pdDates}>
        {(device.sensor_type === 'air_climate' || device.sensor_type === 'temperature') && (
          <View style={s.pdDate}>
            <Text style={s.pdDateLabel}>Nhiệt độ</Text>
            <Text style={s.pdDateValue}>
              {useLiveReading && reading ? `${number(reading.temperature)}°C` : 'Chưa có số đo'}
            </Text>
          </View>
        )}
        {(device.sensor_type === 'air_climate' || device.sensor_type === 'humidity') && (
          <View style={s.pdDate}>
            <Text style={s.pdDateLabel}>Độ ẩm</Text>
            <Text style={s.pdDateValue}>
              {useLiveReading && reading ? `${number(reading.humidity)}%` : 'Chưa có số đo'}
            </Text>
          </View>
        )}
        {device.sensor_type === 'soil_ph' && (
          <View style={s.pdDate}>
            <Text style={s.pdDateLabel}>pH đất</Text>
            <Text style={s.pdDateValue}>
              {device.last_value !== null ? `pH ${number(device.last_value)}` : 'Chưa có số đo'}
            </Text>
          </View>
        )}
        {device.sensor_type === 'rainfall' && (
          <View style={s.pdDate}>
            <Text style={s.pdDateLabel}>Lượng mưa</Text>
            <Text style={s.pdDateValue}>
              {device.last_value !== null ? `${number(device.last_value)} mm` : 'Chưa có số đo'}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

/** Devices registered on Web Admin (plus any bound unregistered ESP32) for this plot. */
export function DeviceTab({ live }: { live: PlotLive }) {
  const { reading, online, measuredAt, sensorDevices } = live;
  const hasRegisteredEsp32 =
    !!live.live &&
    sensorDevices.some(d => d.device_uid.toUpperCase() === live.live!.deviceUid.toUpperCase());
  const showUnregisteredEsp32 = !!(live.live && reading && !hasRegisteredEsp32);
  // Display newest-registered first, matching Web Admin /devices table order (device_id DESC).
  const orderedDevices = [...sensorDevices].reverse();
  const hasAnyDevice = orderedDevices.length > 0 || showUnregisteredEsp32;
  const anyOnline = online || orderedDevices.some(d => d.online);
  return (
    <>
      <Text accessibilityRole="header" style={s.pdTitle}>
        Thiết bị của ruộng
      </Text>
      {showUnregisteredEsp32 && live.live && reading && (
        <View style={s.pdSeason}>
          <View style={s.pdDeviceHead}>
            <View style={s.flTile}>
              <Icon name="cpu" size={24} color="#0a7544" />
            </View>
            <View style={s.farmGrow}>
              <Text style={s.flRowTitle}>{live.live.deviceUid}</Text>
              <Text style={s.flRowText}>{live.live.deviceUid} · Nhiệt độ & độ ẩm</Text>
            </View>
          </View>
          <View style={[s.pdChip, online ? s.pdChipGreen : s.pdChipGrey]}>
            <Icon
              name={online ? 'wifi' : 'wifi-off'}
              size={15}
              color={online ? '#087a3e' : '#52645a'}
            />
            <Text style={[s.pdChipText, online ? s.pdChipTextGreen : s.pdChipTextGrey]}>
              {online ? 'Trực tuyến' : 'Ngoại tuyến'}
            </Text>
          </View>
          <Text style={s.flRowText}>Cập nhật lúc {measuredAt}</Text>
          <View style={s.pdDates}>
            <View style={s.pdDate}>
              <Text style={s.pdDateLabel}>Nhiệt độ</Text>
              <Text style={s.pdDateValue}>{number(reading.temperature)}°C</Text>
            </View>
            <View style={s.pdDate}>
              <Text style={s.pdDateLabel}>Độ ẩm</Text>
              <Text style={s.pdDateValue}>{number(reading.humidity)}%</Text>
            </View>
          </View>
        </View>
      )}
      {orderedDevices.map(dev => (
        <RegisteredDeviceCard
          key={dev.id}
          device={dev}
          reading={reading}
          readingOnline={online}
          measuredAt={measuredAt}
        />
      ))}
      {!hasAnyDevice && (
        <View style={s.pdNote}>
          <Icon name="cpu" size={18} color="#0b6a99" />
          <Text style={s.pdNoteText}>Chưa nhận được số đo từ thiết bị nào cho ruộng này.</Text>
        </View>
      )}
      {!anyOnline && (
        <>
          <Text accessibilityRole="header" style={s.pdTitle}>
            Kiểm tra tại ruộng
          </Text>
          {[
            { icon: 'power' as const, text: 'Xem thiết bị đã được cấp nguồn và đèn có sáng.' },
            { icon: 'wifi' as const, text: 'Kiểm tra Wi-Fi tại ruộng còn hoạt động.' },
            { icon: 'refresh-cw' as const, text: 'Khởi động lại thiết bị rồi bấm Tải lại.' },
          ].map(step => (
            <View key={step.text} style={s.flRow}>
              <View style={s.flTile}>
                <Icon name={step.icon} size={20} color="#0a7544" />
              </View>
              <Text style={[s.flRowText, s.farmGrow]}>{step.text}</Text>
            </View>
          ))}
        </>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={live.refresh}
        style={({ pressed }) => [s.farmFab, s.pdButton, pressed && s.farmFabPressed]}
      >
        <Icon name="refresh-cw" size={19} color="#ffffff" />
        <Text style={s.farmFabText}>Tải lại</Text>
      </Pressable>
    </>
  );
}
