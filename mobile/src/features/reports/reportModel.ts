import type { Farm, FarmPlot } from '../farms/client';

const DAY = 86400000;
const ZONE = 7 * 3600000;
export type ReportRange = { start: string; end: string };
export type ReportInput = { farm: Farm; plot: FarmPlot; range: ReportRange };

// Shape of GET /farm/plots/{id}/report. `null` means the server does not record it.
export type ReportStat = { average: number; minimum: number; maximum: number };
export type ReportDay = {
  day: string;
  readings: number;
  temperature: ReportStat;
  humidity: ReportStat;
};
export type ReportAlert = {
  id: number;
  alert_type: string;
  severity: 'info' | 'warning' | 'high' | 'critical';
  title: string;
  status: 'open' | 'acknowledged' | 'resolved';
  generated_at: string;
};
export type ReportModelVersion = { model_version: string; model_sha256: string; analyses: number };
export type ServerReport = {
  farm: { id: string; name: string };
  plot: { id: string; name: string; area_ha: number | null };
  period: { from: string; to: string; utc_offset: string };
  generated_at: string;
  environment: {
    days: ReportDay[];
    total_readings: number;
    sources: { source: string; readings: number }[];
    devices: string[];
    latest_observed_at: string | null;
    leaf_wetness: null;
  };
  alerts: { total: number; unread: number; items: ReportAlert[] } | null;
  diagnoses: {
    scope: 'account';
    total: number;
    suspected: number;
    uncertain: number;
    no_sign: number;
    models: ReportModelVersion[];
  };
  forecast: null;
};
export type ReportData = ServerReport & { key: string; range: ReportRange };

export const reportMetrics = [
  { key: 'temperature', label: 'Nhiệt độ', unit: '°C', color: '#17a59c' },
  { key: 'humidity', label: 'Độ ẩm không khí', unit: '%', color: '#6688bd' },
] as const;
export type ReportMetric = (typeof reportMetrics)[number];

export const REPORT_PROVENANCE = 'Dữ liệu từ máy chủ AEGIS';
export const LEAF_WETNESS_NOTE = 'Chưa có dữ liệu độ ướt lá: thiết bị ESP32 không đo chỉ số này.';
export const FORECAST_NOTE = 'Chưa có dữ liệu: hệ thống chưa lưu dự báo nguy cơ.';
export const DIAGNOSIS_SCOPE_NOTE =
  'Số ảnh chẩn đoán tính cho cả tài khoản, chưa gắn với ruộng này.';

export const reportDay = (time = Date.now()) => new Date(time + ZONE).toISOString().slice(0, 10);
export const shiftReportDay = (day: string, offset: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + offset * DAY).toISOString().slice(0, 10);
export const reportDate = (day: string, short = false) =>
  `${day.slice(8, 10)}/${day.slice(5, 7)}${short ? '' : '/' + day.slice(0, 4)}`;
export const reportRangeLabel = (range: ReportRange) =>
  `${reportDate(range.start)} – ${reportDate(range.end)}`;
export function reportTimestamp(value: string) {
  const shifted = new Date(Date.parse(value) + ZONE).toISOString();
  return `${shifted.slice(11, 16)} · ${reportDate(shifted.slice(0, 10))}`;
}
export const reportNumber = (value: number | null) =>
  value === null ? '—' : new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value);
export const defaultReportRange = (now = Date.now()): ReportRange => ({
  start: shiftReportDay(reportDay(now), -3),
  end: reportDay(now),
});

export function parseReportDay(value: string): string | null {
  const text = value.trim();
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  const day = match ? `${match[3]}-${match[2]}-${match[1]}` : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith('0000')) return null;
  const time = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day ? day : null;
}
export function validateReportRange(range: ReportRange, now = Date.now()) {
  if (parseReportDay(range.start) !== range.start || parseReportDay(range.end) !== range.end)
    return 'Nhập ngày hợp lệ theo định dạng ngày/tháng/năm.';
  if (range.start > range.end) return 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.';
  if (range.end > reportDay(now)) return 'Ngày kết thúc không vượt quá hôm nay.';
  if (Date.parse(range.end) - Date.parse(range.start) >= 90 * DAY)
    return 'Mỗi báo cáo tối đa 90 ngày. Hãy rút ngắn khoảng ngày.';
  return '';
}
export const reportKey = (input: ReportInput) =>
  JSON.stringify([input.farm.id, input.plot.id, input.plot.name, input.range]);

/** Accept the server answer only when it is for the plot and period that were asked for. */
export function toReportData(report: ServerReport, input: ReportInput): ReportData {
  if (
    !Array.isArray(report?.environment?.days) ||
    !Array.isArray(report.environment.sources) ||
    !Array.isArray(report.diagnoses?.models) ||
    (report.alerts !== null && !Array.isArray(report.alerts?.items))
  )
    throw new Error('Dữ liệu báo cáo không hợp lệ.');
  if (
    report.plot?.id !== input.plot.id ||
    report.period?.from !== input.range.start ||
    report.period?.to !== input.range.end
  )
    throw new Error('Dữ liệu báo cáo không khớp ruộng hoặc kỳ đã chọn.');
  return { ...report, key: reportKey(input), range: { ...input.range } };
}

export const reportHasData = (report: ReportData) =>
  report.environment.total_readings > 0 ||
  (report.alerts?.total ?? 0) > 0 ||
  report.diagnoses.total > 0;

export function sampleReportPoints<T>(points: T[], limit = 7): T[] {
  if (limit < 2) return limit === 1 && points.length ? [points[points.length - 1]] : [];
  if (points.length <= limit) return points;
  return Array.from(
    { length: limit },
    (_, index) => points[Math.round((index * (points.length - 1)) / (limit - 1))],
  );
}
/** Whole-period figures: the average weighs each day by its readings. */
export function reportStats(days: ReportDay[], key: ReportMetric['key']) {
  const readings = days.reduce((sum, day) => sum + day.readings, 0);
  if (!readings) return null;
  return {
    average: days.reduce((sum, day) => sum + day[key].average * day.readings, 0) / readings,
    maximum: Math.max(...days.map(day => day[key].maximum)),
    minimum: Math.min(...days.map(day => day[key].minimum)),
    days: days.length,
  };
}
export function reportShortRange(range: ReportRange) {
  const sameYear = range.start.slice(0, 4) === range.end.slice(0, 4);
  const part = (day: string) =>
    sameYear ? reportDate(day, true) : `${reportDate(day, true)}/${day.slice(2, 4)}`;
  return `${part(range.start)} – ${part(range.end)}`;
}
export const reportRangeDays = (range: ReportRange) =>
  Math.round((Date.parse(range.end) - Date.parse(range.start)) / DAY) + 1;

const SOURCE_LABELS: Record<string, string> = {
  esp32_mqtt: 'Thiết bị gửi qua MQTT',
  esp32_http: 'Gửi qua API (HTTP)',
};
export const reportSourceLines = (report: ReportData) =>
  report.environment.sources.length
    ? report.environment.sources.map(
        item => `${SOURCE_LABELS[item.source] ?? item.source}: ${item.readings} số đo`,
      )
    : ['Chưa có số đo môi trường của ruộng trong kỳ.'];
/** Readers see only the product name for AEGIS models; other models keep their identifiers. */
function modelName({ model_version, model_sha256 }: ReportModelVersion) {
  if (/^aegis-yolo/i.test(model_version)) return 'AI nhận diện bệnh lúa AEGIS';
  return model_sha256 ? `${model_version} (mã ${model_sha256.slice(0, 12)})` : model_version;
}
export function reportModelLines(report: ReportData) {
  // Releases that share a name become one line.
  const photos = new Map<string, number>();
  for (const item of report.diagnoses.models) {
    const name = modelName(item);
    photos.set(name, (photos.get(name) ?? 0) + item.analyses);
  }
  return photos.size
    ? [...photos].map(([name, count]) => `${name}: ${count} ảnh`)
    : ['Chưa có ảnh được chẩn đoán trong kỳ nên không có phiên bản AI.'];
}
export const alertStatusLabel = (status: ReportAlert['status']) =>
  status === 'open' ? 'Chưa đọc' : status === 'resolved' ? 'Đã xử lý' : 'Đã đọc';
export const alertSummary = (report: ReportData) =>
  report.alerts
    ? `${report.alerts.total} cảnh báo · ${report.alerts.unread} chưa đọc`
    : 'Chưa có dữ liệu cảnh báo.';
export function reportConclusion(report: ReportData) {
  if (report.alerts?.unread)
    return `Còn ${report.alerts.unread} cảnh báo chưa đọc của ruộng trong kỳ. Hãy mở thông báo và kiểm tra ruộng.`;
  if (!report.environment.total_readings)
    return 'Chưa có số đo của ruộng trong kỳ nên chưa thể nhận xét điều kiện môi trường.';
  return 'Tiếp tục theo dõi điều kiện ruộng và quan sát lá định kỳ.';
}
