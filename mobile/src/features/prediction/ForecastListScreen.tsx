import { useCallback, useMemo, type ReactNode } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNavigation } from '../../components/BottomNavigation';
import { colors as theme } from '../../constants/theme';
import { AppHeader, HeaderIconButton } from '../../components/AppHeader';
import { PageBackdrop } from '../../components/PageBackdrop';
import { Icon, type IconName } from '../../components/Design';
import { useAuth } from '../../state/AuthContext';
import { ApiError } from '../../services/api';
import { useFarmData } from '../farms/useFarmData';
import { s } from '../../styles/generated/styles';
import {
  fieldArea,
  fieldStatus,
  forecastNumber,
  loadForecastFarms,
  type ForecastFarm,
  type ForecastField,
} from './forecastFields';
import { simulatedSensors } from '../dashboard/simulatedSensors';
import { IOT_PREVIEW_ENABLED } from './iotPreview';
import { usePlotIot } from './IotPreviewContext';
import { riskColors, riskLevel } from './riskLevel';

export function ForecastPage({
  children,
  summary,
  refreshing = false,
  onRefresh,
}: {
  children: ReactNode;
  summary?: string;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  return (
    <SafeAreaView style={s.forecastPage}>
      <PageBackdrop />
      <AppHeader
        title="Dự báo mùa vụ"
        subtitle={summary}
        avatar
        right={
          onRefresh ? (
            <HeaderIconButton
              icon="refresh-cw"
              label="Tải lại danh sách dự báo"
              onPress={() => {
                if (!refreshing) onRefresh();
              }}
            />
          ) : undefined
        }
      />
      <ScrollView
        contentContainerStyle={s.forecastScroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={theme.primary}
            />
          ) : undefined
        }
      >
        <View style={s.forecastColumn}>{children}</View>
      </ScrollView>
      <BottomNavigation />
    </SafeAreaView>
  );
}

function ForecastMessage({
  title,
  description,
  icon = 'layers',
  action,
  onPress,
}: {
  title: string;
  description: string;
  icon?: IconName;
  action?: string;
  onPress?: () => void;
}) {
  return (
    <View style={s.forecastEmpty}>
      <View style={s.forecastEmptyIcon}>
        <Icon name={icon} size={27} color={theme.primary} />
      </View>
      <Text style={s.forecastEmptyTitle}>{title}</Text>
      <Text style={s.forecastEmptyText}>{description}</Text>
      {action && onPress && (
        <Pressable accessibilityRole="button" onPress={onPress} style={s.forecastAction}>
          <Text style={s.forecastActionText}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

function IoTMetric({
  label,
  value,
  unit,
  divided,
}: {
  label: string;
  value: number | null;
  unit?: string;
  divided: boolean;
}) {
  return (
    <View
      style={[s.forecastMetric, divided && s.forecastMetricDivided]}
      accessible
      accessibilityLabel={`${label}: ${value === null ? 'Chưa có số đo' : forecastNumber(value) + (unit ?? '')}`}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        maxFontSizeMultiplier={1.2}
        style={[s.forecastMetricValue, value === null && s.forecastMissingValue]}
      >
        {value === null ? '—' : forecastNumber(value)}
        {value !== null && unit && <Text style={s.forecastMetricUnit}>{unit}</Text>}
      </Text>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={s.forecastMetricLabel}>
        {label}
      </Text>
    </View>
  );
}

function FieldCard({ field, farmId }: { field: ForecastField; farmId: string }) {
  const { readings, forecast } = usePlotIot(field.plot.id, field.source);
  const simulated = useMemo(
    () => simulatedSensors.get(field.plot.id, readings.observedAt ?? 'none'),
    [field.plot.id, readings.observedAt],
  );
  const soilPh = readings.soilPh ?? simulated.soilPh;
  const rainfall = readings.rainfall ?? simulated.rainfall;
  const status = forecast?.status ?? fieldStatus(field);
  const risk = riskColors[riskLevel(status)];
  const area =
    field.plot.area_ha === null
      ? 'Chưa nhập diện tích'
      : `${forecastNumber(field.plot.area_ha, 2)} ha`;
  const observed = readings.observedAt ? new Date(readings.observedAt) : null;
  const stamp = observed
    ? `${observed.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${observed.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`
    : '';
  return (
    <Pressable
      testID={`forecast-field-${field.plot.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${field.plot.name}, ${area}, ${status.label}`}
      accessibilityHint="Mở chi tiết dự báo của ruộng này"
      onPress={() =>
        router.push({ pathname: '/analysis/[plotId]', params: { plotId: field.plot.id, farmId } })
      }
      style={({ pressed }) => [s.forecastField, pressed && s.forecastFieldPressed]}
    >
      <View style={s.forecastFieldHeader}>
        <View style={s.forecastGrow}>
          <Text numberOfLines={1} style={s.forecastFieldName}>
            {field.plot.name}
          </Text>
          <Text numberOfLines={1} style={s.forecastFieldMeta}>
            {area}
            {field.season ? ` · ${field.season.name}` : ''}
          </Text>
        </View>
        <View style={[s.forecastRisk, { backgroundColor: risk.background }]}>
          <Text numberOfLines={1} style={[s.forecastRiskText, { color: risk.text }]}>
            {status.label}
          </Text>
        </View>
      </View>
      <View style={s.forecastMetrics}>
        <IoTMetric label="Nhiệt độ" value={readings.temperature} unit="°C" divided={false} />
        <IoTMetric label="Độ ẩm" value={readings.humidity} unit="%" divided />
        <IoTMetric label="pH đất" value={soilPh} divided />
        <IoTMetric label="Lượng mưa" value={rainfall} unit="mm" divided />
      </View>
      <View style={s.forecastFieldFooter}>
        <Text style={s.forecastTimeText}>{observed ? `Cập nhật ${stamp}` : 'Chờ dữ liệu IoT'}</Text>
        <Text style={s.forecastViewLink}>Chi tiết dự báo →</Text>
      </View>
    </Pressable>
  );
}

function FarmGroup({ group }: { group: ForecastFarm }) {
  return (
    <View style={s.forecastFarm} testID={`forecast-farm-${group.farm.id}`}>
      <Text accessibilityRole="header" numberOfLines={2} style={s.forecastFarmName}>
        {group.farm.name}
        {!!group.farm.address && <Text style={s.forecastFarmAddress}> · {group.farm.address}</Text>}
      </Text>
      {group.error ? (
        <Text accessibilityRole="alert" style={s.forecastInlineError}>
          {group.error}
        </Text>
      ) : group.fields.length ? (
        group.fields.map(field => (
          <FieldCard key={field.plot.id} field={field} farmId={group.farm.id} />
        ))
      ) : (
        <Text style={s.forecastFarmEmpty}>Nông trại chưa có ruộng để dự báo.</Text>
      )}
    </View>
  );
}

function ConnectedForecastList({ token }: { token: string }) {
  const { expireSession } = useAuth();
  const loader = useCallback(async () => {
    try {
      return await loadForecastFarms(token, { readForecast: !IOT_PREVIEW_ENABLED });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401)
        void expireSession(token).catch(() => {});
      throw error;
    }
  }, [token, expireSession]);
  const resource = useFarmData(loader);
  const groups = resource.data;
  const plots = groups?.flatMap(group => group.fields.map(field => field.plot));
  const area = fieldArea(plots ?? []);
  const partial = groups?.some(group => group.error);
  const summary = groups
    ? `${plots?.length} ruộng · ${groups.length} nông trại · ${
        partial
          ? 'Chưa tải đầy đủ'
          : area.missing
            ? 'Chưa đủ diện tích'
            : `${forecastNumber(area.total, 2)} ha`
      }`
    : undefined;
  return (
    <ForecastPage
      summary={summary}
      refreshing={resource.loading && !!groups}
      onRefresh={resource.reload}
    >
      {resource.loading && !groups && (
        <View style={s.forecastLoading}>
          <ActivityIndicator color={theme.primary} />
          <Text style={s.forecastSubtitle}>Đang tải các ruộng của bạn…</Text>
        </View>
      )}
      {!!resource.error && (
        <ForecastMessage
          title="Chưa tải được danh sách"
          description={resource.error}
          icon="wifi-off"
          action="Thử lại"
          onPress={resource.reload}
        />
      )}
      {groups?.length === 0 && (
        <ForecastMessage
          title="Chưa có ruộng để dự báo"
          description="Các ruộng trong nông trại của bạn sẽ xuất hiện tại đây khi có dữ liệu."
        />
      )}
      {groups?.map(group => (
        <FarmGroup key={group.farm.id} group={group} />
      ))}
      {!!groups?.length && (
        <Text style={s.forecastDataNote}>Số đo và dự báo được theo dõi riêng cho từng ruộng.</Text>
      )}
    </ForecastPage>
  );
}

export function ForecastListScreen() {
  const { session, ready, error } = useAuth();
  if (session)
    return <ConnectedForecastList key={session.access_token} token={session.access_token} />;
  return (
    <ForecastPage>
      {ready ? (
        <ForecastMessage
          title="Dự báo theo từng ruộng"
          icon="map"
          description={
            error || 'Đăng nhập để xem ruộng trong nông trại và dữ liệu môi trường của bạn.'
          }
          action="Đăng nhập"
          onPress={() => router.push('/login')}
        />
      ) : (
        <View style={s.forecastLoading}>
          <ActivityIndicator color={theme.primary} />
          <Text style={s.forecastSubtitle}>Đang khôi phục phiên…</Text>
        </View>
      )}
    </ForecastPage>
  );
}
