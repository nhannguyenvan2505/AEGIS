import { Text, View } from 'react-native';
import { Icon } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import type { Forecast } from '../client';
import { detailDate } from '../forecastDetail';
import { forecastNumber } from '../forecastFields';
import { detailColors } from './ForecastDetailUI';

/** Optional reference card from the synthetic 72h ML worker; never replaces real ESP32 risk. */
export function ExperimentalAiCard({
  forecast,
  hasSeason,
  failed,
}: {
  forecast: Forecast | null | undefined;
  hasSeason: boolean;
  failed: boolean;
}) {
  const score = forecast?.status === 'forecast_ready' ? forecast.score : null;
  const ready = forecast !== null && forecast !== undefined && score !== null;
  const high = ready && forecast.predicted_event === 1;
  return (
    <View
      testID="experimental-ai-card"
      style={[
        s.forecastDetailOutlook,
        high
          ? s.forecastDetailOutlookHigh
          : ready
            ? s.forecastDetailOutlookLow
            : s.forecastDetailOutlookPending,
      ]}
    >
      <View style={s.forecastDetailOutlookLabel}>
        <Icon
          name={high ? 'alert-triangle' : 'cpu'}
          size={16}
          color={detailColors[high ? 'high' : ready ? 'low' : 'pending']}
        />
        <Text
          style={[
            s.forecastDetailOutlookEyebrow,
            { color: detailColors[high ? 'high' : ready ? 'low' : 'pending'] },
          ]}
        >
          [MÔ HÌNH AI THỬ NGHIỆM · DỮ LIỆU MẪU] · 72H
        </Text>
      </View>
      <Text style={s.forecastDetailOutlookTitle}>Đạo ôn lá (tham khảo)</Text>
      {ready ? (
        <>
          <Text style={s.forecastDetailBody}>
            {high ? 'Nguy cơ cao' : 'Nguy cơ thấp'} · Điểm mô hình {forecastNumber(score, 3)} (chưa
            hiệu chuẩn).
          </Text>
          <Text style={s.forecastDetailFootnote}>
            Cửa sổ 72 giờ đến {detailDate(forecast.target_window_end)} · Nguồn dữ liệu mẫu tổng
            hợp, không thay thế số đo ESP32 thật.
          </Text>
        </>
      ) : (
        <Text style={s.forecastDetailBody}>
          {!hasSeason
            ? 'Mùa vụ chưa được tạo nên chưa có dữ liệu tham khảo từ mô hình AI thử nghiệm.'
            : failed
              ? 'Chưa kết nối được dịch vụ AI thử nghiệm (cổng 8001); phần dự báo ESP32 thật phía trên vẫn hoạt động bình thường.'
              : 'Chưa có bản dự báo AI thử nghiệm (72h) cho mùa vụ này.'}
        </Text>
      )}
    </View>
  );
}
