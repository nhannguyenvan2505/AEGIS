import { useCallback } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { ApiError } from '../../../services/api';
import { useAuth } from '../../../state/AuthContext';
import { s } from '../../../styles/generated/styles';
import { diseaseName } from '../../diagnosis/scanHelpers';
import { useFarmData } from '../../farms/useFarmData';
import { detailDate } from '../forecastDetail';
import { fetchEsp32HourlyRisk, type Esp32DiseaseRisk } from '../iotClient';
import { DetailButton, DetailCard, DetailNotice, detailColors } from './ForecastDetailUI';

const TITLE = 'Đánh giá nguy cơ từ cảm biến';
const DISEASES = ['rice_blast', 'sheath_blight', 'brown_spot'] as const;
const LEVELS: Record<Esp32DiseaseRisk['risk_level'], string> = {
  low: 'Thấp',
  medium: 'Trung bình',
  high: 'Cao',
  critical: 'Rất cao',
};

// Threshold rules over the plot's hourly ESP32 readings; no simulated data and no AI model.
export function Esp32RiskCard({ token, plotId }: { token: string; plotId: string }) {
  const { expireSession } = useAuth();
  const loader = useCallback(async () => {
    try {
      return await fetchEsp32HourlyRisk(token, plotId);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401)
        void expireSession(token).catch(() => {});
      throw error;
    }
  }, [token, plotId, expireSession]);
  const { data, loading, error, reload } = useFarmData(loader);

  return (
    <View testID="forecast-esp32-risk">
      <DetailCard title={TITLE}>
        {loading && !data && <ActivityIndicator color={detailColors.teal} />}
        {!!error && <DetailNotice message={error} />}
        {data && (
          <>
            <Text style={s.forecastDetailMuted}>
              {data.coverage.complete_hours}/{data.coverage.window_hours} giờ có số đo · tính đến{' '}
              {detailDate(data.coverage.window_end, false, true)}
            </Text>
            {data.status !== 'forecast_ready' ? (
              <Text style={s.forecastDetailBody}>{data.message}</Text>
            ) : (
              DISEASES.map(key => {
                const risk = data.diseases[key];
                if (!risk) return null;
                const high = risk.risk_level === 'high' || risk.risk_level === 'critical';
                return (
                  <View key={key}>
                    <Text
                      style={[
                        s.forecastDetailHeading,
                        { color: detailColors[high ? 'high' : 'low'] },
                      ]}
                    >
                      {diseaseName(key)}: {LEVELS[risk.risk_level]}
                    </Text>
                    {risk.reasons.map(reason => (
                      <Text key={reason} style={s.forecastDetailBody}>
                        {reason}
                      </Text>
                    ))}
                  </View>
                );
              })
            )}
          </>
        )}
        <Text style={s.forecastDetailFootnote}>
          Đánh giá theo ngưỡng nhiệt độ và độ ẩm đo bằng ESP32, chưa kiểm chứng trên đồng ruộng và
          chưa xác nhận lúa đã nhiễm bệnh.
        </Text>
        <DetailButton
          title="Tải lại đánh giá"
          icon="refresh-cw"
          secondary
          disabled={loading}
          onPress={reload}
        />
      </DetailCard>
    </View>
  );
}
