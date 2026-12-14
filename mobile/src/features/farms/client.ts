import { request } from '../../services/api';

export type FarmValues = { name: string; address: string; manager: string; notes: string };
export type Farm = FarmValues & {
  id: string;
  version: number;
  plot_count: number;
  area_ha: number;
  plots_without_area: number;
};
export type FarmPlot = {
  id: string;
  farm_id: string;
  name: string;
  location_text: string;
  area_ha: number | null;
  // 'inactive' plots keep their history but take no new season.
  status?: 'active' | 'inactive';
};
// The season API has no variety; it comes from the cultivation profile. Demo seasons carry it inline.
export type FarmSeason = {
  id: string;
  plot_id: string;
  name: string;
  start_date: string;
  end_date: string | null;
  status?: 'planned' | 'active' | 'completed' | 'cancelled';
  actual_end_date?: string | null;
  rice_variety?: string;
};
export const SEASON_NAMES = [
  'Vụ Đông Xuân (Vụ Chiêm Xuân)',
  'Vụ Hè Thu',
  'Vụ Mùa',
  'Vụ Thu Đông (Vụ 3 / Vụ Lúa chạy lũ)',
  'Vụ Xuân Hè',
  'Vụ Lúa Tôm (Lúa mùa ven biển)',
];
/** A plot accepts a new season only once every earlier one has been ended. */
export const isOpenSeason = (season: Pick<FarmSeason, 'status'>) =>
  season.status !== 'completed' && season.status !== 'cancelled';
export type PlotValues = { name: string; location_text: string; area_ha: number | null };
export type SeasonValues = { name: string; start_date: string; end_date?: string };
type Page<T> = { items: T[]; pagination: { page: number; has_next: boolean } };

async function all<T>(path: string, token: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const result = await request<Page<T>>(
      `${path}?page=${page}&page_size=100`,
      {},
      token,
      15000,
      'Tải dữ liệu quá lâu. Vui lòng thử lại.',
    );
    if (result.pagination.page !== page || !Array.isArray(result.items))
      throw new Error('Dữ liệu phân trang không hợp lệ.');
    items.push(...result.items);
    if (!result.pagination.has_next) return items;
  }
}
const id = encodeURIComponent;
export type PersonalTask = { id: string; description: string; due_date: string; done: boolean };
export type TaskFilter = 'all' | 'open' | 'done' | 'late';

export function taskDay(day: Date) {
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()]
    .map(value => String(value).padStart(2, '0'))
    .join('-');
}

export function filterTasks(
  items: PersonalTask[],
  status: TaskFilter,
  from: Date | null,
  to: Date | null,
  today: Date,
) {
  const start = from && taskDay(from);
  const end = to && taskDay(to);
  const now = taskDay(today);
  const result = items.filter(task => {
    if ((start && task.due_date < start) || (end && task.due_date > end)) return false;
    if (status === 'late') return !task.done && task.due_date < now;
    return status === 'all' || task.done === (status === 'done');
  });
  return status === 'done' ? result.sort((a, b) => b.due_date.localeCompare(a.due_date)) : result;
}

export const tasks = {
  list: (token: string) => all<PersonalTask>('/farm/tasks', token),
  create: (token: string, description: string, day: Date) => {
    // Keep the calendar date selected on the phone, even near UTC midnight.
    const due_date = taskDay(day);
    return request<{ item: PersonalTask }>(
      '/farm/tasks',
      { method: 'POST', body: JSON.stringify({ description, due_date }) },
      token,
      15000,
      'Chưa rõ nhiệm vụ đã được lưu chưa. Hãy tải lại danh sách trước khi thử lại.',
    );
  },
  edit: (token: string, taskId: string, description: string, day: Date) =>
    request<{ item: PersonalTask }>(
      `/farm/tasks/${id(taskId)}`,
      { method: 'PUT', body: JSON.stringify({ description, due_date: taskDay(day) }) },
      token,
      15000,
      'Chưa xác nhận thay đổi. Hãy tải lại danh sách.',
    ),
  remove: (token: string, taskId: string) =>
    request<void>(
      `/farm/tasks/${id(taskId)}`,
      { method: 'DELETE' },
      token,
      15000,
      'Chưa xác nhận xóa. Hãy tải lại danh sách.',
    ),
  setDone: (token: string, taskId: string, done: boolean) =>
    request<{ item: PersonalTask }>(
      `/farm/tasks/${id(taskId)}`,
      { method: 'PATCH', body: JSON.stringify({ done }) },
      token,
      15000,
      'Chưa nhận được phản hồi. Hãy tải lại danh sách.',
    ),
};

export const farmClient = {
  farms: (token: string) => all<Farm>('/farm/farms', token),
  plots: (token: string, farmId: string) => all<FarmPlot>(`/farm/farms/${id(farmId)}/plots`, token),
  seasons: (token: string, plotId: string) =>
    all<FarmSeason>(`/farm/plots/${id(plotId)}/seasons`, token),
  save: (token: string, values: FarmValues, farm?: Farm) =>
    request<{ item: Farm }>(
      farm ? `/farm/farms/${id(farm.id)}` : '/farm/farms',
      {
        method: farm ? 'PUT' : 'POST',
        body: JSON.stringify({ ...values, ...(farm ? { version: farm.version } : {}) }),
      },
      token,
    ),
  remove: (token: string, farm: Farm) =>
    request(
      `/farm/farms/${id(farm.id)}`,
      { method: 'DELETE', body: JSON.stringify({ version: farm.version }) },
      token,
    ),
  createPlot: (token: string, farmId: string, values: PlotValues) =>
    request<{ item: FarmPlot }>(
      `/farm/farms/${id(farmId)}/plots`,
      { method: 'POST', body: JSON.stringify(values) },
      token,
    ),
  savePlot: (token: string, plotId: string, values: PlotValues) =>
    request<{ item: Partial<FarmPlot> & Pick<FarmPlot, 'id' | 'name' | 'location_text'> }>(
      `/farm/plots/${id(plotId)}`,
      { method: 'PUT', body: JSON.stringify(values) },
      token,
    ),
  setPlotActive: (token: string, plotId: string, active: boolean) =>
    request<{ item: FarmPlot }>(
      `/farm/plots/${id(plotId)}/${active ? 'activate' : 'deactivate'}`,
      { method: 'POST', body: JSON.stringify({}) },
      token,
    ),
  removePlot: (token: string, plotId: string) =>
    request(`/farm/plots/${id(plotId)}`, { method: 'DELETE', body: JSON.stringify({}) }, token),
  riceVariety: async (token: string, seasonId: string): Promise<string | null> => {
    const { item } = await request<{
      item: { season_id: string; profile: { rice_variety?: unknown } } | null;
    }>(`/farm/seasons/${id(seasonId)}/cultivation-profile`, {}, token);
    const variety = item && item.season_id === seasonId ? item.profile?.rice_variety : null;
    return typeof variety === 'string' && variety.trim() ? variety.trim() : null;
  },
  updateSeason: (token: string, seasonId: string, values: SeasonValues) =>
    request<{ item: FarmSeason }>(
      `/farm/seasons/${id(seasonId)}`,
      { method: 'PUT', body: JSON.stringify(values) },
      token,
    ),
  endSeason: (token: string, seasonId: string) =>
    request<{ item: FarmSeason }>(
      `/farm/seasons/${id(seasonId)}/end`,
      { method: 'POST', body: JSON.stringify({}) },
      token,
    ),
  removeSeason: (token: string, seasonId: string) =>
    request(`/farm/seasons/${id(seasonId)}`, { method: 'DELETE', body: JSON.stringify({}) }, token),
  createSeason: (token: string, plotId: string, values: SeasonValues) =>
    request<{ item: FarmSeason }>(
      `/farm/plots/${id(plotId)}/seasons`,
      { method: 'POST', body: JSON.stringify(values) },
      token,
    ),
};

export function searchText(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLocaleLowerCase('vi-VN')
    .trim();
}

export function validDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const day = new Date(value + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}
