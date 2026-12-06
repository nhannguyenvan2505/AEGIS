import { Icon } from '../../../shared/ui/Icon';
import { MEASURE_META, SENSOR_TYPES, sensorType } from '../sensorMeta';
import type { Device } from '../types';

const STATES = [
  { value: '', label: 'Tất cả', tone: 'all' },
  { value: 'online', label: 'Trực tuyến', tone: 'ok' },
  { value: 'offline', label: 'Mất kết nối', tone: 'bad' },
  { value: 'unassigned', label: 'Chưa gán ruộng', tone: 'idle' },
  { value: 'alert', label: 'Đang cảnh báo', tone: 'warn' },
];

/** Thanh trạng thái và đúng một thẻ cho mỗi loại cảm biến: số thẻ không tăng theo số thiết bị. */
export function DeviceSummary({ devices, alerting, status, type, onStatus, onType }: {
  devices: Device[]; alerting: (d: Device) => boolean; status: string; type: string;
  onStatus: (value: string) => void; onType: (value: string) => void;
}) {
  const count = (value: string) =>
    value === '' ? devices.length : value === 'alert' ? devices.filter(alerting).length : devices.filter((d) => d.connection_status === value).length;
  return (
    <>
      <div className="status-strip" role="group" aria-label="Lọc theo trạng thái">
        {STATES.map((s) => (
          <button key={s.value} type="button" className={`status-item ${s.tone}`} aria-pressed={status === s.value} onClick={() => onStatus(s.value)}>
            <span className="status-count">{count(s.value)}</span>
            <span className="status-label"><span className="dot" aria-hidden="true" />{s.label}</span>
          </button>
        ))}
      </div>
      <div className="type-grid" role="group" aria-label="Lọc theo loại cảm biến">
        {SENSOR_TYPES.filter((t) => t.value !== 'air_climate').map((t) => {
          const measure = t.measures[0];
          const own = devices.filter((d) => d.sensor_type === t.value || Boolean(sensorType(d.sensor_type)?.measures.includes(measure)));
          const online = own.filter((d) => d.connection_status === 'online').length;
          const offline = own.filter((d) => d.connection_status === 'offline').length;
          const unassigned = own.length - online - offline;
          return (
            <button key={t.value} type="button" className="type-card" aria-pressed={type === t.value} onClick={() => onType(type === t.value ? '' : t.value)}>
              <span className="type-head"><span className="type-icon" style={{ color: MEASURE_META[measure].color }}><Icon name={t.icon} /></span>{t.label}</span>
              <span className="type-counts">
                <span className="on"><strong>{online}</strong> On</span>
                <span className="off"><strong>{offline}</strong> Off</span>
              </span>
              <span className="small muted">Tổng {own.length} thiết bị{unassigned > 0 && ` · ${unassigned} chưa gán ruộng`}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
