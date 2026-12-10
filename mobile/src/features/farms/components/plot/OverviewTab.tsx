import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../../../components/Design';
import { s } from '../../../../styles/generated/styles';
import { HomeRisk } from '../../../dashboard/components/HomeRisk';
import { HomeSensors } from '../../../dashboard/components/HomeSensors';
import { HomeStatusHero } from '../../../dashboard/components/HomeStatusHero';
import { isOpenSeason, type FarmSeason } from '../../client';
import { displayDay, localToday, seasonProgress } from '../../seasonProgress';
import type { PlotLive } from '../../usePlotLive';

/** State of the field at a glance: warning card, sensors, 72 h risk and the current season. */
export function OverviewTab({
  token,
  plotId,
  plotName,
  seasons,
  live,
  onOpenTab,
}: {
  token?: string;
  plotId: string;
  plotName: string;
  seasons: FarmSeason[];
  live: PlotLive;
  onOpenTab: (tab: 'forecast' | 'season' | 'device') => void;
}) {
  const { reading, status, online, measuredAt } = live;
  const level = status.level === 'none' ? 'unknown' : status.level;
  // An old reading must not read as the current state of the field.
  const text = !reading
    ? 'Kết nối thiết bị tại ruộng để theo dõi tình trạng.'
    : !online
      ? `Theo số đo cuối lúc ${measuredAt}, thiết bị đang ngoại tuyến.`
      : level === 'safe'
        ? 'Tiếp tục theo dõi số đo tại ruộng.'
        : 'Kiểm tra lá trong 24 giờ tới.';
  const season = seasons.find(isOpenSeason);
  const progress = season && seasonProgress(season, localToday());
  return (
    <>
      <HomeStatusHero
        status={level}
        disease={reading?.alert.disease}
        title={status.label}
        text={text}
        plotName={plotName}
        plotMeta=""
        hasPlot
        sample={!token}
        onOpenForecast={() => onOpenTab('forecast')}
      />
      <HomeSensors
        temperature={reading?.temperature ?? null}
        humidity={reading?.humidity ?? null}
        history={live.live?.history ?? []}
        online={online}
        connection={live.connection}
        simulated={live.simulated}
        onPress={() => onOpenTab('device')}
      />
      <HomeRisk token={token} plotId={plotId} />
      <Text accessibilityRole="header" style={s.pdTitle}>
        Mùa vụ hiện tại
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityHint="Mở mục Mùa vụ"
        onPress={() => onOpenTab('season')}
        style={({ pressed }) => [s.flRow, pressed && s.farmPressed]}
      >
        <View style={s.flTile}>
          <Icon name="calendar" size={22} color="#0a7544" />
        </View>
        <View style={s.farmGrow}>
          <Text style={s.flRowTitle}>{season ? season.name : 'Chưa có mùa vụ'}</Text>
          <Text style={s.flRowText}>
            {season
              ? `${displayDay(season.start_date)} · ${progress!.label}`
              : 'Chạm để thêm mùa vụ cho ruộng'}
          </Text>
        </View>
        <Icon name="chevron-right" size={20} color="#52645a" />
      </Pressable>
    </>
  );
}
