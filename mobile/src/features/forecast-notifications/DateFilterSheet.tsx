import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '../../components/Design';
import { colors } from '../../constants/theme';
import { s } from '../../styles/generated/styles';
import { ProfileButton, ProfileSheet } from '../profile/components/ProfileUI';
import { dayLabel, monthCells, startOfDay, weekdayLabels } from './dateFilter';

/** Defaults to the past-only date filter. Tasks also allow future calendar dates. */
export function DateFilterSheet({
  value,
  onApply,
  onClear,
  onClose,
  title = 'Lọc thông báo theo ngày',
  pickingDate = false,
}: {
  pickingDate?: boolean;
  title?: string;
  value: Date | null;
  onApply: (day: Date) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const today = startOfDay(new Date());
  const [selected, setSelected] = useState(value ?? today);
  const [month, setMonth] = useState(new Date(selected.getFullYear(), selected.getMonth(), 1));
  // Alerts cannot be dated in the future.
  const isLatestMonth =
    !pickingDate &&
    month.getFullYear() === today.getFullYear() &&
    month.getMonth() === today.getMonth();

  function moveMonth(step: number) {
    setMonth(new Date(month.getFullYear(), month.getMonth() + step, 1));
  }

  return (
    <ProfileSheet title={title} onClose={onClose}>
      <View style={s.noticeMonthRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tháng trước"
          onPress={() => moveMonth(-1)}
          style={s.noticeMonthButton}
        >
          <Icon name="chevron-left" size={20} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.noticeMonthTitle}>
          Tháng {month.getMonth() + 1}/{month.getFullYear()}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tháng sau"
          accessibilityState={{ disabled: isLatestMonth }}
          disabled={isLatestMonth}
          onPress={() => moveMonth(1)}
          style={[s.noticeMonthButton, isLatestMonth && s.noticeDayDisabled]}
        >
          <Icon name="chevron-right" size={20} color={colors.textPrimary} />
        </Pressable>
      </View>
      <View style={s.noticeCalendar}>
        {weekdayLabels.map(label => (
          <View key={label} style={s.noticeDayCell}>
            <Text style={s.noticeWeekday}>{label}</Text>
          </View>
        ))}
        {monthCells(month).map((day, index) => {
          if (!day) return <View key={`empty-${index}`} style={s.noticeDayCell} />;
          const future = !pickingDate && day > today;
          const active = day.getTime() === selected.getTime();
          return (
            <View key={day.getTime()} style={s.noticeDayCell}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Ngày ${dayLabel(day)}`}
                accessibilityState={{ selected: active, disabled: future }}
                disabled={future}
                onPress={() => setSelected(day)}
                style={[s.noticeDay, active && s.noticeDaySelected, future && s.noticeDayDisabled]}
              >
                <Text style={[s.noticeDayText, active && s.noticeDayTextSelected]}>
                  {day.getDate()}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
      <ProfileButton
        title={`${pickingDate ? 'Chọn' : 'Lọc'} ngày ${dayLabel(selected)}`}
        onPress={() => onApply(selected)}
      />
      <ProfileButton
        title={pickingDate ? 'Hôm nay' : value ? 'Bỏ lọc' : 'Đóng'}
        outline
        onPress={pickingDate ? () => onApply(today) : value ? onClear : onClose}
      />
    </ProfileSheet>
  );
}
