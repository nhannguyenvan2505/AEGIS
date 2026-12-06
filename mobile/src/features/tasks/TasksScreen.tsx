import { useFocusEffect } from 'expo-router';
import { uuid } from 'expo-modules-core';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Icon } from '../../components/Design';
import { Screen } from '../../components/Screen';
import { Card } from '../../components/UI';
import { colors, radius, sizes, typography } from '../../constants/theme';
import { s } from '../../styles/generated/styles';
import { DateFilterSheet } from '../forecast-notifications/DateFilterSheet';
import { dayLabel } from '../forecast-notifications/dateFilter';
import {
  ProfileButton,
  ProfileField,
  ProfileNotice,
  ProfileSheet,
} from '../profile/components/ProfileUI';
import { reportDate } from '../reports/reportModel';
import { readTasks, updateTasks, type Task } from './taskStorage';

function calendarDay(date: Date) {
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function TasksScreen({ userId }: { userId: string }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(() => new Date());
  const [showCalendar, setShowCalendar] = useState(false);
  const [deleting, setDeleting] = useState<Task | null>(null);

  const load = useCallback(() => {
    try {
      setTasks(readTasks(userId));
      setError('');
    } catch {
      setError('Không tải được nhiệm vụ đã lưu trên thiết bị.');
    }
  }, [userId]);
  useFocusEffect(load);

  function save(change: (items: Task[]) => Task[]) {
    try {
      setTasks(updateTasks(userId, change));
      setError('');
      return true;
    } catch {
      setError('Không lưu được thay đổi. Vui lòng thử lại.');
      return false;
    }
  }

  function openForm() {
    setName('');
    setNameError('');
    setNote('');
    setDate(new Date());
    setShowForm(true);
  }

  function addTask() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setNameError('Nhập tên công việc.');
      return;
    }
    const task: Task = {
      id: uuid.v4(),
      name: trimmedName,
      dueDate: calendarDay(date),
      completed: false,
      note: note.trim() || undefined,
    };
    if (save(items => [...items, task])) {
      Keyboard.dismiss();
      setShowForm(false);
    }
  }

  function removeTask() {
    if (!deleting) return;
    save(items => items.filter(task => task.id !== deleting.id));
    setDeleting(null);
  }

  const ordered = [...(tasks ?? [])].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const sections = [
    {
      title: 'Chưa hoàn thành',
      empty: 'Chưa có nhiệm vụ cần làm.',
      items: ordered.filter(task => !task.completed),
    },
    {
      title: 'Đã hoàn thành',
      empty: 'Chưa có nhiệm vụ hoàn thành.',
      items: ordered.filter(task => task.completed),
    },
  ];

  return (
    <Screen title="Nhiệm vụ" form={showForm}>
      {error ? <ProfileNotice message={error} /> : null}
      {tasks === null ? (
        error ? (
          <ProfileButton title="Tải lại" outline onPress={load} />
        ) : (
          <ActivityIndicator color={colors.primary} accessibilityLabel="Đang tải nhiệm vụ" />
        )
      ) : (
        <>
          {showForm ? (
            <Card title="Thêm nhiệm vụ">
              <ProfileField
                label="Tên công việc"
                icon="edit-3"
                placeholder="Ví dụ: Kiểm tra mực nước ruộng A"
                value={name}
                error={nameError}
                maxLength={120}
                testID="task-name"
                onChangeText={value => {
                  setName(value);
                  setNameError('');
                }}
              />
              <Text style={styles.fieldLabel}>Ngày dự kiến</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Ngày dự kiến, ${dayLabel(date)}`}
                style={styles.dateButton}
                onPress={() => {
                  Keyboard.dismiss();
                  setShowCalendar(true);
                }}
              >
                <Icon name="calendar" size={19} color={colors.primary} />
                <Text style={styles.dateValue}>{dayLabel(date)}</Text>
                <Icon name="chevron-down" size={18} color={colors.textSecondary} />
              </Pressable>
              <View style={styles.noteField}>
                <Text style={styles.fieldLabel}>Ghi chú (tùy chọn)</Text>
                <TextInput
                  accessibilityLabel="Ghi chú"
                  testID="task-note"
                  multiline
                  placeholder="Nhập ghi chú"
                  textAlignVertical="top"
                  value={note}
                  onChangeText={setNote}
                  style={[s.input, s.inputMultiline]}
                />
              </View>
              <View style={styles.formActions}>
                <ProfileButton title="Lưu nhiệm vụ" onPress={addTask} />
                <ProfileButton title="Hủy" outline onPress={() => setShowForm(false)} />
              </View>
            </Card>
          ) : (
            <ProfileButton title="Thêm nhiệm vụ" icon="plus" onPress={openForm} />
          )}

          {sections.map(section => (
            <Card key={section.title} title={section.title}>
              {section.items.length === 0 ? (
                <Text style={styles.secondaryText}>{section.empty}</Text>
              ) : (
                section.items.map(task => (
                  <View key={task.id} style={styles.taskRow}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: task.completed }}
                      accessibilityLabel={`${task.name}, ngày ${reportDate(task.dueDate)}${task.note ? `, ghi chú ${task.note}` : ''}`}
                      style={styles.taskToggle}
                      onPress={() =>
                        save(items =>
                          items.map(item =>
                            item.id === task.id ? { ...item, completed: !task.completed } : item,
                          ),
                        )
                      }
                    >
                      <Icon
                        name={task.completed ? 'check-square' : 'square'}
                        size={22}
                        color={task.completed ? colors.primary : colors.textSecondary}
                      />
                      <View style={styles.taskInfo}>
                        <Text style={styles.taskName}>{task.name}</Text>
                        <Text style={styles.secondaryText}>{reportDate(task.dueDate)}</Text>
                        {task.note ? <Text style={styles.secondaryText}>{task.note}</Text> : null}
                      </View>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Xóa nhiệm vụ ${task.name}`}
                      style={styles.deleteButton}
                      onPress={() => setDeleting(task)}
                    >
                      <Icon name="trash-2" size={18} color={colors.danger} />
                    </Pressable>
                  </View>
                ))
              )}
            </Card>
          ))}
        </>
      )}
      {showCalendar && (
        <DateFilterSheet
          title="Ngày dự kiến"
          applyLabel="Chọn ngày"
          value={date}
          allowFuture
          onApply={day => {
            setDate(day);
            setShowCalendar(false);
          }}
          onClose={() => setShowCalendar(false)}
        />
      )}
      {deleting && (
        <ProfileSheet title="Xóa nhiệm vụ?" onClose={() => setDeleting(null)}>
          <Text style={styles.taskName}>{deleting.name}</Text>
          <ProfileButton title="Xóa nhiệm vụ" danger onPress={removeTask} />
          <ProfileButton title="Giữ lại" outline onPress={() => setDeleting(null)} />
        </ProfileSheet>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fieldLabel: { ...typography.caption, color: colors.textPrimary },
  dateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: sizes.control,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.control,
    backgroundColor: colors.background,
  },
  dateValue: { ...typography.cardTitle, color: colors.textPrimary, flex: 1 },
  noteField: { gap: 4 },
  formActions: { gap: 8 },
  taskRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  taskToggle: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: sizes.control,
  },
  taskInfo: { flex: 1, gap: 2, paddingVertical: 5 },
  taskName: { ...typography.cardTitle, color: colors.textPrimary },
  secondaryText: { ...typography.body, color: colors.textSecondary },
  deleteButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
