import { RANGES } from './types';

/** Chọn khoảng thời gian xem (số giờ gần nhất). */
export function RangeSwitch({ value, onChange }: { value: number; onChange(hours: number): void }) {
  return (
    <div className="seg-tabs" role="group" aria-label="Khoảng thời gian">
      {RANGES.map((r) => {
        const active = value === r.hours;
        return (
          <button key={r.hours} type="button" className={`seg-tab${active ? ' active' : ''}`} aria-pressed={active} onClick={() => onChange(r.hours)}>
            {active && <span aria-hidden="true">✓ </span>}
            {r.label}
          </button>
        );
      })}
    </div>
  );
}
