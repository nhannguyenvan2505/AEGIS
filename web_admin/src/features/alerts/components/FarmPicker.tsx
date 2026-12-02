import { useQueries, useQuery } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import { api, type Paged } from '../../../core/api/client';
import type { Farm } from '../../farms/types';

/** Chọn nhiều nông trại: tìm theo tên/địa chỉ, tích chọn; các nông trại đã chọn hiện thành chip và bỏ chọn được. */
export function FarmPicker({ value, onChange }: { value: string[]; onChange(ids: string[]): void }) {
  const [text, setText] = useState('');
  const q = useDeferredValue(text.trim());
  const [names, setNames] = useState<Record<string, string>>({});
  const found = useQuery({
    queryKey: ['farms', 'picker-search', q],
    queryFn: ({ signal }) => api<Paged<Farm>>('/farms', { params: { q, page_size: 30 }, signal }),
  });
  // Tên của các nông trại đã chọn từ trước (ví dụ khi sửa từ đợt gửi cũ) mà chưa có trong kết quả tìm.
  const missing = value.filter((id) => !names[id] && !found.data?.items.some((f) => f.id === id));
  const loaded = useQueries({ queries: missing.map((id) => ({ queryKey: ['farms', 'detail', id], queryFn: ({ signal }: { signal: AbortSignal }) => api<{ farm: Farm }>(`/farms/${id}`, { signal }) })) });
  const labelOf = (id: string) => {
    const f = found.data?.items.find((x) => x.id === id);
    if (f) return f.name;
    const i = missing.indexOf(id);
    return names[id] ?? loaded[i]?.data?.farm.name ?? `Nông trại …${id.slice(-6)}`;
  };
  const toggle = (farm: Farm) => {
    setNames((n) => ({ ...n, [farm.id]: farm.name }));
    onChange(value.includes(farm.id) ? value.filter((id) => id !== farm.id) : [...value, farm.id]);
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <label className="field" htmlFor="fp-search">Tìm nông trại
        <input id="fp-search" value={text} placeholder="Tên hoặc địa chỉ" autoComplete="off" onChange={(e) => setText(e.target.value)} />
      </label>
      {value.length > 0 && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }} aria-label="Nông trại đã chọn">
          {value.map((id) => <button type="button" key={id} className="btn secondary small" onClick={() => onChange(value.filter((x) => x !== id))}>{labelOf(id)} ✕</button>)}
        </div>
      )}
      <div style={{ maxHeight: 180, overflow: 'auto', border: '1px solid #e0e7e3', borderRadius: 8, padding: 8 }}>
        {found.isLoading && <span className="small muted">Đang tìm…</span>}
        {found.isError && <span className="small">Không tải được danh sách nông trại.</span>}
        {found.isSuccess && found.data.items.length === 0 && <span className="small muted">Không có nông trại nào khớp.</span>}
        {found.data?.items.map((f) => (
          <label key={f.id} className="field check" style={{ display: 'flex', gap: 8 }}>
            <input type="checkbox" checked={value.includes(f.id)} onChange={() => toggle(f)} />
            <span>{f.name} <span className="small muted">· {f.owner_name ?? f.owner_email}</span></span>
          </label>
        ))}
        {found.data && found.data.total > found.data.items.length && <div className="small muted">Còn {found.data.total - found.data.items.length} kết quả nữa — gõ thêm để lọc.</div>}
      </div>
    </div>
  );
}
