import { isSimulatedMeasure, SimulatedTag } from '../../../shared/status/Badges';
import { formatValue,latestValue, MEASURE_META, sensorType } from '../sensorMeta';
import type { Device } from '../types';

/** Số đo mới nhất theo đúng loại cảm biến, kèm thanh vị trí trên thang cố định của thông số đó. */
export function Reading({ device }: { device: Device }) {
  const measures = sensorType(device.sensor_type)?.measures ?? [];
  const present = measures.map((m) => ({ m, value: latestValue(device, m) })).filter((x): x is { m: typeof x.m; value: number } => x.value !== null);
  if (present.length === 0) {
    return (
      <span className="row" style={{ gap: 6 }}>
        <span className="muted small">Chưa có số đo</span>
        {(device.is_simulated || measures.some(isSimulatedMeasure)) && <SimulatedTag />}
      </span>
    );
  }
  return (
    <div className="reading">
      {present.map(({ m, value }) => {
        const { label, min, max, color } = MEASURE_META[m];
        const percent = Math.min(Math.max((value - min) / (max - min), 0), 1) * 100;
        return (
          <div key={m} className="reading-row" title={`${label}: ${formatValue(value, m)} (thang ${min}–${max})`}>
            <strong>{formatValue(value, m)}</strong>
            <span className="meter" aria-hidden="true"><span style={{ width: `${percent}%`, background: color }} /></span>
            {isSimulatedMeasure(m) && <SimulatedTag />}
          </div>
        );
      })}
    </div>
  );
}
