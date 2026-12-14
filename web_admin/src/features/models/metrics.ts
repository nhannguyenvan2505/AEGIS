import { parseJson } from '../../core/utils/format';

/** Nhãn tiếng Việt cho các chỉ số đã ghi trong sổ đăng ký; khoá lạ giữ nguyên tên. */
const LABELS: Record<string, string> = {
  split: 'Đo trên tập',
  map50: 'mAP50',
  map50_95: 'mAP50-95',
  v4_alone_map50: 'mAP50 khi chỉ dùng V4',
  rice_images: 'Số ảnh lúa',
  rice_accepted: 'Ảnh lúa được nhận',
  non_rice_images: 'Số ảnh không phải lúa',
  non_rice_accepted: 'Ảnh không phải lúa bị nhận nhầm',
  source: 'Nguồn số liệu',
  limits: 'Giới hạn đã biết',
};
const RATIOS = ['map50', 'map50_95', 'v4_alone_map50'];
/** Thứ tự đọc: đo trên gì, kết quả, rồi nguồn và giới hạn (MySQL tự xếp lại khoá JSON). Khoá lạ đứng cuối. */
const ORDER = Object.keys(LABELS);
const rank = (key: string) => (ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length);

export const TYPE_LABEL: Record<string, string> = {
  yolo_detection: 'Nhận diện bệnh',
  rice_gatekeeper: 'Nhận diện lúa (gate)',
  risk_prediction: 'Dự báo rủi ro',
};

export function metricRows(value: unknown): { key: string; label: string; text: string }[] {
  const data = typeof value === 'string' ? parseJson<unknown>(value) : value;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  return Object.entries(data as Record<string, unknown>).sort(([a], [b]) => rank(a) - rank(b)).map(([key, raw]) => ({
    key,
    label: LABELS[key] ?? key,
    text: RATIOS.includes(key) && typeof raw === 'number'
      ? `${(raw * 100).toFixed(1)}%`
      : typeof raw === 'object' ? JSON.stringify(raw) : String(raw),
  }));
}
