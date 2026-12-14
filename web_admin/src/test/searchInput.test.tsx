import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchInput } from '../shared/data-table/SearchInput';

// Mô phỏng một bộ lọc lưu trên URL: giá trị đi qua `onChange` rồi mới quay lại ô nhập.
function Harness({ log }: { log: string[] }) {
  const [url, setUrl] = useState('');
  return (
    <>
      <SearchInput placeholder="Tìm" value={url} onChange={(v) => { log.push(v); setUrl(v); }} />
      <button onClick={() => setUrl('')}>xóa</button>
    </>
  );
}

describe('SearchInput', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('giữ nguyên chữ có dấu đang gõ dở và chỉ ghi bộ lọc khi bộ gõ kết thúc', () => {
    const log: string[] = [];
    render(<Harness log={log} />);
    const box = screen.getByPlaceholderText('Tìm') as HTMLInputElement;

    // Telex gõ "nông": ô nhận các chữ ghép dở dang trước khi ra chữ cuối.
    fireEvent.compositionStart(box);
    for (const partial of ['n', 'nô', 'nôn', 'nông']) fireEvent.change(box, { target: { value: partial } });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(box.value).toBe('nông');
    expect(log).toEqual([]);

    fireEvent.compositionEnd(box, { target: { value: 'nông' } });
    act(() => { vi.advanceTimersByTime(300); });
    expect(log).toEqual(['nông']);
    expect(box.value).toBe('nông');
  });

  it('gõ thường (không qua bộ gõ) chỉ ghi một lần sau khi ngừng gõ', () => {
    const log: string[] = [];
    render(<Harness log={log} />);
    const box = screen.getByPlaceholderText('Tìm') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'a' } });
    fireEvent.change(box, { target: { value: 'ab' } });
    act(() => { vi.advanceTimersByTime(300); });
    expect(log).toEqual(['ab']);
  });

  it('theo giá trị mới khi bộ lọc bị đổi từ nơi khác', () => {
    const log: string[] = [];
    render(<Harness log={log} />);
    const box = screen.getByPlaceholderText('Tìm') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'ruộng' } });
    act(() => { vi.advanceTimersByTime(300); });
    expect(box.value).toBe('ruộng');
    fireEvent.click(screen.getByText('xóa'));
    expect(box.value).toBe('');
  });
});
