// Calendar helpers for the notification date filter. All days are in the phone's time zone.

export const weekdayLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

export function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The day as `from` (inclusive) and `to` (exclusive) instants for the API. */
export function dayRange(day: Date) {
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  return { from: startOfDay(day).toISOString(), to: next.toISOString() };
}

/** Cells of a Monday-first month grid; `null` pads the first and last week. */
export function monthCells(month: Date): (Date | null)[] {
  const year = month.getFullYear();
  const index = month.getMonth();
  const lead = (new Date(year, index, 1).getDay() + 6) % 7;
  const count = new Date(year, index + 1, 0).getDate();
  const cells: (Date | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= count; day++) cells.push(new Date(year, index, day));
  while (cells.length % 7) cells.push(null);
  return cells;
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

export function dayLabel(day: Date) {
  return `${twoDigits(day.getDate())}/${twoDigits(day.getMonth() + 1)}/${day.getFullYear()}`;
}

/** Section heading for a list entry, by day in the phone's time zone. */
export function groupLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Hôm nay';
  if (date.toDateString() === yesterday.toDateString()) return 'Hôm qua';
  const label = dayLabel(date);
  return date.getFullYear() === today.getFullYear() ? label.slice(0, 5) : label;
}
