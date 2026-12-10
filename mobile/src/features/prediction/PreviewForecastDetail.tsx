import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import type { Farm, FarmPlot, FarmSeason } from '../farms/client';
import { HomeRisk } from '../dashboard/components/HomeRisk';
import { HomeStatusHero } from '../dashboard/components/HomeStatusHero';
import { DiseaseList } from '../farms/components/plot/ForecastTab';
import { Reading } from '../farms/components/PlotCard';
import { usePlotLive } from '../farms/usePlotLive';
import { currentSeason, forecastNumber } from './forecastFields';
import { ForecastDetailPage } from './components/ForecastDetailUI';

function Step({
  icon,
  title,
  body,
  onPress,
}: {
  icon: IconName;
  title: string;
  body: string;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [s.flRow, pressed && s.farmPressed]}
    >
      <View style={s.flTile}>
        <Icon name={icon} size={22} color="#0a7544" />
      </View>
      <View style={s.farmGrow}>
        <Text style={s.flRowTitle}>{title}</Text>
        <Text style={s.flRowText}>{body}</Text>
      </View>
      {onPress && <Icon name="chevron-right" size={20} color="#52645a" />}
    </Pressable>
  );
}

// What the field needs first: its state, the next three days, each disease, what to do,
// and only then why.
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
  const { reading, status, online, measuredAt, forecast, live, refresh } = usePlotLive(plot.id);
  const season = currentSeason(seasons);
  const level = status.level === 'none' ? 'unknown' : status.level;
  const alerting = level === 'warning' || level === 'danger';
  const disease = reading?.alert.disease;
  // An old reading must not read as the current state of the field.
  const heroText = !reading
    ? 'Cảnh báo sẽ hiện khi ruộng nhận được số đo từ thiết bị ESP32.'
    : !online
      ? `Theo số đo cuối lúc ${measuredAt}, thiết bị đang ngoại tuyến.`
      : alerting
        ? 'Kiểm tra lá trong 24 giờ tới.'
        : 'Tiếp tục theo dõi số đo tại ruộng.';
  return (
    <ForecastDetailPage
      title={plot.name}
      eyebrow={[farm.name, season?.name.split(' (')[0]]
        .filter(Boolean)
        .join(' · ')
        .toLocaleUpperCase('vi-VN')}
      onRefresh={refresh}
    >
      <HomeStatusHero
        status={level}
        disease={disease}
        title={status.label}
        text={heroText}
        plotName={plot.name}
        plotMeta=""
        hasPlot
        sample={false}
        actionLabel="Quét lá kiểm tra"
        onOpenForecast={() => router.push('/diagnosis')}
      />
      <HomeRisk token={token} plotId={plot.id} />

      <Text accessibilityRole="header" style={s.pdTitle}>
        Theo dõi theo bệnh
      </Text>
      <DiseaseList key={plot.id} token={token} plotId={plot.id} />

      <Text accessibilityRole="header" style={s.pdTitle}>
        Việc nên làm
      </Text>
      <Step
        icon="search"
        title={alerting ? 'Kiểm tra lá trong 24 giờ' : 'Tiếp tục quan sát lá lúa'}
        body={
          alerting && disease === 'rice_blast'
            ? 'Chú ý vết hình thoi, tâm xám, viền nâu. Chạm để chụp lá kiểm tra.'
            : 'Chạm để chụp những lá có dấu hiệu bất thường.'
        }
        onPress={() => router.push('/diagnosis')}
      />
      <Step
        icon="droplet"
        title={alerting ? 'Theo dõi độ ẩm sau mưa' : 'Theo dõi điều kiện ruộng'}
        body={
          alerting
            ? 'Kiểm tra lại số đo sau mưa hoặc khi lá còn ướt.'
            : 'Xem lại số đo khi có mưa hoặc độ ẩm tăng.'
        }
      />
      <Step
        icon="shield"
        title="Đừng phun thuốc chỉ vì cảnh báo"
        body="Thấy triệu chứng thì nhờ cán bộ kỹ thuật xác minh trước khi xử lý."
      />

      <Text accessibilityRole="header" style={s.pdTitle}>
        Vì sao có đánh giá này
      </Text>
      <View style={s.pdSeason}>
        {reading && forecast ? (
          <>
            <Text testID="forecast-explanation" style={s.fcBody}>
              {forecast.explanation}
            </Text>
            <View style={s.flReadings}>
              <Reading
                icon="thermometer"
                color="#d2570c"
                label="Nhiệt độ"
                value={`${forecastNumber(reading.temperature)}°C`}
              />
              <Reading
                icon="droplet"
                color="#0b6a99"
                label="Độ ẩm"
                value={`${forecastNumber(reading.humidity)}%`}
              />
            </View>
            <View testID="forecast-outlook" style={[s.pdNote, s.fcOutlook]}>
              <Icon name="info" size={18} color="#0b6a99" />
              <Text style={s.pdNoteText}>{forecast.outlook}</Text>
            </View>
            <Text style={s.flStale}>
              Thiết bị {live?.deviceUid} · đo lúc {measuredAt}. Cảnh báo vi khí hậu tại thời điểm
              đo, không phải dự báo cho những ngày tới.
            </Text>
          </>
        ) : (
          <Text style={s.fcBody}>
            Ruộng chưa có số đo nên chưa thể đánh giá. Hãy kiểm tra thiết bị tại ruộng.
          </Text>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push(`/farms/${farm.id}/plots/${plot.id}`)}
        style={({ pressed }) => [s.farmFab, s.pdButton, pressed && s.farmFabPressed]}
      >
        <Text style={s.farmFabText}>Mở ruộng</Text>
        <Icon name="arrow-right" size={19} color="#ffffff" />
      </Pressable>
    </ForecastDetailPage>
  );
}
