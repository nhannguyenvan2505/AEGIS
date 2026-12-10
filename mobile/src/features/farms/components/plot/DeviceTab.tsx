import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../../../components/Design';
import { s } from '../../../../styles/generated/styles';
import type { PlotLive } from '../../usePlotLive';

const number = (value: number) =>
  new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value);

/** The ESP32 that reports for this plot. "Online" only ever comes from a recent reading. */
export function DeviceTab({ live }: { live: PlotLive }) {
  const { reading, online, measuredAt } = live;
  return (
    <>
      <Text accessibilityRole="header" style={s.pdTitle}>
        Thiết bị của ruộng
      </Text>
      {live.live && reading ? (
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
      ) : (
        <View style={s.pdNote}>
          <Icon name="cpu" size={18} color="#0b6a99" />
          <Text style={s.pdNoteText}>Chưa nhận được số đo từ thiết bị nào cho ruộng này.</Text>
        </View>
      )}
      {!online && (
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
