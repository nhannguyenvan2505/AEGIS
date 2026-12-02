const DAY = 86400000;

export type SeasonProgress = {
  state: 'upcoming' | 'active' | 'ended' | 'unknown';
  label: string;
  /** 0..1, or null when the season has no end date and its length is unknown. */
  ratio: number | null;
};

const parse = (day: string | null | undefined) => {
  const time = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day + 'T00:00:00Z') : NaN;
  return Number.isFinite(time) ? time : null;
};

/** `today` and the season dates are local calendar days in YYYY-MM-DD form. Both end days count. */
export function seasonProgress(
  season: {
    start_date: string;
    end_date: string | null;
    status?: string;
    actual_end_date?: string | null;
  },
  today: string,
): SeasonProgress {
  if (season.status === 'cancelled') return { state: 'ended', label: 'Đã hủy', ratio: null };
  if (season.status === 'completed') {
    const from = parse(season.start_date);
    const to = parse(season.actual_end_date);
    const days = from !== null && to !== null ? Math.round((to - from) / DAY) + 1 : null;
    return {
      state: 'ended',
      label: days === null ? 'Đã kết thúc' : `Đã kết thúc · ${days} ngày`,
      ratio: 1,
    };
  }
  const start = parse(season.start_date);
  const now = parse(today);
  if (start === null || now === null)
    return { state: 'unknown', label: 'Chưa có ngày bắt đầu', ratio: null };
  const parsedEnd = parse(season.end_date);
  const end = parsedEnd !== null && parsedEnd >= start ? parsedEnd : null;
  const total = end === null ? null : Math.round((end - start) / DAY) + 1;
  if (now < start)
    return {
      state: 'upcoming',
      label: `Sắp bắt đầu · còn ${Math.round((start - now) / DAY)} ngày`,
      ratio: total === null ? null : 0,
    };
  // The server keeps a season open until the farmer ends it, even past the planned date.
  if (end !== null && now > end && season.status)
    return { state: 'active', label: 'Quá ngày dự kiến · Chưa kết thúc', ratio: 1 };
  if (end !== null && now > end)
    return { state: 'ended', label: `Đã kết thúc · ${total} ngày`, ratio: 1 };
  const day = Math.round((now - start) / DAY) + 1;
  return {
    state: 'active',
    label: `Đang canh tác · Ngày ${day}${total === null ? '' : `/${total}`}`,
    ratio: total === null ? null : day / total,
  };
}

export const localToday = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

export const displayDay = (day: string) =>
  parse(day) === null ? day : `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
