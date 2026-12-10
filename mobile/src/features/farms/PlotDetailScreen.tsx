import { useCallback, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../components/Design';
import { useAuth } from '../../state/AuthContext';
import { s } from '../../styles/generated/styles';
import { keepSize } from '../../styles/scale';
import { farmClient } from './client';
import { useFarmWorkspace } from './FarmWorkspace';
import { useFarmData, useFarmIds } from './useFarmData';
import { usePlotLive } from './usePlotLive';
import { FarmError, FarmLoading, FarmPage, hectares } from './components/FarmUI';
import { DeviceTab } from './components/plot/DeviceTab';
import { ForecastTab } from './components/plot/ForecastTab';
import { OverviewTab } from './components/plot/OverviewTab';
import { ReportTab } from './components/plot/ReportTab';
import { SeasonTab } from './components/plot/SeasonTab';

type Tab = 'overview' | 'forecast' | 'season' | 'report' | 'device';
const tabs: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'overview', label: 'Tổng quan', icon: 'grid' },
  { id: 'forecast', label: 'Dự báo', icon: 'cloud-rain' },
  { id: 'season', label: 'Mùa vụ', icon: 'calendar' },
  { id: 'report', label: 'Báo cáo', icon: 'bar-chart-2' },
  { id: 'device', label: 'Thiết bị', icon: 'cpu' },
];

export function PlotDetailScreen() {
  const { farmId, plotId } = useFarmIds();
  const { farms, loadPlots, loadSeasons } = useFarmWorkspace();
  const { session } = useAuth();
  const token = session?.access_token;
  const [tab, setTab] = useState<Tab>('overview');
  const live = usePlotLive(plotId);
  const farm = farms.find(item => item.id === farmId);
  const loader = useCallback(async () => {
    const plot = (await loadPlots(farmId)).find(item => item.id === plotId);
    if (!plot) throw new Error('Ruộng không thuộc nông trại này hoặc không còn tồn tại.');
    const seasons = await loadSeasons(plotId);
    if (!token) return { plot, seasons };
    // The variety is only a label, so a failed profile read never hides the season.
    const varieties = await Promise.allSettled(
      seasons.map(season => farmClient.riceVariety(token, season.id)),
    );
    return {
      plot,
      seasons: seasons.map((season, index) => {
        const read = varieties[index];
        return {
          ...season,
          rice_variety: read.status === 'fulfilled' ? (read.value ?? undefined) : undefined,
        };
      }),
    };
  }, [loadPlots, loadSeasons, farmId, plotId, token]);
  const resource = useFarmData(loader);
  const data = resource.data;
  const eyebrow = [
    farm?.name,
    data && data.plot.area_ha !== null ? hectares(data.plot.area_ha) : '',
  ]
    .filter(Boolean)
    .join(' · ')
    .toLocaleUpperCase('vi-VN');
  return (
    <FarmPage
      title={data?.plot.name ?? 'Chi tiết ruộng'}
      eyebrow={eyebrow || undefined}
      backTo={`/farms/${farmId}`}
      headerRight={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sửa ruộng"
          onPress={() => router.push(`/farms/${farmId}/plots/${plotId}/edit`)}
          style={({ pressed }) => [s.flEdit, pressed && s.farmPressed]}
        >
          <Icon name="edit-2" size={18} color="#0a7544" />
        </Pressable>
      }
    >
      <View style={s.pdTabs} accessibilityRole="tablist">
        {tabs.map(item => {
          const selected = tab === item.id;
          return (
            <Pressable
              key={item.id}
              testID={`plot-tab-${item.id}`}
              accessibilityRole="tab"
              accessibilityLabel={item.label}
              accessibilityState={{ selected }}
              onPress={() => setTab(item.id)}
              style={[s.pdTab, selected && s.pdTabSelected]}
            >
              <Icon name={item.icon} size={20} color={selected ? '#ffffff' : '#52645a'} />
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={keepSize(1.1)}
                style={[s.pdTabText, selected && s.pdTabTextSelected]}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <FarmError message={resource.error} retry={resource.reload} />
      {resource.loading && <FarmLoading />}
      {data && tab === 'overview' && (
        <OverviewTab
          token={token}
          plotId={plotId}
          plotName={data.plot.name}
          seasons={data.seasons}
          live={live}
          onOpenTab={setTab}
        />
      )}
      {data && tab === 'forecast' && (
        <ForecastTab token={token} farmId={farmId} plotId={plotId} />
      )}
      {data && tab === 'season' && (
        <SeasonTab
          farmId={farmId}
          plotId={plotId}
          inactive={data.plot.status === 'inactive'}
          seasons={data.seasons}
          onChanged={resource.reload}
        />
      )}
      {data && tab === 'report' && <ReportTab live={live} />}
      {data && tab === 'device' && <DeviceTab live={live} />}
    </FarmPage>
  );
}
