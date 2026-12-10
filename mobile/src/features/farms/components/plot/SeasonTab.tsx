import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Icon, type IconName } from '../../../../components/Design';
import { s } from '../../../../styles/generated/styles';
import { isOpenSeason, type FarmSeason } from '../../client';
import { useFarmWorkspace } from '../../FarmWorkspace';
import { displayDay, localToday, seasonProgress } from '../../seasonProgress';
import { FarmEmpty, SeasonConfirmDialog } from '../FarmUI';

// "ST25" and "Lúa ST25" both read as "Lúa ST25".
const cropTag = (variety?: string | null) =>
  !variety ? 'Lúa' : /^lúa/i.test(variety) ? variety : `Lúa ${variety}`;

function SeasonButton({
  label,
  icon,
  danger = false,
  onPress,
  testID,
}: {
  label: string;
  icon: IconName;
  danger?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        s.pdSeasonButton,
        danger && s.pdSeasonButtonDanger,
        pressed && s.farmPressed,
      ]}
    >
      <Icon name={icon} size={17} color={danger ? '#b42318' : '#05532f'} />
      <Text style={[s.pdSeasonButtonText, danger && s.pdSeasonButtonTextDanger]}>{label}</Text>
    </Pressable>
  );
}

/** The season being grown, with its progress. */
function CurrentSeason({
  season,
  onEdit,
  onEnd,
}: {
  season: FarmSeason;
  onEdit: () => void;
  onEnd: () => void;
}) {
  const progress = seasonProgress(season, localToday());
  const percent = progress.ratio === null ? null : Math.round(progress.ratio * 100);
  return (
    <View style={s.pdSeason} testID={`season-card-${season.id}`}>
      <View style={[s.pdChip, s.pdChipGreen]}>
        <Icon name="check-circle" size={15} color="#087a3e" />
        <Text style={[s.pdChipText, s.pdChipTextGreen]}>{progress.label}</Text>
      </View>
      <Text style={s.pdSeasonName}>{season.name}</Text>
      <Text style={s.flRowText}>{cropTag(season.rice_variety)}</Text>
      {percent !== null && (
        <>
          <View
            style={s.pdBar}
            accessible
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: percent }}
          >
            <View style={[s.pdBarFill, { width: `${percent}%` }]} />
          </View>
          <Text style={s.pdPercent}>{percent}% thời gian mùa vụ</Text>
        </>
      )}
      <View style={s.pdDates}>
        <View style={s.pdDate}>
          <Text style={s.pdDateLabel}>Bắt đầu</Text>
          <Text style={s.pdDateValue}>
            {season.start_date ? displayDay(season.start_date) : 'Chưa có'}
          </Text>
        </View>
        <View style={s.pdDate}>
          <Text style={s.pdDateLabel}>Kết thúc dự kiến</Text>
          <Text style={s.pdDateValue}>
            {season.end_date ? displayDay(season.end_date) : 'Chưa đặt'}
          </Text>
        </View>
      </View>
      <View style={s.pdSeasonButtons}>
        <SeasonButton label="Sửa" icon="edit-2" onPress={onEdit} testID={`season-edit-${season.id}`} />
        <SeasonButton
          label="Kết thúc"
          icon="check-circle"
          danger
          onPress={onEnd}
          testID={`season-end-${season.id}`}
        />
      </View>
    </View>
  );
}

export function SeasonTab({
  farmId,
  plotId,
  inactive,
  seasons,
  onChanged,
}: {
  farmId: string;
  plotId: string;
  inactive: boolean;
  seasons: FarmSeason[];
  onChanged: () => void;
}) {
  const { endSeason, deleteSeason, busy } = useFarmWorkspace();
  // Open seasons are ended, ended seasons are deleted; one dialog confirms either.
  const [target, setTarget] = useState<FarmSeason>();
  const [actionError, setActionError] = useState('');
  const open = seasons.filter(isOpenSeason);
  const ended = seasons.filter(season => !isOpenSeason(season));
  const deleting = !!target && !isOpenSeason(target);
  const add = () => router.push(`/farms/${farmId}/plots/${plotId}/seasons/new`);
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
      onChanged();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Chưa thực hiện được.');
    }
  }
  return (
    <>
      {inactive && (
        <View style={s.pdNote}>
          <Icon name="info" size={18} color="#0b6a99" />
          <Text style={s.pdNoteText}>
            Ruộng đã ngừng sử dụng. Lịch sử mùa vụ vẫn được giữ; dùng lại ruộng ở màn Sửa ruộng.
          </Text>
        </View>
      )}
      {!seasons.length && !inactive && (
        <FarmEmpty
          icon="calendar"
          title="Chưa có mùa vụ"
          description="Tạo mùa vụ đầu tiên cho ruộng."
          action="Thêm mùa vụ"
          onPress={add}
        />
      )}
      {open.length > 0 && (
        <>
          <Text accessibilityRole="header" style={s.pdTitle}>
            Mùa vụ hiện tại
          </Text>
          {open.map(season => (
            <CurrentSeason
              key={season.id}
              season={season}
              onEdit={() =>
                router.push(`/farms/${farmId}/plots/${plotId}/seasons/${season.id}/edit`)
              }
              onEnd={() => ask(season)}
            />
          ))}
          <Text style={s.pdHint}>Muốn thêm mùa vụ mới, hãy kết thúc mùa vụ này trước.</Text>
        </>
      )}
      {ended.length > 0 && (
        <>
          <Text accessibilityRole="header" style={s.pdTitle}>
            Các vụ đã kết thúc
          </Text>
          {ended.map(season => (
            <View key={season.id} style={s.flRow} testID={`season-card-${season.id}`}>
              <View style={s.flTile}>
                <Icon name="calendar" size={22} color="#0a7544" />
              </View>
              <View style={s.farmGrow}>
                <Text style={s.flRowTitle}>{season.name}</Text>
                <Text style={s.flRowText}>
                  {season.start_date ? displayDay(season.start_date) : '—'} →{' '}
                  {season.actual_end_date
                    ? displayDay(season.actual_end_date)
                    : season.end_date
                      ? displayDay(season.end_date)
                      : '—'}
                  {season.status === 'cancelled' ? ' · Đã hủy' : ' · Đã kết thúc'}
                </Text>
              </View>
              <Pressable
                testID={`season-delete-${season.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Xóa ${season.name}`}
                onPress={() => ask(season)}
                style={({ pressed }) => [s.pdDelete, pressed && s.farmPressed]}
              >
                <Icon name="trash-2" size={18} color="#b42318" />
              </Pressable>
            </View>
          ))}
        </>
      )}
      {!inactive && seasons.length > 0 && !open.length && (
        <Pressable
          testID="season-add-fab"
          accessibilityRole="button"
          onPress={add}
          style={({ pressed }) => [s.farmFab, s.pdButton, pressed && s.farmFabPressed]}
        >
          <Icon name="plus" size={20} color="#ffffff" />
          <Text style={s.farmFabText}>Thêm mùa vụ</Text>
        </Pressable>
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
    </>
  );
}
