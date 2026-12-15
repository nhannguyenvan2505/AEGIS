import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  type ScrollView,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Icon } from '../../components/Design';
import { Screen } from '../../components/Screen';
import { Button, Card } from '../../components/UI';
import { VietnameseTextInput } from '../../components/VietnameseTextInput';
import { colors } from '../../constants/theme';
import { ApiError } from '../../services/api';
import { useAuth } from '../../state/AuthContext';
import { s } from '../../styles/generated/styles';
import { filterTasks, tasks, type PersonalTask, type TaskFilter } from '../farms/client';
import { useFarmData } from '../farms/useFarmData';
import { DateFilterSheet } from '../forecast-notifications/DateFilterSheet';
import { dayLabel, startOfDay } from '../forecast-notifications/dateFilter';

const filters = { all: 'Tất cả', open: 'Chưa làm', done: 'Đã làm', late: 'Quá hạn' } as const;
export function TaskScreen({ token }: { token: string }) {
  const { expireSession } = useAuth();
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(() => startOfDay(new Date()));
  const scroll = useRef<ScrollView>(null);
  const [editing, setEditing] = useState('');
  const [calendar, setCalendar] = useState<'due' | 'from' | 'to' | null>(null);
  const [status, setStatus] = useState<TaskFilter>('all');
  const [from, setFrom] = useState<Date | null>(null);
  const [to, setTo] = useState<Date | null>(null);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const writing = useRef(false);
  const handleError = useCallback(
    (reason: unknown) => {
      if (reason instanceof ApiError && reason.status === 401) void expireSession(token);
      return reason instanceof Error ? reason.message : 'Không kết nối được máy chủ.';
    },
    [expireSession, token],
  );
  const load = useCallback(async () => {
    try {
      return await tasks.list(token);
    } catch (reason) {
      throw new Error(handleError(reason));
    }
  }, [handleError, token]);
  const list = useFarmData(load);
  const today = startOfDay(new Date());
  const filtered = filterTasks(list.data ?? [], status, from, to, today);
  function resetFilters() {
    setFrom(null);
    setTo(null);
    setStatus('all');
  }
  function resetForm() {
    setEditing('');
    setDescription('');
    setDate(startOfDay(new Date()));
  }
  function edit(task: PersonalTask) {
    setEditing(task.id);
    setDescription(task.description);
    setDate(new Date(task.due_date + 'T00:00:00'));
    scroll.current?.scrollTo({ y: 0, animated: true });
  }
  function confirmDelete(task: PersonalTask) {
    Alert.alert(
      'Xóa nhiệm vụ?',
      '“' + task.description + '” sẽ bị xóa khỏi cả lịch sử. Không thể hoàn tác.',
      [
        { text: 'Hủy', style: 'cancel' },
        { text: 'Xóa', style: 'destructive', onPress: () => void save(task, true) },
      ],
    );
  }

  async function save(task?: PersonalTask, remove = false) {
    if (writing.current || (!task && !description.trim())) return;
    writing.current = true;
    setPending(task?.id ?? 'new');
    setError('');
    try {
      if (task && remove) {
        await tasks.remove(token, task.id);
        list.updateData(items => items.filter(item => item.id !== task.id));
        if (editing === task.id) resetForm();
        return;
      }
      if (!task) Keyboard.dismiss();
      const { item } = task
        ? await tasks.setDone(token, task.id, !task.done)
        : editing
          ? await tasks.edit(token, editing, description.trim(), date)
          : await tasks.create(token, description.trim(), date);
      list.updateData(items =>
        [...items.filter(old => old.id !== item.id), item].sort((a, b) =>
          a.due_date.localeCompare(b.due_date),
        ),
      );
      if (!task) {
        resetForm();
        if (!filterTasks([item], status, from, to, today).length) resetFilters();
      }
    } catch (reason) {
      setError(handleError(reason));
      scroll.current?.scrollTo({ y: 0 });
    } finally {
      writing.current = false;
      setPending('');
    }
  }

  return (
    <Screen title="Nhiệm vụ" form showBadge={false} scrollRef={scroll}>
      <Card title={editing ? 'Sửa nhiệm vụ' : 'Thêm nhiệm vụ'}>
        <VietnameseTextInput
          accessibilityLabel="Mô tả nhiệm vụ"
          placeholder="Ví dụ: Kiểm tra lá lúa ở ruộng số 1"
          placeholderTextColor={colors.textSecondary}
          value={description}
          onChangeText={setDescription}
          maxLength={500}
          multiline
          editable={pending !== 'new'}
          textAlignVertical="top"
          style={[s.input, s.inputMultiline]}
        />
        <Pressable
          accessibilityRole="button"
          disabled={!!pending}
          onPress={() => {
            Keyboard.dismiss();
            setCalendar('due');
          }}
          style={styles.row}
        >
          <Icon name="calendar" size={19} />
          <Text style={styles.name}>Ngày thực hiện</Text>
          <Text style={styles.date}>{dayLabel(date)}</Text>
          <Icon name="chevron-down" size={17} />
        </Pressable>
        <Button
          title={pending === 'new' ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Thêm nhiệm vụ'}
          disabled={!description.trim() || !!pending || !list.data}
          onPress={() => void save()}
        />
        {!!editing && <Button secondary title="Hủy sửa" disabled={!!pending} onPress={resetForm} />}
      </Card>
      <View style={s.card}>
        <View style={styles.wrap}>
          {(Object.keys(filters) as TaskFilter[]).map(key => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: key === status }}
              style={[styles.chip, status === key && styles.selected]}
              onPress={() => setStatus(key)}
            >
              <Text style={[styles.small, status === key && styles.activeText]}>
                {filters[key]}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.row}>
          {(['from', 'to'] as const).map(key => {
            const value = key === 'from' ? from : to;
            const label = key === 'from' ? 'Từ ngày' : 'Đến ngày';
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={value ? label + ' ' + dayLabel(value) : label}
                onPress={() => {
                  Keyboard.dismiss();
                  setCalendar(key);
                }}
                style={[styles.row, styles.body]}
              >
                <Icon name="calendar" size={16} />
                <Text style={styles.muted}>{value ? dayLabel(value) : label}</Text>
              </Pressable>
            );
          })}
          {(from || to || status !== 'all') && (
            <Pressable accessibilityRole="button" hitSlop={6} onPress={resetFilters}>
              <Text style={styles.date}>Bỏ lọc</Text>
            </Pressable>
          )}
        </View>
        <Text style={styles.muted}>Lọc theo ngày thực hiện · {filtered.length} nhiệm vụ</Text>
      </View>
      {!!(error || list.error) && (
        <View style={s.card}>
          <Text accessibilityRole="alert" style={s.error}>
            {error || list.error}
          </Text>
          <Button
            secondary
            title="Tải lại danh sách"
            onPress={() => {
              setError('');
              list.reload();
            }}
          />
        </View>
      )}
      {list.loading && <ActivityIndicator color={colors.primary} />}
      {list.data && !filtered.length && (
        <View style={styles.empty}>
          <Icon name="check-square" size={30} />
          <Text style={styles.muted}>
            {list.data.length ? 'Không có nhiệm vụ phù hợp.' : 'Bạn chưa có nhiệm vụ nào.'}
          </Text>
        </View>
      )}
      {[false, true].map(done => {
        const items = filtered.filter(item => item.done === done);
        if (!items?.length) return null;
        return (
          <Card key={String(done)} title={`${done ? 'Đã làm' : 'Chưa làm'} (${items.length})`}>
            {items.map(task => {
              const due = new Date(task.due_date + 'T00:00:00');
              const overdue = !done && due < today;
              const label = due.getTime() === today.getTime() ? 'Hôm nay' : dayLabel(due);
              return (
                <View key={task.id} style={[styles.row, styles.task]}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: done, disabled: !!pending }}
                    disabled={!!pending}
                    style={({ pressed }) => [styles.row, { flex: 1 }, pressed && styles.pressed]}
                    onPress={() => void save(task)}
                  >
                    {pending === task.id ? (
                      <ActivityIndicator color={colors.primary} />
                    ) : (
                      <Icon name={done ? 'check-square' : 'square'} size={23} />
                    )}
                    <View style={styles.body}>
                      <Text style={[styles.description, done && styles.done]}>
                        {task.description}
                      </Text>
                      <Text style={[styles.muted, overdue && styles.overdue]}>
                        {overdue ? 'Quá hạn · ' : ''}
                        {label}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={'Sửa ' + task.description}
                    style={styles.action}
                    disabled={!!pending}
                    onPress={() => edit(task)}
                  >
                    <Icon name="edit-2" size={18} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={'Xóa ' + task.description}
                    style={styles.action}
                    disabled={!!pending}
                    onPress={() => confirmDelete(task)}
                  >
                    <Icon name="trash-2" size={19} color={colors.danger} />
                  </Pressable>
                </View>
              );
            })}
          </Card>
        );
      })}
      {calendar && (
        <DateFilterSheet
          pickingDate
          title={
            calendar === 'due' ? 'Ngày thực hiện' : calendar === 'from' ? 'Từ ngày' : 'Đến ngày'
          }
          value={calendar === 'due' ? date : calendar === 'from' ? from : to}
          onApply={day => {
            if (calendar === 'due') setDate(day);
            if (calendar === 'from') {
              setFrom(day);
              if (to && to < day) setTo(day);
            }
            if (calendar === 'to') {
              setTo(day);
              if (from && from > day) setFrom(day);
            }
            setCalendar(null);
          }}
          onClear={() => setCalendar(null)}
          onClose={() => setCalendar(null)}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  chip: {
    paddingHorizontal: 9,
    paddingVertical: 10,
    borderRadius: 18,
    backgroundColor: colors.primaryTint,
  },
  small: { fontSize: 12, color: colors.primaryDark, fontWeight: '600' },
  selected: { backgroundColor: colors.primary },
  activeText: { color: colors.surface },
  action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  name: { flex: 1, color: colors.textSecondary, fontSize: 14 },
  date: { color: colors.primary, fontWeight: '600' },
  task: {
    gap: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: 12,
  },
  pressed: { backgroundColor: colors.primaryTint },
  body: { flex: 1, gap: 4 },
  description: { color: colors.textPrimary, fontSize: 15, lineHeight: 21, fontWeight: '500' },
  done: { textDecorationLine: 'line-through', color: colors.textSecondary },
  muted: { color: colors.textSecondary, fontSize: 13 },
  overdue: { color: colors.warningText },
  empty: { alignItems: 'center', gap: 12, padding: 24 },
});
