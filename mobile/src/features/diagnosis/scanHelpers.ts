import type { Analysis } from '../../types/domain';

// Literal values from constants/theme.ts: scripts/scan.test.mjs loads this file on its own.
export const scanColors = {
  text: '#111827',
  muted: '#4b5563',
  green: '#0b7a54',
  light: '#eaf6ef',
  background: '#f6f7f5',
};
const diseases: Record<string, string> = {
  rice_blast: 'Đạo ôn lá',
  brown_spot: 'Đốm nâu',
  sheath_blight: 'Khô vằn',
};
export const diseaseName = (label: string) => diseases[label] ?? label.replace(/_/g, ' ');
export function scanDate(value: string, timeOnly = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Chưa có thời gian';
  return timeOnly
    ? date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    : `${date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}, ${date.toLocaleDateString('vi-VN')}`;
}
type DetectionGroup = { name: string; confidence: number; count: number; lowLabel?: string };

export function summarizeDetections(result: Analysis) {
  const grouped = new Map<string, DetectionGroup>();
  for (const detection of result.detections) {
    const previous = grouped.get(detection.disease);
    // The label belongs to the box whose confidence the card shows: the strongest one.
    const strongest = !previous || detection.confidence > previous.confidence;
    const lowLabel = !strongest
      ? previous.lowLabel
      : detection.confidence_level === 'low'
        ? detection.confidence_label
        : undefined;
    grouped.set(detection.disease, {
      name: diseaseName(detection.disease),
      confidence: Math.max(previous?.confidence ?? 0, detection.confidence),
      count: (previous?.count ?? 0) + 1,
      ...(lowLabel ? { lowLabel } : {}),
    });
  }
  return [...grouped.values()].sort((a, b) => b.confidence - a.confidence);
}
const CONFIRMED_NAMES: Record<string, string> = {
  healthy: 'Lá không có bệnh',
  other: 'Bệnh khác, ngoài ba bệnh hệ thống nhận diện',
};
export function confirmedName(label: string) {
  return CONFIRMED_NAMES[label] ?? diseaseName(label);
}

export function resultSummary(result: Analysis) {
  const groups = summarizeDetections(result);
  if (groups.length)
    return {
      groups,
      needsCheck: false,
      title: `Có dấu hiệu giống ${groups[0].name.toLocaleLowerCase('vi-VN')}`,
      body: `AI nhận diện ${result.detections.length} vùng có dấu hiệu bệnh trong ảnh. Cần đối chiếu thêm với tình trạng thực tế của cây.`,
    };
  if (result.diagnosis?.status === 'uncertain_lesion')
    return {
      groups,
      needsCheck: true,
      title: 'Có dấu hiệu bất thường, cần kiểm tra thêm',
      body:
        result.diagnosis.message ||
        'AI thấy dấu hiệu bất thường nhưng chưa đủ tin cậy để kết luận bệnh. Hãy chụp lại cận cảnh hoặc kiểm tra thực địa.',
    };
  if (result.diagnosis?.status === 'healthy')
    return {
      groups,
      needsCheck: false,
      title: 'Chưa phát hiện dấu hiệu bệnh',
      body: 'AI chưa nhận diện được đối tượng bệnh trong ảnh này. Kết quả không xác nhận cây khỏe; hãy chụp lại nếu dấu hiệu vẫn còn.',
    };
  // Saved analyses do not keep `diagnosis`, so an uncertain scan cannot be told apart from a clear one.
  return {
    groups,
    needsCheck: false,
    title: 'Chưa có kết luận bệnh',
    body: 'Không có vùng bệnh nào đạt ngưỡng tin cậy. Kết quả không xác nhận cây khỏe; hãy chụp lại cận cảnh nếu thấy dấu hiệu bất thường.',
  };
}
export const MAX_SHOTS = 3;

/**
 * Several photos of one leaf, read together: a disease seen in any photo is reported, with the
 * number of photos that saw it.
 */
export function combineShots(shots: Analysis[]) {
  const total = shots.length;
  // A confirmed photo outranks what the AI saw in the others.
  const confirmed = shots.find(shot => shot.confirmed)?.confirmed;
  if (confirmed)
    return {
      title: `Quản trị viên đã xác nhận: ${confirmedName(confirmed.label)}`,
      body: `Một trong ${total} ảnh trùng với ảnh đã được xác nhận.`,
    };
  const seen = new Map<string, { name: string; photos: number; confidence: number }>();
  for (const shot of shots)
    for (const group of summarizeDetections(shot)) {
      const previous = seen.get(group.name);
      seen.set(group.name, {
        name: group.name,
        photos: (previous?.photos ?? 0) + 1,
        confidence: Math.max(previous?.confidence ?? 0, group.confidence),
      });
    }
  const found = [...seen.values()].sort(
    (a, b) => b.photos - a.photos || b.confidence - a.confidence,
  );
  if (found.length)
    return {
      title: `Có dấu hiệu giống ${found.map(item => item.name.toLocaleLowerCase('vi-VN')).join(', ')}`,
      body: found.map(item => `${item.name}: thấy ở ${item.photos}/${total} ảnh.`).join(' '),
    };
  if (shots.some(shot => shot.diagnosis?.status === 'uncertain_lesion'))
    return {
      title: 'Có dấu hiệu bất thường, cần kiểm tra thêm',
      body: `Đã xem ${total} ảnh nhưng chưa đủ tin cậy để kết luận bệnh.`,
    };
  return {
    title: 'Chưa phát hiện dấu hiệu bệnh',
    body: `Không thấy vùng bệnh trong ${total} ảnh. Kết quả không xác nhận cây khỏe.`,
  };
}
export function validateScanImage(image: {
  width: number;
  height: number;
  fileSize?: number;
  mimeType?: string | null;
  type?: string | null;
}) {
  if (image.type && image.type !== 'image') return 'Chỉ chọn ảnh JPEG, PNG hoặc WebP tĩnh.';
  if (image.fileSize && image.fileSize > 8 * 1024 * 1024)
    return 'Ảnh tối đa 8 MiB. Hãy chọn ảnh có dung lượng nhỏ hơn.';
  if (
    !Number.isFinite(image.width) ||
    !Number.isFinite(image.height) ||
    image.width < 32 ||
    image.height < 32 ||
    image.width * image.height > 16000000
  )
    return 'Ảnh cần ít nhất 32px mỗi chiều và tối đa 16 triệu pixel.';
  if (image.mimeType && !['image/jpeg', 'image/png', 'image/webp'].includes(image.mimeType))
    return 'Chỉ nhận ảnh JPEG, PNG hoặc WebP tĩnh.';
  return '';
}
export function analysisImageSource(id: string, token: string) {
  const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  return base
    ? {
        uri: `${base}/disease/analyses/${encodeURIComponent(id)}/image`,
        headers: { Authorization: `Bearer ${token}` },
      }
    : undefined;
}
