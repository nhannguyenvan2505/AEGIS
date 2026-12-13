import { router } from 'expo-router';
import { Text } from 'react-native';
import { s } from '../../../styles/generated/styles';
import type { Esp32InfectionRisk } from '../iotClient';
import { DetailChecklist, type DetailStep } from './ForecastDetailUI';

const RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;

/** General field care per disease; it never names a pesticide. */
const CARE: Record<string, { sign: string; title: string; body: string }> = {
  rice_blast: {
    sign: 'vết hình thoi, giữa xám viền nâu',
    title: 'Tạm ngưng bón thêm đạm',
    body: 'Thừa đạm làm lá non mềm, dễ nhiễm đạo ôn. Giữ đủ nước, không để ruộng khô.',
  },
  sheath_blight: {
    sign: 'vết loang màu xám xanh ở bẹ lá sát mặt nước',
    title: 'Giữ ruộng thông thoáng',
    body: 'Không bón thừa đạm. Cân nhắc tháo bớt nước để gốc lúa khô ráo, hạn chế nấm lan.',
  },
  brown_spot: {
    sign: 'đốm nâu tròn nhỏ rải rác trên lá',
    title: 'Xem lại dinh dưỡng ruộng',
    body: 'Đốm nâu hay gặp ở ruộng thiếu dinh dưỡng. Bón cân đối, chú ý bổ sung kali.',
  },
};

const scan = { label: 'Mở Khám lúa AI', onPress: () => router.push('/diagnosis') };

const noSpray: DetailStep = {
  title: 'Không phun thuốc chỉ dựa vào dự báo',
  body: 'Nếu thấy triệu chứng, nhờ cán bộ kỹ thuật xác minh trước khi xử lý.',
};

function stepsFor(risk: Esp32InfectionRisk | undefined): DetailStep[] {
  const worst = Object.entries(risk?.status === 'forecast_ready' ? risk.diseases : {}).sort(
    (a, b) => RANK[b[1].risk_level] - RANK[a[1].risk_level],
  )[0];
  const care = worst && worst[1].risk_level !== 'low' ? CARE[worst[0]] : undefined;
  if (!care)
    return [
      {
        title: 'Thăm ruộng như thường lệ',
        body: 'Quan sát lá định kỳ, thấy vết lạ thì chụp lại để kiểm tra.',
        action: scan,
      },
      {
        title: 'Để thiết bị đo liên tục',
        body: 'Giữ nguồn điện và mạng ổn định để dự báo có đủ số đo.',
      },
    ];
  const urgent = worst[1].risk_level !== 'medium';
  const from = worst[1].symptom_window?.from.slice(5).split('-').reverse().join('/');
  // Today's look is a first pass; the warning card names the days symptoms may actually show.
  const again = from ? ` Xem lại từ ngày ${from}.` : '';
  return [
    {
      title: urgent ? 'Kiểm tra lá trong 24 giờ' : 'Kiểm tra lá trong 2–3 ngày',
      body: `Tìm ${care.sign}, thấy nghi ngờ thì chụp lại.${again}`,
      action: scan,
    },
    { title: care.title, body: care.body },
    noSpray,
  ];
}

/** What to do now, following the disease and level of the warning above. */
export function ForecastAdvice({ risk }: { risk?: Esp32InfectionRisk }) {
  return (
    <>
      <Text accessibilityRole="header" style={s.forecastDetailSectionTitle}>
        Khuyến nghị hành động
      </Text>
      <DetailChecklist steps={stepsFor(risk)} />
    </>
  );
}
