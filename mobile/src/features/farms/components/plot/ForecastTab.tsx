import { useCallback } from 'react';
import { router } from 'expo-router';
import { Image, Pressable, Text, View } from 'react-native';
import { Icon } from '../../../../components/Design';
import { ApiError } from '../../../../services/api';
import { useAuth } from '../../../../state/AuthContext';
import { s } from '../../../../styles/generated/styles';
import { HomeRisk } from '../../../dashboard/components/HomeRisk';
import { diseaseName } from '../../../diagnosis/scanHelpers';
import { fetchEsp32InfectionRisk, type Esp32DiseaseRisk } from '../../../prediction/iotClient';
import { fieldLooks, type FieldLevel } from '../../fieldStatus';
import { useFarmData } from '../../useFarmData';
import { FarmError, FarmLoading } from '../FarmUI';

// Photo credits: assets/images/disease/SOURCES.md.
const diseases = [
  { key: 'rice_blast', photo: require('../../../../../assets/images/disease/dao-on.jpg') },
  { key: 'brown_spot', photo: require('../../../../../assets/images/disease/dom-nau.jpg') },
  { key: 'sheath_blight', photo: require('../../../../../assets/images/disease/kho-van.jpg') },
] as const;

const levels: Record<Esp32DiseaseRisk['risk_level'], { label: string; look: FieldLevel }> = {
  low: { label: 'Nguy cơ thấp', look: 'safe' },
  medium: { label: 'Cần chú ý', look: 'warning' },
  high: { label: 'Nguy cơ cao', look: 'danger' },
  critical: { label: 'Nguy cơ rất cao', look: 'danger' },
};

/** Infection risk of each disease, from the same assessment as the forecast screen. */
export function DiseaseList({ token, plotId }: { token: string; plotId: string }) {
  const { expireSession } = useAuth();
  const loader = useCallback(async () => {
    try {
      return await fetchEsp32InfectionRisk(token, plotId);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401)
        void expireSession(token).catch(() => {});
      throw error;
    }
  }, [token, plotId, expireSession]);
  const { data, loading, error, reload } = useFarmData(loader);
  const ready = data?.status === 'forecast_ready';
  return (
    <>
      <FarmError message={error} retry={reload} />
      {loading && <FarmLoading />}
      {data && !ready && (
        <View style={s.pdNote}>
          <Icon name="info" size={18} color="#0b6a99" />
          <Text style={s.pdNoteText}>{data.message}</Text>
        </View>
      )}
      {data &&
        diseases.map(({ key, photo }) => {
          const risk = ready ? data.diseases[key] : undefined;
          const level = risk && levels[risk.risk_level];
          const look = fieldLooks[level?.look ?? 'none'];
          return (
            <View key={key} style={s.pdDisease}>
              <Image source={photo} resizeMode="cover" style={s.pdDiseasePhoto} />
              <View style={s.farmGrow}>
                <Text style={s.flRowTitle}>{diseaseName(key)}</Text>
                <View style={[s.pdChip, { backgroundColor: look.background }]}>
                  <Icon name={look.icon} size={15} color={look.color} />
                  <Text style={[s.pdChipText, { color: look.color }]}>
                    {level?.label ?? 'Chưa đủ dữ liệu'}
                  </Text>
                </View>
                {risk?.reasons.map(reason => (
                  <Text key={reason} style={s.flRowText}>
                    {reason}
                  </Text>
                ))}
              </View>
            </View>
          );
        })}
    </>
  );
}

export function ForecastTab({
  token,
  farmId,
  plotId,
}: {
  token?: string;
  farmId: string;
  plotId: string;
}) {
  return (
    <>
      <HomeRisk token={token} plotId={plotId} />
      <Text accessibilityRole="header" style={s.pdTitle}>
        Theo dõi theo bệnh
      </Text>
      {token ? (
        <DiseaseList token={token} plotId={plotId} />
      ) : (
        <View style={s.pdNote}>
          <Icon name="info" size={18} color="#0b6a99" />
          <Text style={s.pdNoteText}>Đăng nhập để xem đánh giá từng bệnh cho ruộng của bạn.</Text>
        </View>
      )}
      <View style={s.pdNote}>
        <Icon name="shield" size={18} color="#0b6a99" />
        <Text style={s.pdNoteText}>
          Cảnh báo giúp bạn ưu tiên đi kiểm tra, không khẳng định ruộng đã nhiễm bệnh.
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() =>
          router.push(
            token ? { pathname: '/analysis/[plotId]', params: { plotId, farmId } } : '/analysis',
          )
        }
        style={({ pressed }) => [s.farmFab, s.pdButton, pressed && s.farmFabPressed]}
      >
        <Text style={s.farmFabText}>Xem dự báo chi tiết</Text>
        <Icon name="arrow-right" size={19} color="#ffffff" />
      </Pressable>
    </>
  );
}
