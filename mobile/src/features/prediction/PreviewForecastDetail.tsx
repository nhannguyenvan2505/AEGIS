import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import type { Farm, FarmPlot, FarmSeason } from '../farms/client';
import { diseaseName } from '../diagnosis/scanHelpers';
import { currentSeason } from './forecastFields';
import { detailDate } from './forecastDetail';
import { usePlotIot } from './IotPreviewContext';
import {
  DetailCard,
  DetailChecklist,
  DetailHero,
  DetailMeta,
  DetailReadings,
  DetailReadingsHeader,
  ForecastDetailPage,
  detailColors,
} from './components/ForecastDetailUI';
import { ModelForecastCard } from './components/ModelForecastCard';

// Sensor microclimate warning for the plot, then the model's saved forecast when the backend has one.
export function PreviewForecastDetail({
  token,
  farm,
  plot,
  seasons,
}: {
  token: string;
  farm: Farm;
  plot: FarmPlot;
  seasons: FarmSeason[];
}) {
  const { readings, forecast, refresh, liveIot } = usePlotIot(plot.id);
  const season = currentSeason(seasons);
  const model = (
    <ModelForecastCard key={season?.id ?? plot.id} token={token} plot={plot} season={season} />
  );
  if (!forecast)
    return (
      <ForecastDetailPage onRefresh={refresh}>
        <DetailHero
          status={{ label: 'Chưa có số đo', tone: 'pending' }}
          farm={farm}
          plot={plot}
          season={season}
          readState="Đang chờ"
          title="Chờ số đo từ cảm biến"
          time="Chưa có số đo"
          note="Cảnh báo vi khí hậu sẽ hiển thị khi ruộng nhận được số đo từ thiết bị ESP32."
        />
        <DetailReadingsHeader onRefresh={refresh} />
        <DetailReadings readings={readings} />
        {model}
      </ForecastDetailPage>
    );
  const { status } = forecast;
  const high = status.tone === 'high';
  // Name only the disease the sensor alert points to; the other advice stays generic.
  const disease = liveIot ? liveIot.alert.disease : 'rice_blast';
  return (
    <ForecastDetailPage onRefresh={refresh}>
      <DetailHero
        status={status}
        farm={farm}
        plot={plot}
        season={season}
        readState="Đang theo dõi"
        title={forecast.title}
        time={detailDate(forecast.issuedAt, false, true)}
        note="Đánh giá điều kiện môi trường để ưu tiên kiểm tra, chưa xác nhận lúa đã nhiễm bệnh."
      />

      <DetailCard title="Phân tích nguyên nhân">
        <Text testID="forecast-explanation" style={s.forecastDetailBody}>
          {forecast.explanation}
        </Text>
        <View style={s.forecastDetailMetadata}>
          <DetailMeta
            label="Nguồn dữ liệu"
            value={liveIot ? `ESP32 MQTT (${liveIot.deviceUid})` : 'Số đo IoT của ruộng'}
          />
          <DetailMeta label="Đo lúc" value={detailDate(readings.observedAt, false, true)} />
        </View>
      </DetailCard>

      <DetailReadingsHeader onRefresh={refresh} />
      <DetailReadings readings={readings} />
      <Text style={s.forecastDetailFootnote}>
        Đo lúc {detailDate(readings.observedAt, false, true)} · dấu — là chưa có số đo.
      </Text>

      <View
        testID="forecast-outlook"
        style={[
          s.forecastDetailOutlook,
          high ? s.forecastDetailOutlookHigh : s.forecastDetailOutlookLow,
        ]}
      >
        <View style={s.forecastDetailOutlookLabel}>
          <Icon
            name={high ? 'alert-triangle' : 'activity'}
            size={16}
            color={detailColors[status.tone]}
          />
          <Text style={[s.forecastDetailOutlookEyebrow, { color: detailColors[status.tone] }]}>
            {status.label.toLocaleUpperCase('vi-VN')} · THEO SỐ ĐO MỚI NHẤT
          </Text>
        </View>
        <Text style={s.forecastDetailOutlookTitle}>
          {disease ? diseaseName(disease) : 'Điều kiện vi khí hậu'}
        </Text>
        <Text style={s.forecastDetailBody}>{forecast.outlook}</Text>
        <Text style={s.forecastDetailFootnote}>
          Cảnh báo vi khí hậu tại thời điểm đo, không phải dự báo cho những ngày tới.
        </Text>
      </View>

      {model}

      <Text accessibilityRole="header" style={s.forecastDetailSectionTitle}>
        Khuyến nghị hành động
      </Text>
      <DetailChecklist
        steps={[
          {
            title: high ? 'Kiểm tra lá trong 24 giờ' : 'Tiếp tục quan sát lá lúa',
            body:
              high && disease === 'rice_blast'
                ? 'Chú ý vết hình thoi, tâm xám và viền nâu. Chụp rõ hai mặt lá nếu phát hiện dấu hiệu bất thường.'
                : 'Quan sát lá định kỳ và chụp lại các vùng có dấu hiệu bất thường để kiểm tra thêm.',
            action: { label: 'Mở Khám lúa AI', onPress: () => router.push('/diagnosis') },
          },
          {
            title: high ? 'Theo dõi độ ẩm sau mưa' : 'Theo dõi điều kiện ruộng',
            body: high
              ? 'Kiểm tra lại số đo sau mưa hoặc khi lá còn ướt.'
              : 'Cập nhật số đo khi có mưa, độ ẩm tăng hoặc điều kiện ruộng thay đổi.',
          },
          {
            title: 'Không phun thuốc chỉ dựa vào cảnh báo',
            body: 'Nếu thấy triệu chứng, nhờ cán bộ kỹ thuật xác minh trước khi xử lý.',
          },
        ]}
      />
    </ForecastDetailPage>
  );
}
