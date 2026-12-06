import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, type Paged } from '../../../core/api/client';
import { ApiError } from '../../../core/api/errors';
import { SENSOR_LABEL } from '../../../shared/status/Badges';
import { Modal } from '../../../shared/ui/Dialogs';
import type { Farm, Plot, Season, SensorSlots } from '../../farms/types';

interface Values { device_code: string; device_uid: string; device_name: string; firmware_version: string; protocol: string; sensor_type: string }
const EMPTY: Values = { device_code: '', device_uid: '', device_name: '', firmware_version: '', protocol: 'MQTT', sensor_type: '' };

/**
 * Đăng ký thiết bị theo trình tự: nông trại → ruộng → mùa vụ → loại cảm biến còn thiếu.
 * Người dùng không phải tự gõ ID mùa vụ; chỉ các loại cảm biến ruộng đó chưa có mới được chọn.
 */
export interface RegisterPrefill { farmId?: string; plotId?: string; seasonId?: string | null; deviceUid: string; deviceName?: string | null }
const CODE_OK = /^[A-Za-z0-9._-]{1,64}$/;
// Mạch SHT30 đo cả nhiệt độ lẫn độ ẩm là một thiết bị tích hợp: mặc định đăng ký theo loại tích hợp `air_climate`.
const SUGGESTED_SENSOR = 'air_climate';

export function RegisterDeviceDialog({ onClose, onSubmit, detectedUids = [], prefill }: {
  onClose(): void;
  onSubmit(body: Record<string, unknown>): Promise<unknown>;
  detectedUids?: string[];
  prefill?: RegisterPrefill;
}) {
  const [farmId, setFarmId] = useState(prefill?.farmId ?? '');
  const [plotId, setPlotId] = useState(prefill?.plotId ?? '');
  const [seasonId, setSeasonId] = useState(prefill?.seasonId ?? '');
  const [v, setV] = useState<Values>(() => prefill
    ? { ...EMPTY, device_uid: prefill.deviceUid, device_name: prefill.deviceName ?? '', device_code: CODE_OK.test(prefill.deviceUid) ? prefill.deviceUid : '' }
    : EMPTY);
  const [virtual, setVirtual] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const farms = useQuery({ queryKey: ['farms', 'picker'], queryFn: ({ signal }) => api<Paged<Farm>>('/farms', { params: { page_size: 100 }, signal }) });
  const farm = useQuery({ queryKey: ['farms', 'detail', farmId], enabled: Boolean(farmId), queryFn: ({ signal }) => api<{ plots: Plot[] }>(`/farms/${farmId}`, { signal }) });
  const plot = useQuery({
    queryKey: ['farms', 'plot', plotId], enabled: Boolean(plotId),
    queryFn: ({ signal }) => api<{ seasons: Season[]; sensors: SensorSlots }>(`/plots/${plotId}`, { signal }),
  });

  const missingMeasures = plot.data?.sensors.missing ?? [];
  // Thiết bị tích hợp chỉ chọn được khi ruộng còn thiếu cả nhiệt độ lẫn độ ẩm (hai loại này loại trừ nhau trong một ruộng).
  const canIntegrated = missingMeasures.includes('temperature') && missingMeasures.includes('humidity');
  const missing = canIntegrated ? ['air_climate', ...missingMeasures] : missingMeasures;
  const full = Boolean(plotId) && plot.isSuccess && missingMeasures.length === 0;
  // Khi mở từ mạch chưa đăng ký, gợi ý sẵn loại tích hợp nếu chọn được; người dùng vẫn đổi được.
  const sensor = v.sensor_type || (prefill && missing.includes(SUGGESTED_SENSOR) ? SUGGESTED_SENSOR : '');
  const set = (patch: Partial<Values>) => setV((x) => ({ ...x, ...patch }));

  const pickFarm = (id: string) => { setFarmId(id); setPlotId(''); setSeasonId(''); set({ sensor_type: '' }); };
  const pickPlot = (id: string) => { setPlotId(id); setSeasonId(''); set({ sensor_type: '' }); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const uid = v.device_uid.trim();
      await onSubmit({
        season_id: seasonId,
        sensor_type: sensor,
        device_code: v.device_code,
        protocol: v.protocol,
        ...(virtual ? { device_uid: uid, source: 'synthetic' } : uid ? { device_uid: uid } : { source: 'mock' }),
        device_name: v.device_name || undefined,
        firmware_version: v.firmware_version || undefined,
      });
      onClose();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <Modal open title="Đăng ký thiết bị" onClose={onClose}>
      <form onSubmit={submit} className="stack" style={{ gap: 12 }}>
        <label className="field" htmlFor="rd-farm">Nông trại *
          <select id="rd-farm" value={farmId} required onChange={(e) => pickFarm(e.target.value)}>
            <option value="">— Chọn nông trại —</option>
            {farms.data?.items.map((f) => <option key={f.id} value={f.id}>{f.name} · {f.owner_email}</option>)}
          </select>
        </label>
        <label className="field" htmlFor="rd-plot">Ruộng *
          <select id="rd-plot" value={plotId} required disabled={!farmId} onChange={(e) => pickPlot(e.target.value)}>
            <option value="">{farmId ? '— Chọn ruộng —' : 'Chọn nông trại trước'}</option>
            {farm.data?.plots.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sensor_count}/4 cảm biến)</option>)}
          </select>
        </label>
        <label className="field" htmlFor="rd-season">Mùa vụ *
          <select id="rd-season" value={seasonId} required disabled={!plotId} onChange={(e) => setSeasonId(e.target.value)}>
            <option value="">{plotId ? '— Chọn mùa vụ —' : 'Chọn ruộng trước'}</option>
            {plot.data?.seasons.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.status}</option>)}
          </select>
          {plot.isSuccess && plot.data.seasons.length === 0 && <span className="small muted" style={{ fontWeight: 400 }}>Ruộng này chưa có mùa vụ. Cần tạo mùa vụ trên app mobile trước.</span>}
        </label>
        <label className="field" htmlFor="rd-sensor">Loại cảm biến *
          <select id="rd-sensor" value={sensor} required disabled={!plotId || full} onChange={(e) => set({ sensor_type: e.target.value })}>
            <option value="">{full ? 'Ruộng đã đủ 4 loại' : '— Chọn loại còn thiếu —'}</option>
            {missing.map((t) => <option key={t} value={t}>{SENSOR_LABEL[t] ?? t}</option>)}
          </select>
          {plotId && !full && <span className="small muted" style={{ fontWeight: 400 }}>Chỉ hiện loại ruộng này chưa có ({missingMeasures.length} thông số còn thiếu).</span>}
        </label>
        <label className="field" htmlFor="rd-code">Mã thiết bị *
          <input id="rd-code" value={v.device_code} required autoComplete="off" onChange={(e) => set({ device_code: e.target.value })} />
          <span className="small muted" style={{ fontWeight: 400 }}>Chữ, số, dấu . _ - (tối đa 64), không trùng với thiết bị khác của khách này.</span>
        </label>
        <label className="row" htmlFor="rd-virtual" style={{ gap: 8 }}>
          <input id="rd-virtual" type="checkbox" checked={virtual} onChange={(e) => setVirtual(e.target.checked)} />
          Thiết bị ảo (số đo do chương trình giả lập gửi)
        </label>
        <label className="field" htmlFor="rd-uid">ID phần cứng ESP32 (device_uid){virtual && ' *'}
          <input id="rd-uid" list="rd-uid-list" value={v.device_uid} required={virtual} placeholder={virtual ? 'ví dụ PH_NODE_03' : 'ví dụ ESP32_SHT30_01'} autoComplete="off" onChange={(e) => set({ device_uid: e.target.value })} />
          {detectedUids.length > 0 && (
            <datalist id="rd-uid-list">
              {detectedUids.map((uid) => <option key={uid} value={uid} />)}
            </datalist>
          )}
          <span className="small muted" style={{ fontWeight: 400 }}>
            {virtual ? 'Đặt một mã chưa dùng; trình giả lập tự nhận thiết bị ở lượt gửi kế tiếp.'
              : <>Điền đúng mã <code>device_uid</code> trong code nạp mạch ESP32; để trống nếu chưa gắn mạch (sẽ chưa có số đo).</>}
          </span>
        </label>
        <label className="field" htmlFor="rd-name">Tên thiết bị
          <input id="rd-name" value={v.device_name} autoComplete="off" onChange={(e) => set({ device_name: e.target.value })} />
        </label>
        <label className="field" htmlFor="rd-fw">Phiên bản firmware
          <input id="rd-fw" value={v.firmware_version} placeholder="ví dụ 1.0.3" autoComplete="off" onChange={(e) => set({ firmware_version: e.target.value })} />
          <span className="small muted" style={{ fontWeight: 400 }}>Phiên bản phần mềm nạp trong thiết bị. Có thể để trống.</span>
        </label>
        <label className="field" htmlFor="rd-protocol">Giao thức *
          <select id="rd-protocol" value={v.protocol} required onChange={(e) => set({ protocol: e.target.value })}>
            <option value="MQTT">MQTT</option>
            <option value="HTTP">HTTP</option>
          </select>
        </label>
        {error !== null && <div className="error-box" role="alert">{error instanceof ApiError ? error.message : 'Đã xảy ra lỗi.'}</div>}
        <div className="dialog-actions">
          <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>Hủy</button>
          <button type="submit" className="btn" disabled={busy || full}>{busy ? 'Đang lưu…' : 'Đăng ký'}</button>
        </div>
      </form>
    </Modal>
  );
}
