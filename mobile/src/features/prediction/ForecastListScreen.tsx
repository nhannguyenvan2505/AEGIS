import { useCallback, type ReactNode } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNavigation } from '../../components/BottomNavigation';
import { colors as theme } from '../../constants/theme';
import { AppHeader, HeaderIconButton } from '../../components/AppHeader';
import { PageBackdrop } from '../../components/PageBackdrop';
import { useCompactLayout } from '../../components/useCompactLayout';
import { Icon, type IconName } from '../../components/Design';
import { useAuth } from '../../state/AuthContext';
import { ApiError } from '../../services/api';
import { fieldStatus, type FieldLevel } from '../farms/fieldStatus';
import { useFarmData } from '../farms/useFarmData';
import { s } from '../../styles/generated/styles';
import { keepSize } from '../../styles/scale';
import { loadForecastFarms } from './forecastFields';
import {
  summarizeField72hStatus,
  useFieldReadings,
  type FieldReading,
} from './useFieldReadings';
import { ForecastFieldCard } from './components/ForecastFieldCard';

// Plots that need attention come first.
const rank: Record<FieldLevel, number> = { danger: 0, warning: 1, safe: 2, none: 3 };

export function ForecastPage({
  children,
  refreshing = false,
  onRefresh,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  return (
    <SafeAreaView style={s.forecastPage}>
      <PageBackdrop />
      <AppHeader
        title="Dự báo mùa vụ"
        eyebrow="THEO DÕI NGUY CƠ BỆNH"
        strongEyebrow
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

/** How many plots need attention, are stable, or have no reading yet. */
function Overview({ levels }: { levels: FieldLevel[] }) {
  const alerting = levels.filter(level => level === 'warning' || level === 'danger').length;
  const safe = levels.filter(level => level === 'safe').length;
  const none = levels.length - alerting - safe;
  const tiles = [
    {
      label: 'Cần chú ý',
      count: alerting,
      icon: 'alert-triangle' as const,
      style: s.fcTileAlert,
      color: '#7d5c14',
    },
    {
      label: 'Ổn định',
      count: safe,
      icon: 'check-circle' as const,
      style: s.fcTileSafe,
      color: '#05532f',
    },
    {
      label: 'Chưa có số đo',
      count: none,
      icon: 'wifi-off' as const,
      style: s.fcTileNone,
      color: '#3d4a44',
    },
  ];
  return (
    <View style={s.fcTiles}>
      {tiles.map(tile => (
        <View
          key={tile.label}
          style={[s.fcTile, tile.style]}
          accessible
          accessibilityLabel={`${tile.label}: ${tile.count} ruộng`}
        >
          <View style={s.fcTileTop}>
            <Icon name={tile.icon} size={16} color={tile.color} />
            <Text
              maxFontSizeMultiplier={keepSize(1.1)}
              style={[s.fcTileCount, { color: tile.color }]}
            >
              {tile.count}
            </Text>
          </View>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={keepSize(1.15)}
            style={[s.fcTileLabel, { color: tile.color }]}
          >
            {tile.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

function ConnectedForecastList({ token }: { token: string }) {
  const { expireSession } = useAuth();
  const compact = useCompactLayout();
  const loader = useCallback(async () => {
    try {
      // The list shows sensor state, so the model forecast is not read here.
      return await loadForecastFarms(token, { readForecast: false });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401)
        void expireSession(token).catch(() => {});
      throw error;
    }
  }, [token, expireSession]);
  const resource = useFarmData(loader);
  const groups = resource.data;
  const plotIds = groups?.flatMap(group => group.fields.map(field => field.plot.id)) ?? [];
  const readings = useFieldReadings(token, plotIds);
  const waitingInitialReadings = Boolean(groups && plotIds.length > 0 && !readings.fields);
  const initialLoading = (resource.loading && !groups && !resource.error) || waitingInitialReadings;
  const levelOf = (data?: FieldReading) =>
    summarizeField72hStatus(data, readings.loadedAt).level;
  return (
    <ForecastPage
      refreshing={resource.loading && !!groups && !waitingInitialReadings}
      onRefresh={() => {
        resource.reload();
        readings.reload();
      }}
    >
      {initialLoading && (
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
      {!initialLoading && groups?.length === 0 && (
        <ForecastMessage
          title="Chưa có ruộng để dự báo"
          description="Các ruộng trong nông trại của bạn sẽ xuất hiện tại đây khi có dữ liệu."
        />
      )}
      {!initialLoading && !!plotIds.length && readings.fields && (
        <Overview levels={plotIds.map(id => levelOf(readings.fields![id]))} />
      )}
      {!initialLoading &&
        groups?.map(group => (
        <View key={group.farm.id} testID={`forecast-farm-${group.farm.id}`}>
          <View style={[s.fcFarm, compact && s.fcFarmCompact]}>
            <Icon name="map-pin" size={compact ? 15 : 17} color="#0a7544" />
            <Text
              accessibilityRole="header"
              numberOfLines={2}
              style={[s.fcFarmName, compact && s.fcFarmNameCompact]}
            >
              {group.farm.name}
              {!!group.farm.address && (
                <Text style={[s.fcFarmAddress, compact && s.fcFarmAddressCompact]}>
                  {' '}
                  · {group.farm.address}
                </Text>
              )}
            </Text>
          </View>
          {group.error ? (
            <Text accessibilityRole="alert" style={s.forecastInlineError}>
              {group.error}
            </Text>
          ) : group.fields.length ? (
            [...group.fields]
              .sort(
                (a, b) =>
                  rank[levelOf(readings.fields?.[a.plot.id])] -
                  rank[levelOf(readings.fields?.[b.plot.id])],
              )
              .map(field => (
                <ForecastFieldCard
                  key={field.plot.id}
                  farmId={group.farm.id}
                  field={field}
                  data={readings.fields?.[field.plot.id]}
                  loadedAt={readings.loadedAt}
                />
              ))
          ) : (
            <Text style={s.forecastFarmEmpty}>Nông trại chưa có ruộng để dự báo.</Text>
          )}
        </View>
      ))}
      {!initialLoading && !!groups?.length && (
        <View style={s.pdNote}>
          <Icon name="shield" size={18} color="#0b6a99" />
          <Text style={s.pdNoteText}>
            Cảnh báo giúp bạn ưu tiên đi kiểm tra, không khẳng định ruộng đã nhiễm bệnh.
          </Text>
        </View>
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
