import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { VietnameseTextInput } from '../../components/VietnameseTextInput';
import { useAuth } from '../../state/AuthContext';
import { s } from '../../styles/generated/styles';
import { searchText } from './client';
import { useFarmWorkspace } from './FarmWorkspace';
import { useFarmIds } from './useFarmData';
import { prefetchFarmPlots, useFarmPlots } from './useFarmPlots';
import { AddSheet } from './components/AddSheet';
import { FarmExtras } from './components/FarmExtras';
import { FarmFloatingAction } from './components/FarmFloatingAction';
import { FarmBlock, FarmRow, PlotList } from './components/FieldCards';
import { FarmEmpty, FarmError, FarmLoading, FarmPage, farmColors } from './components/FarmUI';

export function FarmListScreen() {
  const workspace = useFarmWorkspace();
  const { session, expireSession } = useAuth();
  const token = session?.access_token;
  const [query, setQuery] = useState('');
  // undefined follows the selected farm; null means the user collapsed everything.
  const [openId, setOpenId] = useState<string | null>();
  const [adding, setAdding] = useState(false);
  const key = searchText(query);
  const farms = workspace.farms.filter(farm =>
    searchText(farm.name + ' ' + farm.address).includes(key),
  );
  const wantedId = openId === undefined ? workspace.selectedFarmId : openId;
  const openFarm = workspace.farms.find(farm => farm.id === wantedId);
  const plots = useFarmPlots(openFarm?.id);
  const waitingInitialPlots =
    openId === undefined && Boolean(openFarm) && plots.loading && !plots.error;
  const initialLoading = (!workspace.loaded && !workspace.error) || waitingInitialPlots;

  // Warm the first few collapsed farms in the background so expanding another farm is instant too.
  useEffect(() => {
    if (initialLoading || !workspace.loaded) return;
    for (const farm of workspace.farms.slice(0, 5)) {
      if (farm.id === openFarm?.id) continue;
      void prefetchFarmPlots({
        farmId: farm.id,
        token,
        loadPlots: workspace.loadPlots,
        loadSeasons: workspace.loadSeasons,
        expireSession,
      }).catch(() => {});
    }
  }, [
    initialLoading,
    workspace.loaded,
    workspace.farms,
    workspace.loadPlots,
    workspace.loadSeasons,
    openFarm?.id,
    token,
    expireSession,
  ]);

  const hasFarms = !initialLoading && workspace.loaded && workspace.farms.length > 0;
  const showExtras = hasFarms && !openFarm && !query;
  // The opened farm moves to the top; the others keep their order.
  const ordered = [...farms].sort(
    (a, b) => Number(b.id === openFarm?.id) - Number(a.id === openFarm?.id),
  );
  return (
    <>
      <FarmPage
        title="Nông trại của tôi"
        root
        scrollTopKey={openId ?? undefined}
        floatingAction={
          hasFarms ? (
            <FarmFloatingAction
              label="Thêm mới"
              onPress={() => setAdding(true)}
              testID="farm-add-fab"
            />
          ) : undefined
        }
        refreshing={workspace.loading}
        onRefresh={() => {
          void workspace.load();
          plots.reload();
        }}
      >
        {workspace.demo && (
          <View style={s.flSample}>
            <Icon name="info" size={14} color="#05532f" />
            <Text style={s.flSampleText}>Dữ liệu minh họa · lưu trong phiên dùng thử</Text>
          </View>
        )}
        <View style={s.flSearch}>
          <Icon name="search" size={20} color="#0a7544" />
          <VietnameseTextInput
            accessibilityLabel="Tìm kiếm nông trại"
            placeholder="Tìm nông trại"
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
        {initialLoading && <FarmLoading />}
        {!initialLoading && workspace.loaded && !workspace.farms.length && (
          <FarmEmpty
            title="Chưa có nông trại"
            description="Thêm nông trại đầu tiên để bắt đầu."
            action="Thêm nông trại"
            onPress={() => router.push('/farms/new')}
          />
        )}
        {!initialLoading && workspace.loaded && workspace.farms.length > 0 && !farms.length && (
          <FarmEmpty icon="search" title="Không tìm thấy nông trại" description="Thử từ khóa khác." />
        )}
        {!initialLoading &&
          ordered.map(farm =>
            farm.id === openFarm?.id ? (
              <View key={farm.id}>
                <FarmBlock
                  farm={farm}
                  position={workspace.farms.indexOf(farm) + 1}
                  plots={plots}
                  onCollapse={() => setOpenId(null)}
                />
                <PlotList farmId={farm.id} plots={plots} />
              </View>
            ) : (
              <FarmRow
                key={farm.id}
                farm={farm}
                onOpen={() => {
                  setOpenId(farm.id);
                  workspace.selectFarm(farm.id);
                }}
              />
            ),
          )}
        {showExtras && <FarmExtras farms={workspace.farms} />}
      </FarmPage>
      <AddSheet
        visible={adding}
        farm={openFarm}
        items={plots.items}
        onClose={() => setAdding(false)}
      />
    </>
  );
}

export function FarmDetailScreen() {
  const { farmId } = useFarmIds();
  const workspace = useFarmWorkspace();
  const farm = workspace.farms.find(item => item.id === farmId);
  const plots = useFarmPlots(farmId);
  const initialLoading =
    (!farm && workspace.loading && !workspace.error) ||
    (Boolean(farm) && plots.loading && !plots.error);
  return (
    <FarmPage
      title="Chi tiết nông trại"
      backTo="/farms"
      floatingAction={
        !initialLoading && farm && plots.items && plots.items.length > 0 ? (
          <FarmFloatingAction
            label="Thêm ruộng"
            onPress={() => router.push(`/farms/${farmId}/plots/new`)}
            testID="plot-add-fab"
          />
        ) : undefined
      }
    >
      {initialLoading ? (
        <FarmLoading />
      ) : !farm ? (
        <FarmError
          message={workspace.error || (workspace.loaded ? 'Không tìm thấy nông trại.' : '')}
          retry={() => void workspace.load()}
        />
      ) : (
        <>
          <FarmBlock farm={farm} plots={plots} />
          <PlotList farmId={farm.id} plots={plots} />
        </>
      )}
    </FarmPage>
  );
}
