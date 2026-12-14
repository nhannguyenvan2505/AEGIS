import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../../components/Design';
import { s } from '../../../../styles/generated/styles';
import type { PlotSensorDevice } from '../../../prediction/iotClient';
import type { PlotLive } from '../../usePlotLive';

const number = (value: number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value);

const SENSOR_META: Record<
  'soil_ph' | 'rainfall',
  { label: string; unit: string; icon: IconName }
> = {
  soil_ph: { label: 'pH đất', unit: ' pH', icon: 'activity' },
  rainfall: { label: 'Lượng mưa (24h)', unit: ' mm', icon: 'cloud-rain' },
};

function CompanionSensorCard({ device }: { device: PlotSensorDevice }) {
  if (device.sensor_type !== 'soil_ph' && device.sensor_type !== 'rainfall') return null;
  const meta = SENSOR_META[device.sensor_type];
  const observed = device.observed_at ? new Date(device.observed_at) : null;
  const stamp =
    observed && !Number.isNaN(observed.getTime())
      ? `${observed.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ngày ${observed.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`
      : null;
  return (
    <View style={s.pdSeason}>
      <View style={s.pdDeviceHead}>
        <View style={s.flTile}>
          <Icon name={meta.icon} size={24} color="#0a7544" />
        </View>
        <View style={s.farmGrow}>
          <Text style={s.flRowTitle}>{device.device_name || device.device_code}</Text>
          <Text style={s.flRowText}>
            {device.device_code} · {meta.label}
            {device.is_simulated ? ' · Mô phỏng' : ''}
          </Text>
        </View>
      </View>
      <View style={[s.pdChip, device.online ? s.pdChipGreen : s.pdChipGrey]}>
        <Icon
          name={device.online ? 'wifi' : 'wifi-off'}
          size={15}
          color={device.online ? '#087a3e' : '#52645a'}
        />
        <Text style={[s.pdChipText, device.online ? s.pdChipTextGreen : s.pdChipTextGrey]}>
          {device.online ? 'Trực tuyến' : 'Ngoại tuyến'}
        </Text>
      </View>
      {!!stamp && <Text style={s.flRowText}>Số đo cuối lúc {stamp}</Text>}
      <View style={s.pdDates}>
        <View style={s.pdDate}>
          <Text style={s.pdDateLabel}>{meta.label}</Text>
          <Text style={s.pdDateValue}>
            {device.last_value !== null ? `${number(device.last_value)}${meta.unit}` : '—'}
          </Text>
        </View>
      </View>
    </View>
  );
}

/** The ESP32 and registered companion sensors that report for this plot. */
export function DeviceTab({ live }: { live: PlotLive }) {
  const { reading, online, measuredAt, sensorDevices } = live;
  const companionDevices = sensorDevices.filter(
    d => d.sensor_type === 'soil_ph' || d.sensor_type === 'rainfall',
  );
  const hasAnyDevice = (live.live && reading) || companionDevices.length > 0;
  const anyOnline = online || companionDevices.some(d => d.online);
  return (
    <>
      <Text accessibilityRole="header" style={s.pdTitle}>
        Thiết bị của ruộng
      </Text>
      {live.live && reading && (
        <View style={s.pdSeason}>
          <View style={s.pdDeviceHead}>
            <View style={s.flTile}>
              <Icon name="cpu" size={24} color="#0a7544" />
            </View>
            <View style={s.farmGrow}>
              <Text style={s.flRowTitle}>{live.live.deviceUid}</Text>
              <Text style={s.flRowText}>Cảm biến ESP32</Text>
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
          <Text style={s.flRowText}>Số đo cuối lúc {measuredAt}</Text>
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
      {companionDevices.map(dev => (
        <CompanionSensorCard key={dev.id} device={dev} />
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
