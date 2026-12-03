import { RANGES } from './types';

/** Chọn khoảng thời gian xem (số giờ gần nhất). */
export function RangeSwitch({ value, onChange }: { value: number; onChange(hours: number): void }) {
  return (
    <div className="row" role="group" aria-label="Khoảng thời gian" style={{ gap: 6 }}>
      {RANGES.map((r) => (
        <button key={r.hours} type="button" className={`btn small ${value === r.hours ? '' : 'secondary'}`} aria-pressed={value === r.hours} onClick={() => onChange(r.hours)}>{r.label}</button>
      ))}
    </div>
  );
}
