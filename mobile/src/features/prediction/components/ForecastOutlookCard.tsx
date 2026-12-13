import { Image, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../components/Design';
import { s } from '../../../styles/generated/styles';
import { diseaseName } from '../../diagnosis/scanHelpers';
import { fieldLooks, type FieldLevel } from '../../farms/fieldStatus';
import type { Esp32DiseaseRisk, Esp32InfectionRisk } from '../iotClient';
import { riskColors } from '../riskLevel';

const RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;
const SCALE = ['Thấp', 'Chú ý', 'Cao', 'Rất cao'];

// Photo credits: assets/images/disease/SOURCES.md.
const PHOTOS: Record<string, number> = {
  rice_blast: require('../../../../assets/images/disease/dao-on.jpg'),
  brown_spot: require('../../../../assets/images/disease/dom-nau.jpg'),
  sheath_blight: require('../../../../assets/images/disease/kho-van.jpg'),
};

const dayMonth = (date: string) => date.slice(5).split('-').reverse().join('/');

type Outlook = {
  look: FieldLevel;
  title: string;
  level?: Esp32DiseaseRisk['risk_level'];
  disease?: string;
  why?: string;
  days?: string;
};

/** One conclusion for the coming days, taken from the infection assessment. */
function outlookOf(risk: Esp32InfectionRisk | undefined, failed: boolean): Outlook {
  if (!risk)
    return { look: 'none', title: failed ? 'Chưa tải được đánh giá' : 'Đang đánh giá…' };
  const worst = Object.entries(risk.diseases).sort(
    (a, b) => RANK[b[1].risk_level] - RANK[a[1].risk_level],
  )[0];
  if (risk.status !== 'forecast_ready' || !worst)
    return { look: 'none', title: 'Chưa đủ dữ liệu', why: risk.message };
  const [disease, { risk_level, reasons, symptom_window: window }] = worst;
  if (risk_level === 'low')
    return { look: 'safe', title: 'Chưa thấy nguy cơ đáng kể', level: risk_level };
  const danger = risk_level !== 'medium';
  return {
    look: danger ? 'danger' : 'warning',
    title: diseaseName(disease),
    level: risk_level,
    disease,
    // The backend sentence ends with the dates, which have their own line here.
    why: reasons[0]?.split(';')[0].replace(/\.$/, ''),
    days: window ? `${dayMonth(window.from)} – ${dayMonth(window.to)}` : undefined,
  };
}

function Fact({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View style={s.fpFact}>
      <View style={s.fpFactIcon}>
        <Icon name={icon} size={18} color="#0a7544" />
      </View>
      <View style={s.farmGrow}>
        <Text style={s.fpMeta}>{label}</Text>
        <Text style={s.fpWhyWindow}>{value}</Text>
      </View>
    </View>
  );
}

/** The warning that must not be missed: disease and level, then when to look and why. */
export function ForecastOutlookCard({
  risk,
  failed,
}: {
  risk?: Esp32InfectionRisk;
  failed: boolean;
}) {
  const outlook = outlookOf(risk, failed);
  const color = riskColors[outlook.look === 'none' ? 'pending' : outlook.look];
  const ready = risk?.status === 'forecast_ready';
  const photo = outlook.disease ? PHOTOS[outlook.disease] : undefined;
  return (
    <View
      accessibilityRole="alert"
      testID="forecast-outlook"
      style={[s.fpAlert, { borderColor: color.accent }]}
    >
      <View style={[s.fpAlertHead, { backgroundColor: color.background }]}>
        <View style={s.farmGrow}>
          <View style={s.fpAlertTag}>
            <Icon name={fieldLooks[outlook.look].icon} size={15} color={color.text} />
            <Text style={[s.fpAlertLabel, { color: color.text }]}>NGUY CƠ 72 GIỜ TỚI</Text>
          </View>
          <Text style={[s.fpAlertTitle, { color: color.text }]}>{outlook.title}</Text>
        </View>
        {photo && <Image source={photo} resizeMode="cover" style={s.fpAlertPhoto} />}
      </View>
      <View style={s.fpAlertBody}>
        {outlook.level && (
          <View
            accessible
            accessibilityLabel={`Mức nguy cơ: ${SCALE[RANK[outlook.level]]}`}
            style={s.fpScale}
          >
            {SCALE.map((name, index) => {
              const reached = index <= RANK[outlook.level!];
              return (
                <View key={name} style={s.fpScaleStep}>
                  <View style={[s.fpScaleBar, reached && { backgroundColor: color.accent }]} />
                  <Text
                    style={[
                      s.fpScaleText,
                      index === RANK[outlook.level!] && [s.fpScaleNow, { color: color.text }],
                    ]}
                  >
                    {name}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
        {outlook.days && (
          <Fact icon="calendar" label="Vết bệnh có thể hiện" value={outlook.days} />
        )}
        {outlook.why &&
          (ready ? (
            <Fact icon="droplet" label="Vì sao" value={outlook.why} />
          ) : (
            <Text style={s.flRowText}>{outlook.why}</Text>
          ))}
        {ready && (
          <Text style={s.fpMeta}>
            {risk.projection_status === 'forecast_ready'
              ? 'Dựa vào số đo tối đa 7 ngày gần nhất và ước lượng 72 giờ tới.'
              : 'Dựa vào số đo đã có. Cần đủ 48 giờ số đo mới ước lượng được 72 giờ tới.'}
          </Text>
        )}
      </View>
    </View>
  );
}
