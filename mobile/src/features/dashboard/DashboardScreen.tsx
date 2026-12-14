import { useCallback, useEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNavigation } from '../../components/BottomNavigation';
import { Icon } from '../../components/Design';
import { useAuth } from '../../state/AuthContext';
import { s } from '../../styles/generated/styles';
import { keepSize } from '../../styles/scale';
import { diseaseName } from '../diagnosis/scanHelpers';
import { useFarmWorkspace } from '../farms/FarmWorkspace';
import { useFarmData } from '../farms/useFarmData';
import { useUnreadAlerts } from '../forecast-notifications/useUnreadAlerts';
import type { FarmPlot } from '../farms/client';
import { forecastNumber } from '../prediction/forecastFields';
import { usePlotIot } from '../prediction/IotPreviewContext';
import { useProfile } from '../profile/ProfileContext';
import { HomeShortcuts, HomeToday } from './components/HomeActions';
import { HomePlotPicker } from './components/HomePlotPicker';
import { HomeRisk } from './components/HomeRisk';
import { HomeSensors } from './components/HomeSensors';
import { HomeStatusHero, type HomeStatus } from './components/HomeStatusHero';
import { HomeSheet, homeColors as colors } from './components/HomeUI';
import { simulatedSensors } from './simulatedSensors';
import { cachedHomePlot, claimFarmRestore, readHomePlot, saveHomePlot } from './homePlotStorage';

const sensorLabels = ['Nhiệt độ', 'Độ ẩm không khí', 'pH đất', 'Lượng mưa'];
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
  const { profile } = useProfile();
  const {
    readings,
    forecast: outlook,
    refresh: refreshIot,
    liveIot,
    sensorDevices,
  } = usePlotIot(plot?.id);
  // Đồng hồ tự chạy: trạng thái Trực tuyến/Ngoại tuyến phải tự chuyển khi quá ngưỡng, kể cả khi ruộng không còn nhận số đo mới
  // (nếu chỉ tính khi vẽ lại màn hình thì nhãn sẽ đứng yên ở "Trực tuyến").
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  const date = new Date(nowMs);
  const day = date.toLocaleDateString('vi-VN', { weekday: 'long' });
  const hour = date.getHours();
  const greeting =
    hour < 11
      ? 'Chào buổi sáng'
      : hour < 14
        ? 'Chào buổi trưa'
        : hour < 18
          ? 'Chào buổi chiều'
          : 'Chào buổi tối';
  const firstName = (session && profile.fullName.split(' ').filter(Boolean).at(-1)) || 'bạn';
  const shortDate = date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
  // pH đất và lượng mưa: số mô phỏng (ESP32 không đo hai đại lượng này). Giao diện không gắn nhãn theo yêu cầu của
  // nhóm; người thuyết trình tự báo cáo với hội đồng.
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
  const sensorAlert = liveIot?.alert;
  const status: HomeStatus = !sensorAlert
    ? 'unknown'
    : sensorAlert.level === 'safe'
      ? 'safe'
      : sensorAlert.level === 'high'
        ? 'danger'
        : 'warning';
  const disease = sensorAlert?.disease ? ` · ${diseaseName(sensorAlert.disease)}` : '';
  const statusTitle = {
    safe: 'Ruộng ổn định',
    warning: `Cần chú ý${disease}`,
    danger: `Nguy cơ cao${disease}`,
    unknown: 'Chưa có số đo',
  }[status];
  const measuredDay = measured?.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
  // An old reading must not read as the current state of the field.
  const statusText = !sensorAlert
    ? 'Kết nối thiết bị tại ruộng để theo dõi tình trạng.'
    : !online
      ? `Theo số đo cuối lúc ${measuredTime}${measuredToday ? '' : ` ngày ${measuredDay}`}, thiết bị đang ngoại tuyến.`
      : status === 'safe'
        ? 'Tiếp tục theo dõi số đo tại ruộng.'
        : 'Kiểm tra lá trong 24 giờ tới.';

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
    <SafeAreaView style={s.dashPage}>
      <ScrollView
        contentContainerStyle={s.dashScroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.green} />
        }
      >
        <View style={s.dashColumn}>
          <View style={s.dashHeader}>
            <View style={s.homeGrow}>
              <Text maxFontSizeMultiplier={keepSize(1.2)} style={s.dashDate}>
                AEGIS · {day}, {shortDate}
              </Text>
              <Text
                accessibilityRole="header"
                numberOfLines={1}
                maxFontSizeMultiplier={keepSize(1.2)}
                style={s.dashGreeting}
              >
                {greeting}, {firstName}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                hasUnread ? 'Mở thông báo, có thông báo chưa đọc' : 'Mở thông báo'
              }
              onPress={() => router.push('/notifications')}
              hitSlop={6}
              style={({ pressed }) => [s.dashBell, pressed && s.homePressed]}
            >
              <Icon name="bell" color={colors.ink} size={17} />
              {hasUnread && <View style={s.dashBellDot} />}
            </Pressable>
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

          <HomeStatusHero
            status={status}
            disease={sensorAlert?.disease}
            title={statusTitle}
            text={statusText}
            plotName={plotTitle}
            plotMeta={plotSummary}
            hasPlot={!!plot}
            sample={ready && !session && !!plot}
            onSelectPlot={() => setSheet('plots')}
            onOpenForecast={openForecast}
          />
          <HomeSensors
            temperature={readings.temperature}
            humidity={readings.humidity}
            history={liveIot?.history ?? []}
            online={online}
            connection={connection}
            simulated={simulated}
            sensorDevices={sensorDevices}
            onPress={() => setSheet('sensors')}
          />
          <HomeRisk token={session?.access_token} plotId={plot?.id} />
          <HomeToday alert={sensorAlert} onOpenForecast={openForecast} />
          <HomeShortcuts />
          {ready && !session && (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/login')}
              style={s.dashSignIn}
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
          {sensorDevices.length > 0
            ? [...sensorDevices].reverse().map(d => (
                <Text key={d.id} style={s.homeUpdated}>
                  {d.device_name || d.device_code} ({d.device_code}) ·{' '}
                  {d.status === 'maintenance'
                    ? 'Bảo trì'
                    : d.online || (!!liveIot && d.device_uid.toUpperCase() === liveIot.deviceUid.toUpperCase() && online)
                      ? 'Trực tuyến'
                      : 'Ngoại tuyến'}
                </Text>
              ))
            : !!liveIot && <Text style={s.homeUpdated}>Thiết bị ESP32 · {liveIot.deviceUid}</Text>}
          {sensorLabels.map((label, index) => {
            const value = [
              readings.temperature,
              readings.humidity,
              readings.soilPh ?? simulated?.soilPh ?? null,
              readings.rainfall ?? simulated?.rainfall ?? null,
            ][index];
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
