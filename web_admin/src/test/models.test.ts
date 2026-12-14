import { describe, expect, it } from 'vitest';
import { metricRows } from '../features/models/metrics';

describe('chỉ số mô hình', () => {
  it('đổi tỉ lệ ra phần trăm, giữ nguyên số đếm và khoá lạ', () => {
    const rows = metricRows('{"map50":0.771,"rice_accepted":1159,"moi":"x"}');
    expect(rows.map((r) => [r.label, r.text])).toEqual([['mAP50', '77.1%'], ['Ảnh lúa được nhận', '1159'], ['moi', 'x']]);
  });
  it('xếp theo thứ tự đọc dù dữ liệu đến theo thứ tự khác', () => {
    expect(metricRows({ limits: 'l', moi: 1, map50: 0.5, split: 's' }).map((r) => r.key)).toEqual(['split', 'map50', 'limits', 'moi']);
  });
  it('trống hoặc không phải đối tượng thì không có dòng nào', () => {
    for (const value of [null, undefined, 'hỏng', '[1]']) expect(metricRows(value)).toEqual([]);
  });
});
