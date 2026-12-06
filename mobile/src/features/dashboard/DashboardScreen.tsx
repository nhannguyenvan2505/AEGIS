import { useCallback, useEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import {
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNavigation } from '../../components/BottomNavigation';
import { Icon } from '../../components/Design';
import { PageBackdrop } from '../../components/PageBackdrop';
import { colors as theme } from '../../constants/theme';
import { useAuth } from '../../state/AuthContext';
import { s } from '../../styles/generated/styles';
import { useFarmWorkspace } from '../farms/FarmWorkspace';
import { useFarmData } from '../farms/useFarmData';
import { useUnreadAlerts } from '../forecast-notifications/useUnreadAlerts';
import type { FarmPlot } from '../farms/client';
import { forecastNumber } from '../prediction/forecastFields';
import { usePlotIot } from '../prediction/IotPreviewContext';
import { HomeMetric, HomeSheet, homeColors as colors } from './components/HomeUI';
import { HomePlotPicker } from './components/HomePlotPicker';
import { simulatedSensors } from './simulatedSensors';
import { cachedHomePlot, claimFarmRestore, readHomePlot, saveHomePlot } from './homePlotStorage';

const sensorLabels = ['Nhiệt độ', 'Độ ẩm không khí', 'pH đất (mô phỏng)', 'Lượng mưa (mô phỏng)'];
// The API has no device presence flag, so a recent reading is what counts as online.
const ONLINE_WINDOW_MS = 30 * 1000;

function DashboardHome() {
  const { ready, session } = useAuth();
  const workspace = useFarmWorkspace();
  const { loadPlots, load, selectedFarmId, selectFarm } = workspace;
  const farm = ready
    ? (workspace.farms.find(item => item.id === selectedFarmId) ?? workspace.farms[0])
    : undefined;
  const farmId = farm?.id;
  const loader = useCallback(
    async () => ({ farmId, plots: farmId ? await loadPlots(farmId) : [] }),
    [farmId, loadPlots],
  );
  const resource = useFarmData(loader);
  const plots = resource.data && resource.data.farmId === farmId ? resource.data.plots : [];
  const [selectedPlot, setSelectedPlot] = useState<FarmPlot>();
  // Ruộng chọn lần cuối được nhớ theo tài khoản, để đổi tab hay mở lại app vẫn về đúng ruộng đó.
  const userId = session?.user.id;
  const [saved, setSaved] = useState(() => (userId ? cachedHomePlot(userId) : undefined));
  useEffect(() => {
    if (!userId) return;
    let live = true;
    void readHomePlot(userId).then(choice => {
      if (live) setSaved(choice);
    });
    return () => {
      live = false;
    };
  }, [userId]);
  useEffect(() => {
    if (!userId || !saved || !workspace.farms.some(item => item.id === saved.farmId)) return;
    if (claimFarmRestore(userId) && saved.farmId !== selectedFarmId) selectFarm(saved.farmId);
  }, [userId, saved, workspace.farms, selectedFarmId, selectFarm]);
  const wantedPlotId =
    selectedPlot && selectedPlot.farm_id === farmId
      ? selectedPlot.id
      : saved && saved.farmId === farmId
        ? saved.plotId
        : undefined;
  const plot =
    resource.data?.farmId === farmId
      ? (plots.find(item => item.id === wantedPlotId) ?? plots[0])
      : selectedPlot?.farm_id === farmId
        ? selectedPlot
        : undefined;
  const [sheet, setSheet] = useState<'plots' | 'sensors'>();
  const hasUnread = useUnreadAlerts(session?.access_token);
  const { fontScale, width } = useWindowDimensions();
  const single = fontScale > 1.8 || width < 300;
  const { readings, forecast: outlook, refresh: refreshIot, liveIot } = usePlotIot(plot?.id);
  // Đồng hồ tự chạy: trạng thái Trực tuyến/Ngoại tuyến phải tự chuyển khi quá ngưỡng, kể cả khi ruộng không còn nhận số đo mới
  // (nếu chỉ tính khi vẽ lại màn hình thì nhãn sẽ đứng yên ở "Trực tuyến").
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  const date = new Date(nowMs);
  const day = date.toLocaleDateString('vi-VN', { weekday: 'long' });
  const shortDate = date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
  // pH đất và lượng mưa: số mô phỏng (ESP32 không đo hai đại lượng này).
  const plotId = plot?.id;
  const observedAt = readings.observedAt;
  const simulated = useMemo(
    () => (plotId ? simulatedSensors.get(plotId, observedAt ?? 'none') : null),
    [plotId, observedAt],
  );
  const measured = readings.observedAt ? new Date(readings.observedAt) : null;
  const stamp = measured
    ? `${measured.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${measured.toLocaleDateString('vi-VN')}`
    : 'Chưa có số đo';
  const online = !!measured && date.getTime() - measured.getTime() <= ONLINE_WINDOW_MS;
  const measuredTime = measured?.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const measuredToday = measured?.toDateString() === date.toDateString();
  const connection = !measured
    ? 'Chưa có số đo'
    : online
      ? `Trực tuyến · ${measuredTime}`
      : `Ngoại tuyến · ${measuredTime}${measuredToday ? '' : ` ${measured.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })}`}`;
  const highRisk = outlook?.status.tone === 'high' && liveIot ? liveIot.alert : undefined;
  const alertHeadline = highRisk
    ? `${highRisk.title}${readings.humidity === null ? '' : ` (Độ ẩm ${forecastNumber(readings.humidity)}%)`}`
    : '';
  const plotSummary = plot
    ? [
        farm?.name,
        plot.area_ha === null ? 'Chưa nhập diện tích' : `${forecastNumber(plot.area_ha, 2)} ha`,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Chạm để chọn nông trại và ruộng';
  const plotTitle =
    plot?.name ??
    (resource.loading || workspace.loading || !ready
      ? 'Đang tải ruộng…'
      : 'Chọn ruộng để theo dõi');
  const refreshing = (workspace.loading || resource.loading) && !!farm;

  function refresh() {
    refreshIot();
    void load();
    resource.reload();
  }
  function openForecast() {
    if (session && plot && farm)
      router.push({ pathname: '/analysis/[plotId]', params: { plotId: plot.id, farmId: farm.id } });
    else router.push('/analysis');
  }

  return (
    <SafeAreaView style={s.homePage}>
      <PageBackdrop />
      <ScrollView
        contentContainerStyle={s.homeScroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.green} />
        }
      >
        <View style={s.homeColumn}>
          <View style={s.homeHeader}>
            <Text accessibilityRole="header" style={s.homeBrand}>
              AEGIS
              <Text style={s.homeDate}>
                {' '}
                · {day}, {shortDate}
              </Text>
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                hasUnread ? 'Mở thông báo, có thông báo chưa đọc' : 'Mở thông báo'
              }
              hitSlop={4}
              onPress={() => router.push('/notifications')}
              style={({ pressed }) => [s.homeNotification, pressed && s.homePressed]}
            >
              <Icon name="bell" color={colors.ink} size={19} />
              {hasUnread && <View style={s.homeNotificationDot} />}
            </Pressable>
          </View>

          <Pressable
            testID="home-field-selector"
            accessibilityRole="button"
            accessibilityLabel={
              plot ? `Đổi ruộng đang theo dõi, ${plot.name}` : 'Chọn ruộng đang theo dõi'
            }
            accessibilityHint="Mở danh sách nông trại và ruộng"
            onPress={() => setSheet('plots')}
            style={({ pressed }) => [s.homeFieldCard, pressed && s.homePressed]}
          >
            <Image
              source={require('../../../assets/images/rice-field-morning.jpg')}
              resizeMode="cover"
              style={s.homeFieldImage}
              accessible={false}
            />
            <View style={s.homeGrow}>
              <Text numberOfLines={1} style={s.homeFieldName}>
                {plotTitle}
              </Text>
              <Text numberOfLines={1} style={s.homeFarmName}>
                {plotSummary}
              </Text>
              {!!plot && (
                <View style={s.homeFieldBadge}>
                  <Text style={s.homeFieldBadgeText}>Đang theo dõi</Text>
                </View>
              )}
            </View>
            <View style={s.homeFieldChevron}>
              <Icon name="chevron-down" size={18} color={colors.green} />
            </View>
          </Pressable>

          <View style={s.homeQuick}>
            {(
              [
                ['camera', 'Khám lúa', '/diagnosis'],
                ['activity', 'Dự báo', null],
                ['bar-chart-2', 'Báo cáo', '/reports'],
                ['check-square', 'Nhiệm vụ', '/followups'],
              ] as const
            ).map(([icon, label, path]) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={() => (path ? router.push(path) : openForecast())}
                style={({ pressed }) => [s.homeQuickItem, pressed && s.homePressed]}
              >
                <View style={s.homeQuickIcon}>
                  <Icon name={icon} size={20} color={colors.green} />
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  maxFontSizeMultiplier={1.2}
                  style={s.homeQuickText}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>

          {!!(workspace.error || resource.error) && (
            <View style={s.homeLoadError} accessibilityRole="alert">
              <Icon name="wifi-off" color={colors.muted} size={18} />
              <Text style={s.homeLoadErrorText}>Chưa tải được thông tin ruộng.</Text>
              <Pressable accessibilityRole="button" onPress={refresh} style={s.homeRetry}>
                <Text style={s.homeLinkText}>Thử lại</Text>
              </Pressable>
            </View>
          )}

          {!!highRisk && (
            <Pressable
              testID="home-sensor-alert"
              accessibilityRole="button"
              accessibilityLabel={`${alertHeadline}. Xem số đo môi trường cần chú ý`}
              onPress={() => setSheet('sensors')}
              style={({ pressed }) => [s.homeAlert, pressed && s.homePressed]}
            >
              <Text numberOfLines={2} style={s.homeAlertTitle}>
                {alertHeadline}
              </Text>
              <Text style={s.homeAlertAction}>Kiểm tra →</Text>
            </Pressable>
          )}

          <View style={s.homeSectionHeader}>
            <Text accessibilityRole="header" style={s.homeSectionTitle}>
              Nhịp sống của ruộng
            </Text>
            <View style={[s.homeConnection, !online && s.homeConnectionIdle]}>
              <View style={[s.homeConnectionDot, !online && s.homeConnectionDotIdle]} />
              <Text style={[s.homeConnectionText, !online && s.homeConnectionTextIdle]}>
                {connection}
              </Text>
            </View>
          </View>
          <View style={s.homeMetrics}>
            <HomeMetric
              label="Nhiệt độ"
              value={readings.temperature}
              unit="°C"
              icon="thermometer"
              single={single}
              accent={theme.warning}
              min={15}
              max={40}
            />
            <HomeMetric
              label="Độ ẩm"
              value={readings.humidity}
              unit="%"
              icon="droplet"
              single={single}
              accent={theme.info}
              min={0}
              max={100}
            />
            <HomeMetric
              label="pH đất"
              value={simulated?.soilPh ?? null}
              unit="pH"
              icon="activity"
              single={single}
              accent={theme.info}
              min={4}
              max={9}
              simulated
            />
            <HomeMetric
              label="Lượng mưa"
              value={simulated?.rainfall ?? null}
              unit="mm"
              icon="cloud-rain"
              single={single}
              accent={theme.info}
              min={0}
              max={50}
              simulated
            />
          </View>

          <Pressable
            testID="home-open-forecast"
            accessibilityRole="button"
            onPress={openForecast}
            style={({ pressed }) => [s.homeForecastLink, pressed && s.homePressed]}
          >
            <Text style={s.homeForecastTitle}>Dự báo nguy cơ 72 giờ tới</Text>
            <Icon name="arrow-right" color={theme.textOnPrimary} size={18} />
          </Pressable>
          {ready && !session && (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/login')}
              style={s.homeSignIn}
            >
              <Text style={s.homeLinkText}>Đăng nhập để theo dõi mùa vụ của bạn</Text>
              <Icon name="arrow-right" color={colors.green} size={16} />
            </Pressable>
          )}
        </View>
      </ScrollView>
      <BottomNavigation />

      {sheet === 'plots' && (
        <HomeSheet title="Chọn ruộng theo dõi" onClose={() => setSheet(undefined)}>
          <HomePlotPicker
            farmId={farmId}
            plotId={plot?.id}
            onClose={() => setSheet(undefined)}
            onSelect={item => {
              selectFarm(item.farm_id);
              setSelectedPlot(item);
              if (userId) {
                const choice = { farmId: item.farm_id, plotId: item.id };
                saveHomePlot(userId, choice);
                setSaved(choice);
              }
              setSheet(undefined);
            }}
          />
        </HomeSheet>
      )}
      {sheet === 'sensors' && (
        <HomeSheet title="Trạng thái cảm biến" onClose={() => setSheet(undefined)}>
          <View style={s.homeSensorNotice}>
            <Icon name="info" size={20} color={colors.green} />
            <Text style={s.homeSensorNoticeText}>
              Các số đo được ghi nhận riêng cho ruộng đang chọn. Mở dự báo để xem đánh giá điều kiện
              môi trường và việc nên làm.
            </Text>
          </View>
          {!!highRisk && <Text style={s.homeSensorAdvice}>{highRisk.message}</Text>}
          <Text style={s.homePlotChoiceTitle}>{plot?.name ?? 'Ruộng đang xem'}</Text>
          {!!liveIot && <Text style={s.homeUpdated}>Thiết bị ESP32 · {liveIot.deviceUid}</Text>}
          {sensorLabels.map((label, index) => {
            const value = [readings.temperature, readings.humidity, simulated?.soilPh ?? null, simulated?.rainfall ?? null][index];
            const unit = ['°C', '%', ' pH', ' mm'][index];
            return (
              <View key={label} style={s.homeSensorRow}>
                <Text style={s.homeSensorName}>{label}</Text>
                <Text style={s.homeSensorStatus}>
                  {value !== null ? `${forecastNumber(value)}${unit}` : '—'}
                </Text>
              </View>
            );
          })}
          <Text style={s.homeUpdated}>Cập nhật {stamp}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setSheet(undefined);
              openForecast();
            }}
            style={s.homeSheetAction}
          >
            <Text style={s.homeLinkText}>Xem dự báo của ruộng</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSheet(undefined)}
            style={s.homeSheetAction}
          >
            <Text style={s.homeLinkText}>Đã hiểu</Text>
          </Pressable>
        </HomeSheet>
      )}
    </SafeAreaView>
  );
}

export function DashboardScreen() {
  const { session } = useAuth();
  return <DashboardHome key={session?.user.id ?? 'home-demo'} />;
}
