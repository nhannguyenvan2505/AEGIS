import { useCallback, useState } from 'react';
import { router } from 'expo-router';
import { Keyboard, Pressable, Text, View } from 'react-native';
import { ApiError } from '../../services/api';
import { s } from '../../styles/generated/styles';
import { useFarmWorkspace } from './FarmWorkspace';
import {
  SEASON_NAMES,
  isOpenSeason,
  validDay,
  type Farm,
  type FarmPlot,
  type FarmSeason,
} from './client';
import { displayDay } from './seasonProgress';
import { useFarmActionFocus, useFarmData, useFarmIds } from './useFarmData';
import {
  DeleteFarmDialog,
  DeletePlotDialog,
  FarmButton,
  FarmError,
  FarmField,
  FarmLoading,
  FarmPage,
  farmColors,
} from './components/FarmUI';
import { Icon } from '../../components/Design';

function formatDateInput(value: string, previous: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  const parts = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean);
  const formatted = parts.join('/');
  // Add the next "/" only while typing; re-adding it on delete would trap the cursor behind it.
  const typing = value.length > previous.length;
  return typing && (digits.length === 2 || digits.length === 4) ? `${formatted}/` : formatted;
}

const AREA_MAX_LENGTH = 10;

// Keep only digits and one decimal comma ("." is typed as ","), capped at AREA_MAX_LENGTH.
function sanitizeAreaInput(value: string) {
  const cleaned = value.replace(/\./g, ',').replace(/[^\d,]/g, '');
  const [whole, ...rest] = cleaned.split(',');
  const result = rest.length ? `${whole},${rest.join('').slice(0, 2)}` : whole;
  return result.slice(0, AREA_MAX_LENGTH);
}

function dateInputToIso(value: string) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return validDay(iso) ? iso : null;
}

function FarmForm({ farm, stillHere }: { farm?: Farm; stillHere: () => boolean }) {
  const workspace = useFarmWorkspace();
  const [values, setValues] = useState(() => ({
    name: farm?.name ?? '',
    address: farm?.address ?? '',
    manager: farm?.manager ?? '',
  }));
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [conflict, setConflict] = useState(false);
  const errors = {
    name: !values.name.trim() ? 'Vui lòng nhập tên nông trại.' : '',
    address: !values.address.trim() ? 'Vui lòng nhập địa chỉ.' : '',
  };
  function field(key: keyof typeof values, value: string) {
    setValues(current => ({ ...current, [key]: value }));
  }
  async function save() {
    setSubmitted(true);
    Keyboard.dismiss();
    if (Object.values(errors).some(Boolean) || workspace.busy || conflict) return;
    setError('');
    try {
      const item = await workspace.saveFarm(
        {
          ...values,
          name: values.name.trim(),
          address: values.address.trim(),
          manager: values.manager.trim(),
          notes: '',
        },
        farm,
      );
      if (stillHere()) router.replace(`/farms/${item.id}`);
    } catch (error) {
      if (!stillHere()) return;
      setError(error instanceof Error ? error.message : 'Không lưu được nông trại.');
      setConflict(error instanceof ApiError && error.code === 'farm_version_conflict');
    }
  }
  async function remove() {
    if (!farm || farm.plot_count || workspace.busy) return;
    setDeleteError('');
    try {
      await workspace.deleteFarm(farm);
      if (stillHere()) {
        setConfirmDelete(false);
        router.replace('/farms');
      }
    } catch (error) {
      if (!stillHere()) return;
      setDeleteError(error instanceof Error ? error.message : 'Chưa thể xóa nông trại.');
      if (error instanceof ApiError && error.status === 409) void workspace.load();
    }
  }
  return (
    <>
      <Text style={s.farmFormHint}>Các mục có dấu * là bắt buộc.</Text>
      <View style={[s.farmCard, s.farmFormCard, s.farmEntityCard]}>
        <FarmField
          label="Tên nông trại *"
          placeholder="Nhập tên nông trại"
          maxLength={120}
          value={values.name}
          onChangeText={value => field('name', value)}
          editable={!workspace.busy}
          error={submitted ? errors.name : undefined}
        />
        <FarmField
          label="Địa chỉ *"
          placeholder="Nhập địa chỉ nông trại"
          maxLength={500}
          value={values.address}
          onChangeText={value => field('address', value)}
          editable={!workspace.busy}
          error={submitted ? errors.address : undefined}
        />
        <FarmField
          label="Người phụ trách"
          placeholder="Nhập họ và tên"
          maxLength={50}
          multiline={false}
          numberOfLines={1}
          value={values.manager}
          onChangeText={value => field('manager', value)}
          editable={!workspace.busy}
          autoComplete="name"
        />
      </View>
      <FarmError message={error} retry={conflict ? () => void workspace.load() : undefined} />
      <FarmButton
        title={workspace.busy ? 'Đang lưu…' : farm ? 'Lưu thay đổi' : 'Lưu nông trại'}
        variant="navy"
        disabled={workspace.busy || conflict}
        onPress={() => void save()}
        testID="farm-save"
      />
      {farm && (
        <>
          <View style={s.farmButtonGap} />
          <FarmButton
            title="Xóa nông trại"
            variant="dangerOutline"
            disabled={workspace.busy || conflict || farm.plot_count > 0}
            onPress={() => {
              setDeleteError('');
              setConfirmDelete(true);
            }}
            testID="farm-delete-open"
          />
          {farm.plot_count > 0 && (
            <Text style={s.farmFootnote}>Chỉ xóa được nông trại khi chưa có ruộng.</Text>
          )}
        </>
      )}
      <DeleteFarmDialog
        farm={confirmDelete ? farm : undefined}
        busy={workspace.busy}
        error={deleteError}
        onCancel={() => setConfirmDelete(false)}
        onDelete={() => void remove()}
      />
    </>
  );
}

export function FarmFormScreen({ editing = false }: { editing?: boolean }) {
  const { farmId } = useFarmIds();
  const stillHere = useFarmActionFocus();
  const { farms, loaded, loading, error, load } = useFarmWorkspace();
  const farm = editing ? farms.find(item => item.id === farmId) : undefined;
  return (
    <FarmPage
      title={editing ? 'Sửa nông trại' : 'Thêm nông trại'}
      backTo={editing ? `/farms/${farmId}` : '/farms'}
    >
      {!loaded || (editing && !farm) ? (
        <>
          {loading && <FarmLoading />}
          <FarmError
            message={error || (!loading ? 'Không tìm thấy nông trại.' : '')}
            retry={() => void load()}
          />
        </>
      ) : (
        <FarmForm
          key={farm ? `${farm.id}-${farm.version}` : 'new'}
          farm={farm}
          stillHere={stillHere}
        />
      )}
    </FarmPage>
  );
}

function PlotForm({
  farmId,
  farm,
  plot,
  seasonCount = 0,
  stillHere,
}: {
  farmId: string;
  farm: Farm;
  plot?: FarmPlot;
  seasonCount?: number;
  stillHere: () => boolean;
}) {
  const workspace = useFarmWorkspace();
  const [name, setName] = useState(plot?.name ?? '');
  const [area, setArea] = useState(
    plot?.area_ha == null ? '' : String(plot.area_ha).replace('.', ','),
  );
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const hasArea = !!area.trim();
  const size = hasArea ? Number(area.trim().replace(',', '.')) : null;
  const validArea = size === null ? !!plot : Number.isFinite(size) && size > 0 && size <= 1000000;
  async function save() {
    setSubmitted(true);
    Keyboard.dismiss();
    if (!name.trim() || !validArea || workspace.busy) return;
    setError('');
    try {
      const values = { name: name.trim(), area_ha: size, location_text: '' };
      const item = plot
        ? await workspace.savePlot(plot, values)
        : await workspace.createPlot(farmId, values);
      if (stillHere()) router.replace(`/farms/${farmId}/plots/${item.id}`);
    } catch (error) {
      if (stillHere())
        setError(
          (error instanceof Error ? error.message : 'Không thể lưu ruộng.') +
            ' Nếu đã gửi yêu cầu, hãy kiểm tra danh sách trước khi tạo lại.',
        );
    }
  }
  async function toggleActive() {
    if (!plot || workspace.busy) return;
    setError('');
    try {
      await workspace.setPlotActive(plot, plot.status === 'inactive');
      if (stillHere()) router.replace(`/farms/${farmId}/plots/${plot.id}`);
    } catch (error) {
      if (stillHere())
        setError(error instanceof Error ? error.message : 'Chưa đổi được trạng thái ruộng.');
    }
  }
  async function remove() {
    if (!plot || seasonCount || workspace.busy) return;
    setDeleteError('');
    try {
      await workspace.deletePlot(plot);
      if (stillHere()) {
        setConfirmDelete(false);
        router.replace(`/farms/${farmId}`);
      }
    } catch (error) {
      if (stillHere())
        setDeleteError(error instanceof Error ? error.message : 'Chưa thể xóa ruộng.');
    }
  }
  return (
    <>
      <Text style={s.farmFormHint}>Nông trại: {farm.name} · Các mục có dấu * là bắt buộc.</Text>
      <View style={[s.farmCard, s.farmFormCard, s.farmEntityCard]}>
        <FarmField
          label="Tên ruộng *"
          placeholder="Nhập tên ruộng"
          maxLength={120}
          value={name}
          onChangeText={setName}
          editable={!workspace.busy}
          error={submitted && !name.trim() ? 'Vui lòng nhập tên ruộng.' : undefined}
        />
        <FarmField
          label={plot ? 'Diện tích (ha)' : 'Diện tích (ha) *'}
          placeholder={plot ? 'Để trống nếu chưa có' : 'Ví dụ: 1,5'}
          keyboardType="decimal-pad"
          maxLength={AREA_MAX_LENGTH}
          multiline={false}
          numberOfLines={1}
          value={area}
          onChangeText={value => setArea(sanitizeAreaInput(value))}
          editable={!workspace.busy}
          error={
            submitted && !validArea ? 'Diện tích phải lớn hơn 0 và tối đa 1.000.000 ha.' : undefined
          }
        />
      </View>
      <FarmError message={error} />
      <FarmButton
        title={workspace.busy ? 'Đang lưu…' : plot ? 'Lưu thay đổi' : 'Lưu ruộng'}
        variant="navy"
        disabled={workspace.busy}
        onPress={() => void save()}
      />
      {plot && (
        <>
          <View style={s.farmButtonGap} />
          <FarmButton
            title={plot.status === 'inactive' ? 'Dùng lại ruộng' : 'Ngừng sử dụng ruộng'}
            variant="dangerOutline"
            disabled={workspace.busy}
            onPress={() => void toggleActive()}
            testID="plot-toggle-active"
          />
          <Text style={s.farmFootnote}>
            Ngừng sử dụng vẫn giữ lịch sử mùa vụ và có thể dùng lại.
          </Text>
          <View style={s.farmButtonGap} />
          <FarmButton
            title="Xóa ruộng"
            variant="dangerOutline"
            disabled={workspace.busy || seasonCount > 0}
            onPress={() => {
              setDeleteError('');
              setConfirmDelete(true);
            }}
            testID="plot-delete-open"
          />
          {seasonCount > 0 && (
            <Text style={s.farmFootnote}>Hãy xóa hết mùa vụ trước khi xóa ruộng.</Text>
          )}
        </>
      )}
      <DeletePlotDialog
        plot={confirmDelete ? plot : undefined}
        busy={workspace.busy}
        error={deleteError}
        onCancel={() => setConfirmDelete(false)}
        onDelete={() => void remove()}
      />
    </>
  );
}

function PlotEditForm({
  farmId,
  farm,
  stillHere,
}: {
  farmId: string;
  farm: Farm;
  stillHere: () => boolean;
}) {
  const { plotId } = useFarmIds();
  const { loadPlots, loadSeasons } = useFarmWorkspace();
  const loader = useCallback(async () => {
    const plot = (await loadPlots(farmId)).find(item => item.id === plotId);
    if (!plot) throw new Error('Ruộng không thuộc nông trại này hoặc không còn tồn tại.');
    const seasons = await loadSeasons(plotId);
    return { plot, seasonCount: seasons.length };
  }, [farmId, plotId, loadPlots, loadSeasons]);
  const resource = useFarmData(loader);
  return (
    <FarmPage title="Sửa ruộng" backTo={`/farms/${farmId}`}>
      {!resource.data && (
        <>
          {resource.loading && <FarmLoading />}
          <FarmError message={resource.error} retry={resource.reload} />
          {!resource.loading && !resource.error && <FarmError message="Không tìm thấy ruộng." />}
        </>
      )}
      {resource.data && (
        <PlotForm
          key={resource.data.plot.id}
          farmId={farmId}
          farm={farm}
          plot={resource.data.plot}
          seasonCount={resource.data.seasonCount}
          stillHere={stillHere}
        />
      )}
    </FarmPage>
  );
}

export function PlotFormScreen({ editing = false }: { editing?: boolean }) {
  const { farmId } = useFarmIds();
  const workspace = useFarmWorkspace();
  const stillHere = useFarmActionFocus();
  const farm = workspace.farms.find(item => item.id === farmId);
  if (editing && farm) return <PlotEditForm farmId={farmId} farm={farm} stillHere={stillHere} />;
  if (editing)
    return (
      <FarmPage title="Sửa ruộng" backTo={`/farms/${farmId}`}>
        {workspace.loading ? (
          <FarmLoading />
        ) : (
          <FarmError
            message={workspace.error || 'Không tìm thấy nông trại.'}
            retry={() => void workspace.load()}
          />
        )}
      </FarmPage>
    );
  return (
    <FarmPage title="Thêm ruộng" backTo={`/farms/${farmId}`}>
      {!farm ? (
        <FarmError message="Không tìm thấy nông trại. Vui lòng trở lại danh sách." />
      ) : (
        <PlotForm farmId={farmId} farm={farm} stillHere={stillHere} />
      )}
    </FarmPage>
  );
}

function SeasonNamePicker({
  value,
  options,
  disabled,
  error,
  onChange,
}: {
  value: string;
  options: string[];
  disabled: boolean;
  error?: string;
  onChange: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={s.farmField}>
      <Text style={s.farmFieldLabel}>Tên mùa vụ *</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Tên mùa vụ: ${value || 'chưa chọn'}`}
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        testID="season-name-toggle"
        onPress={() => {
          Keyboard.dismiss();
          setOpen(current => !current);
        }}
        style={[s.farmSelect, !!error && s.farmInputInvalid]}
      >
        <Text style={[s.farmSelectText, !value && s.farmSelectPlaceholder]}>
          {value || 'Chọn tên mùa vụ'}
        </Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={farmColors.muted} />
      </Pressable>
      {open && (
        <View style={s.farmSelectList}>
          {options.map(option => {
            const selected = option === value;
            return (
              <Pressable
                key={option}
                accessibilityRole="menuitem"
                accessibilityLabel={option}
                accessibilityState={{ selected }}
                onPress={() => {
                  onChange(option);
                  setOpen(false);
                }}
                style={[s.farmSelectOption, selected && s.farmSelectOptionSelected]}
              >
                <Text style={[s.farmSelectText, selected && s.farmSelectTextSelected]}>
                  {option}
                </Text>
                {selected && <Icon name="check" size={16} color={farmColors.teal} />}
              </Pressable>
            );
          })}
        </View>
      )}
      {!!error && (
        <Text accessibilityLiveRegion="polite" style={s.farmFieldError}>
          {error}
        </Text>
      )}
    </View>
  );
}

const isoToDateInput = (day?: string | null) => (day ? displayDay(day) : '');

function SeasonForm({
  plot,
  season,
  stillHere,
}: {
  plot: FarmPlot;
  season?: FarmSeason;
  stillHere: () => boolean;
}) {
  const workspace = useFarmWorkspace();
  const [name, setName] = useState(season?.name ?? '');
  const [start, setStart] = useState(isoToDateInput(season?.start_date));
  const [end, setEnd] = useState(isoToDateInput(season?.end_date));
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  // A season saved before the fixed list keeps its own name unless the farmer picks another.
  const options =
    season && !SEASON_NAMES.includes(season.name) ? [season.name, ...SEASON_NAMES] : SEASON_NAMES;
  const startIso = dateInputToIso(start);
  const endIso = end ? dateInputToIso(end) : null;
  const startError = !startIso ? 'Nhập ngày hợp lệ theo DD/MM/YYYY.' : '';
  const endError =
    end && (!endIso || !startIso || endIso < startIso)
      ? 'Ngày kết thúc phải hợp lệ và không trước ngày bắt đầu.'
      : '';
  async function save() {
    setSubmitted(true);
    Keyboard.dismiss();
    if (!name || startError || endError || workspace.busy) return;
    setError('');
    const values = { name, start_date: startIso!, ...(end ? { end_date: endIso! } : {}) };
    try {
      if (season) await workspace.updateSeason(season, values);
      else await workspace.createSeason(plot.id, values);
      if (stillHere()) router.back();
    } catch (error) {
      if (stillHere())
        setError(
          (error instanceof Error ? error.message : 'Không thể lưu mùa vụ.') +
            ' Hãy kiểm tra danh sách trước khi gửi lại.',
        );
    }
  }
  return (
    <>
      <Text style={s.farmFormHint}>Ruộng: {plot.name} · Các mục có dấu * là bắt buộc.</Text>
      <View style={[s.farmCard, s.farmFormCard]}>
        <SeasonNamePicker
          value={name}
          options={options}
          disabled={workspace.busy}
          onChange={setName}
          error={submitted && !name ? 'Vui lòng chọn tên mùa vụ.' : undefined}
        />
        <FarmField
          label="Ngày bắt đầu *"
          placeholder="DD/MM/YYYY"
          maxLength={10}
          keyboardType="number-pad"
          value={start}
          onChangeText={value => setStart(formatDateInput(value, start))}
          editable={!workspace.busy}
          error={submitted ? startError : undefined}
        />
        <FarmField
          label="Ngày kết thúc dự kiến"
          placeholder="DD/MM/YYYY nếu có"
          maxLength={10}
          keyboardType="number-pad"
          value={end}
          onChangeText={value => setEnd(formatDateInput(value, end))}
          editable={!workspace.busy}
          error={submitted ? endError : undefined}
        />
      </View>
      <FarmError message={error} />
      <View style={s.farmButtonRow}>
        <View style={s.farmGrow}>
          <FarmButton
            title="Hủy"
            variant="outline"
            disabled={workspace.busy}
            onPress={() => router.back()}
          />
        </View>
        <View style={s.farmGrow}>
          <FarmButton
            title={workspace.busy ? 'Đang lưu…' : season ? 'Lưu thay đổi' : 'Lưu mùa vụ'}
            variant="navy"
            disabled={workspace.busy}
            onPress={() => void save()}
          />
        </View>
      </View>
    </>
  );
}

export function SeasonFormScreen() {
  const { farmId, plotId, seasonId } = useFarmIds();
  const stillHere = useFarmActionFocus();
  const { loadPlots, loadSeasons } = useFarmWorkspace();
  const loader = useCallback(async () => {
    const plot = (await loadPlots(farmId)).find(item => item.id === plotId);
    if (!plot) throw new Error('Ruộng không thuộc nông trại này.');
    const seasons = await loadSeasons(plotId);
    const season = seasons.find(item => item.id === seasonId);
    if (seasonId && !season) throw new Error('Mùa vụ không thuộc ruộng này.');
    return { plot, season, openSeason: seasonId ? undefined : seasons.find(isOpenSeason) };
  }, [loadPlots, loadSeasons, farmId, plotId, seasonId]);
  const { data, loading, error, reload } = useFarmData(loader);
  return (
    <FarmPage
      title={seasonId ? 'Sửa mùa vụ' : 'Thêm mùa vụ'}
      backTo={`/farms/${farmId}/plots/${plotId}`}
    >
      <FarmError message={error} retry={reload} />
      {loading && <FarmLoading />}
      {data &&
        (data.season && !isOpenSeason(data.season) ? (
          <FarmError message="Mùa vụ đã kết thúc nên không thể sửa." />
        ) : !data.season && data.plot.status === 'inactive' ? (
          <FarmError
            message={`Ruộng ${data.plot.name} đã ngừng sử dụng nên không thêm được mùa vụ.`}
          />
        ) : data.openSeason ? (
          <>
            <FarmError
              message={`Ruộng ${data.plot.name} đang có "${data.openSeason.name}" chưa kết thúc. Hãy kết thúc mùa vụ này trước khi thêm mùa mới.`}
            />
            <FarmButton
              title="Về chi tiết ruộng để kết thúc"
              variant="navy"
              onPress={() => router.back()}
              testID="season-blocked-back"
            />
          </>
        ) : (
          <SeasonForm
            key={data.season?.id ?? 'new'}
            plot={data.plot}
            season={data.season}
            stillHere={stillHere}
          />
        ))}
    </FarmPage>
  );
}
