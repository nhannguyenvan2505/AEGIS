import { useCallback, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Icon } from '../../components/Design';
import { s } from '../../styles/generated/styles';
import { farmClient, isOpenSeason, searchText, type FarmSeason } from './client';
import { useAuth } from '../../state/AuthContext';
import { displayDay, localToday, seasonProgress } from './seasonProgress';
import { useFarmWorkspace } from './FarmWorkspace';
import { useFarmData, useFarmIds } from './useFarmData';
import { FarmFloatingAction } from './components/FarmFloatingAction';
import {
  CardAction,
  EditButton,
  SeasonConfirmDialog,
  FarmEmpty,
  FarmError,
  FarmIcon,
  FarmLoading,
  FarmPage,
  farmColors,
  hectares,
} from './components/FarmUI';

export function FarmListScreen() {
  const workspace = useFarmWorkspace();
  const [query, setQuery] = useState('');
  const key = searchText(query);
  const farms = workspace.farms.filter(farm =>
    searchText(farm.name + ' ' + farm.address).includes(key),
  );
  return (
    <FarmPage
      title="Nông trại của tôi"
      root
      refreshing={workspace.loading}
      onRefresh={() => void workspace.load()}
      floatingAction={
        workspace.loaded && workspace.farms.length > 0 ? (
          <FarmFloatingAction
            label="Thêm nông trại"
            onPress={() => router.push('/farms/new')}
            testID="farm-add-fab"
          />
        ) : undefined
      }
    >
      <View style={s.farmSearch}>
        <Icon name="search" size={21} color={farmColors.muted} />
        <TextInput
          accessibilityLabel="Tìm kiếm nông trại"
          placeholder="Tìm kiếm"
          placeholderTextColor={farmColors.muted}
          selectionColor={farmColors.teal}
          value={query}
          onChangeText={setQuery}
          style={s.farmSearchInput}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          textAlignVertical="center"
          numberOfLines={1}
        />
        {!!query && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Xóa tìm kiếm"
            style={s.farmSearchClear}
            onPress={() => setQuery('')}
          >
            <Icon name="x" size={18} color={farmColors.muted} />
          </Pressable>
        )}
      </View>
      <FarmError message={workspace.error} retry={() => void workspace.load()} />
      {!workspace.loaded && !workspace.error && <FarmLoading />}
      {workspace.loaded && !workspace.farms.length && (
        <FarmEmpty
          title="Chưa có nông trại"
          description="Thêm nông trại đầu tiên để bắt đầu."
          action="Thêm nông trại"
          onPress={() => router.push('/farms/new')}
        />
      )}
      {workspace.loaded && workspace.farms.length > 0 && (
        <>
          {!farms.length && (
            <FarmEmpty
              icon="search"
              title="Không tìm thấy nông trại"
              description="Thử từ khóa khác."
            />
          )}
          {farms.map(farm => {
            const selected = workspace.selectedFarmId === farm.id;
            return (
              <View
                key={farm.id}
                testID={`farm-card-${farm.id}`}
                style={[
                  s.farmCard,
                  s.farmListCard,
                  s.farmEntityCard,
                  selected && s.farmSelectedCard,
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={farm.name + ', ' + farm.plot_count + ' ruộng'}
                  accessibilityHint="Xem thông tin và danh sách ruộng"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    workspace.selectFarm(farm.id);
                    router.push(`/farms/${farm.id}`);
                  }}
                  style={({ pressed }) => [s.farmCardMain, pressed && s.farmPressed]}
                >
                  <View style={s.farmCardHeading}>
                    <FarmIcon />
                    <View style={s.farmGrow}>
                      <Text style={s.farmCardTitle}>{farm.name}</Text>
                      <Text style={s.farmCardAddress}>
                        {farm.address || 'Chưa cập nhật địa chỉ'}
                      </Text>
                    </View>
                  </View>
                  <View style={s.farmCardStats}>
                    <Text style={s.farmStatsText}>
                      {farm.plot_count} ruộng ·{' '}
                      {farm.plots_without_area ? 'Chưa đủ diện tích' : hectares(farm.area_ha)}
                    </Text>
                    <Text style={s.farmSelectionText}>{selected ? 'Đang chọn' : ''}</Text>
                  </View>
                </Pressable>
                <EditButton
                  label={'Sửa nông trại ' + farm.name}
                  onPress={() => router.push(`/farms/${farm.id}/edit`)}
                />
              </View>
            );
          })}
        </>
      )}
      {workspace.demo && (
        <Text style={s.farmDemoNote}>Đang trải nghiệm · thay đổi được lưu trong phiên demo.</Text>
      )}
    </FarmPage>
  );
}

export function FarmDetailScreen() {
  const { farmId } = useFarmIds();
  const workspace = useFarmWorkspace();
  const farm = workspace.farms.find(item => item.id === farmId);
  const { loadPlots } = workspace;
  const loader = useCallback(() => loadPlots(farmId), [loadPlots, farmId]);
  const plots = useFarmData(loader);
  return (
    <FarmPage
      title="Chi tiết nông trại"
      backTo="/farms"
      floatingAction={
        farm && plots.data && plots.data.length > 0 ? (
          <FarmFloatingAction
            label="Thêm ruộng"
            onPress={() => router.push(`/farms/${farmId}/plots/new`)}
            testID="plot-add-fab"
          />
        ) : undefined
      }
    >
      {!farm ? (
        <>
          {workspace.loading && <FarmLoading />}
          <FarmError
            message={workspace.error || (workspace.loaded ? 'Không tìm thấy nông trại.' : '')}
            retry={() => void workspace.load()}
          />
        </>
      ) : (
        <>
          <View style={[s.farmCard, s.farmEntityCard]}>
            <View style={s.farmCardHeading}>
              <FarmIcon />
              <View style={s.farmGrow}>
                <Text style={s.farmDetailName}>{farm.name}</Text>
                <Text style={s.farmSelectionText}>
                  {farm.plot_count ? 'Thông tin nông trại' : 'Nông trại mới'}
                </Text>
              </View>
            </View>
            <View style={s.farmInfoRow}>
              <Icon name="map-pin" size={18} color={farmColors.muted} />
              <Text style={[s.farmMuted, s.farmGrow]}>
                {farm.address || 'Chưa cập nhật địa chỉ'}
              </Text>
            </View>
            <View style={s.farmSummaryBar}>
              <Text style={s.farmStatsText}>{farm.plot_count} ruộng</Text>
              <Text style={s.farmStatsText}>
                {farm.plots_without_area ? 'Chưa đủ diện tích' : hectares(farm.area_ha)}
              </Text>
            </View>
            {!!farm.manager && (
              <View style={s.farmInfoRow}>
                <Icon name="user" size={17} color={farmColors.muted} />
                <Text style={[s.farmMuted, s.farmGrow]}>{farm.manager}</Text>
              </View>
            )}
          </View>
          <Text accessibilityRole="header" style={s.farmSectionTitle}>
            Ruộng trong nông trại
          </Text>
          <FarmError message={plots.error} retry={plots.reload} />
          {plots.loading && <FarmLoading />}
          {!plots.loading && !plots.error && plots.data?.length === 0 && (
            <FarmEmpty
              icon="layers"
              title="Chưa có ruộng"
              description="Thêm ruộng để bắt đầu theo dõi."
              action="Thêm ruộng"
              onPress={() => router.push(`/farms/${farmId}/plots/new`)}
            />
          )}
          {plots.data?.map(plot => (
            <View key={plot.id} style={[s.farmCard, s.farmPlotCard, s.farmEntityCard]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'Mở ruộng ' + plot.name}
                onPress={() => router.push(`/farms/${farmId}/plots/${plot.id}`)}
                style={({ pressed }) => [s.farmCardMain, pressed && s.farmPressed]}
              >
                <View style={s.farmCardHeading}>
                  <FarmIcon icon="layers" />
                  <View style={s.farmGrow}>
                    <Text style={s.farmCardTitle}>{plot.name}</Text>
                    <Text style={s.farmCardAddress}>
                      {plot.area_ha === null ? 'Chưa nhập diện tích' : hectares(plot.area_ha)}
                      {plot.status === 'inactive' ? ' · Ngừng sử dụng' : ''}
                    </Text>
                  </View>
                  <Icon name="chevron-right" color={farmColors.teal} size={21} />
                </View>
              </Pressable>
              <EditButton
                label={'Sửa ruộng ' + plot.name}
                onPress={() => router.push(`/farms/${farmId}/plots/${plot.id}/edit`)}
              />
            </View>
          ))}
        </>
      )}
    </FarmPage>
  );
}

// "ST25" and "Lúa ST25" both read as "Lúa ST25".
const cropTag = (variety?: string | null) =>
  !variety ? 'Lúa' : /^lúa/i.test(variety) ? variety : `Lúa ${variety}`;

function SeasonCard({
  season,
  onEdit,
  onEnd,
  onDelete,
}: {
  season: FarmSeason;
  onEdit: () => void;
  onEnd: () => void;
  onDelete: () => void;
}) {
  const progress = seasonProgress(season, localToday());
  const percent = progress.ratio === null ? null : Math.round(progress.ratio * 100);
  return (
    <View style={s.farmSeasonCard} testID={`season-card-${season.id}`}>
      <View style={s.farmSeasonHeading}>
        <Text style={s.farmSeasonName}>{season.name}</Text>
        <View style={s.farmCropTag}>
          <Text numberOfLines={1} style={s.farmCropTagText}>
            {cropTag(season.rice_variety)}
          </Text>
        </View>
      </View>
      <View style={s.farmSeasonStatus}>
        <Text
          style={[s.farmSeasonStatusText, progress.state !== 'active' && s.farmSeasonStatusIdle]}
        >
          {progress.label}
        </Text>
        {percent !== null && <Text style={s.farmSeasonPercent}>{percent}%</Text>}
      </View>
      {percent !== null && (
        <View
          style={s.farmSeasonBar}
          accessible
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: percent }}
        >
          <View
            style={[
              s.farmSeasonBarFill,
              progress.state === 'ended' && s.farmSeasonBarEnded,
              { width: `${percent}%` },
            ]}
          />
        </View>
      )}
      <Text style={s.farmSeasonDates}>
        {season.start_date ? displayDay(season.start_date) : 'Chưa có ngày bắt đầu'} →{' '}
        {season.end_date ? displayDay(season.end_date) : 'Chưa đặt ngày kết thúc'}
        {season.actual_end_date ? ` · Kết thúc ${displayDay(season.actual_end_date)}` : ''}
      </Text>
      <View style={s.farmSeasonActions}>
        {isOpenSeason(season) ? (
          <>
            <CardAction
              label="Sửa"
              icon="edit-2"
              onPress={onEdit}
              testID={`season-edit-${season.id}`}
            />
            <CardAction
              label="Kết thúc"
              icon="check-circle"
              danger
              onPress={onEnd}
              testID={`season-end-${season.id}`}
            />
          </>
        ) : (
          <CardAction
            label="Xóa"
            icon="trash-2"
            danger
            onPress={onDelete}
            testID={`season-delete-${season.id}`}
          />
        )}
      </View>
    </View>
  );
}

export function PlotDetailScreen() {
  const { farmId, plotId } = useFarmIds();
  const { farms, loadPlots, loadSeasons, endSeason, deleteSeason, busy } = useFarmWorkspace();
  // Open seasons are ended, ended seasons are deleted; one dialog confirms either.
  const [target, setTarget] = useState<FarmSeason>();
  const [actionError, setActionError] = useState('');
  const farm = farms.find(item => item.id === farmId);
  const { session } = useAuth();
  const token = session?.access_token;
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
  const deleting = !!target && !isOpenSeason(target);
  function ask(season: FarmSeason) {
    setActionError('');
    setTarget(season);
  }
  async function confirmAction() {
    if (!target || busy) return;
    setActionError('');
    try {
      await (deleting ? deleteSeason(target) : endSeason(target));
      setTarget(undefined);
      resource.reload();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Chưa thực hiện được.');
    }
  }
  return (
    <FarmPage
      title="Chi tiết ruộng"
      backTo={`/farms/${farmId}`}
      floatingAction={
        data && data.plot.status !== 'inactive' && data.seasons.length > 0 ? (
          <FarmFloatingAction
            label="Thêm mùa vụ"
            onPress={() => router.push(`/farms/${farmId}/plots/${plotId}/seasons/new`)}
            testID="season-add-fab"
          />
        ) : undefined
      }
    >
      <FarmError message={resource.error} retry={resource.reload} />
      {resource.loading && <FarmLoading />}
      {data && (
        <>
          <View style={[s.farmCard, s.farmEntityCard]}>
            <View style={s.farmCardHeading}>
              <FarmIcon icon="layers" />
              <View style={s.farmGrow}>
                <Text style={s.farmDetailName}>{data.plot.name}</Text>
                <Text style={s.farmCardAddress}>{farm?.name}</Text>
              </View>
            </View>
            <View style={s.farmSummaryBar}>
              <Text style={s.farmStatsText}>{data.seasons.length} mùa vụ</Text>
              <Text style={s.farmStatsText}>
                {data.plot.area_ha === null ? 'Chưa nhập diện tích' : hectares(data.plot.area_ha)}
              </Text>
            </View>
          </View>
          <Text accessibilityRole="header" style={s.farmSectionTitle}>
            Mùa vụ của ruộng
          </Text>
          {data.plot.status === 'inactive' && (
            <Text style={s.farmFootnote}>
              Ruộng đã ngừng sử dụng. Lịch sử mùa vụ vẫn được giữ; dùng lại ruộng ở màn Sửa ruộng.
            </Text>
          )}
          {!data.seasons.length && data.plot.status !== 'inactive' && (
            <FarmEmpty
              icon="calendar"
              title="Chưa có mùa vụ"
              description="Tạo mùa vụ đầu tiên cho ruộng."
              action="Thêm mùa vụ"
              onPress={() => router.push(`/farms/${farmId}/plots/${plotId}/seasons/new`)}
            />
          )}
          {data.seasons.some(isOpenSeason) && (
            <Text style={s.farmFootnote}>
              Muốn thêm mùa vụ mới, hãy kết thúc mùa vụ đang canh tác trước.
            </Text>
          )}
          {data.seasons.map(season => (
            <SeasonCard
              key={season.id}
              season={season}
              onEdit={() =>
                router.push(`/farms/${farmId}/plots/${plotId}/seasons/${season.id}/edit`)
              }
              onEnd={() => ask(season)}
              onDelete={() => ask(season)}
            />
          ))}
        </>
      )}
      <SeasonConfirmDialog
        visible={!!target}
        title={`${deleting ? 'Xóa' : 'Kết thúc'} ${target?.name}?`}
        description={
          deleting
            ? 'Mùa vụ sẽ không còn hiển thị và không khôi phục được trên app.'
            : target && target.start_date > localToday()
              ? 'Mùa vụ chưa bắt đầu nên sẽ được ghi là đã hủy. Sau đó không sửa được.'
              : 'Ngày kết thúc thực tế được ghi là hôm nay. Sau đó không sửa được.'
        }
        confirmLabel={deleting ? 'Xóa' : 'Kết thúc'}
        busy={busy}
        error={actionError}
        onCancel={() => setTarget(undefined)}
        onConfirm={() => void confirmAction()}
      />
    </FarmPage>
  );
}
