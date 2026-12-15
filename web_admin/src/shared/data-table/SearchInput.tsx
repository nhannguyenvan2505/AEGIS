import { useEffect, useRef, useState } from 'react';

/**
 * Ô tìm kiếm cho bộ lọc lưu trên URL.
 *
 * Chữ đang gõ nằm trong state riêng của ô. Nếu ô đọc thẳng từ URL và ghi URL sau mỗi phím thì
 * bộ gõ tiếng Việt (Telex, VNI) bị ngắt giữa chừng: chữ đang gõ dở bị đặt lại nên không thêm được dấu.
 * Vì vậy giá trị chỉ được đẩy ra bộ lọc sau một khoảng nghỉ, và không đẩy khi bộ gõ còn đang ghép chữ.
 */
export function SearchInput({
  value,
  onChange,
  placeholder,
  delay = 300,
}: {
  value: string;
  onChange(value: string): void;
  placeholder?: string;
  delay?: number;
}) {
  const [text, setText] = useState(value);
  const composing = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  // Giá trị cuối cùng đã đẩy ra ngoài, để phân biệt URL phản hồi lại với URL bị đổi từ nơi khác.
  const sent = useRef(value);
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => {
    if (composing.current || value === sent.current) return;
    sent.current = value;
    setText(value);
  }, [value]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function push(next: string) {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      sent.current = next;
      latest.current(next);
    }, delay);
  }

  return (
    <input
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        if (!composing.current) push(e.target.value);
      }}
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={(e) => {
        composing.current = false;
        setText(e.currentTarget.value);
        push(e.currentTarget.value);
      }}
    />
  );
}
