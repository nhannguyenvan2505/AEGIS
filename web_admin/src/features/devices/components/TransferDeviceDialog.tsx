import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, type Paged } from '../../../core/api/client';
import { ApiError } from '../../../core/api/errors';
import { Modal } from '../../../shared/ui/Dialogs';
import type { Plot } from '../../farms/types';
import type { Device } from '../types';

/**
 * Chuyển thiết bị sang ruộng khác. Chỉ liệt kê ruộng đang hoạt động của CÙNG chủ sở hữu (backend vẫn kiểm tra lại).
 * Hai bước: chọn ruộng + lý do, rồi xác nhận lại trước khi gọi API.
 */
export function TransferDeviceDialog({ device, onClose, onSubmit }: { device: Device; onClose(): void; onSubmit(body: Record<string, unknown>): Promise<unknown> }) {
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const plots = useQuery({
    queryKey: ['farms', 'transfer-targets', device.owner_id],
    queryFn: ({ signal }) => api<Paged<Plot>>('/plots', { params: { owner_id: device.owner_id, status: 'active', page_size: 100 }, signal }),
  });
  const options = (plots.data?.items ?? []).filter((p) => p.id !== device.plot_id);
  const chosen = options.find((p) => p.id === target);

  const run = async () => {
    setBusy(true); setError(null);
    try { await onSubmit({ to_plot_id: target, reason: reason || undefined, confirm: true }); onClose(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const errorBox = error !== null && <div className="error-box" role="alert">{error instanceof ApiError ? error.message : 'Đã xảy ra lỗi.'}</div>;

  if (confirming && chosen) {
    return (
      <Modal open title="Xác nhận chuyển thiết bị" onClose={onClose}>
        <p>Chuyển thiết bị <strong>{device.device_code}</strong> từ <strong>{device.plot_name ?? 'chưa gán ruộng'}</strong> sang <strong>{chosen.name}</strong> ({chosen.farm_name}).</p>
        <p className="small muted">Thiết bị giữ nguyên bản ghi; số đo mới sẽ thuộc ruộng mới, số đo cũ vẫn ở ruộng cũ. Mùa vụ gắn với thiết bị được đổi sang mùa vụ đang chạy của ruộng mới (nếu có). Lần chuyển được ghi vào lịch sử.</p>
        {errorBox}
        <div className="dialog-actions">
          <button className="btn secondary" onClick={() => setConfirming(false)} disabled={busy}>Quay lại</button>
          <button className="btn" onClick={() => void run()} disabled={busy}>{busy ? 'Đang chuyển…' : 'Xác nhận chuyển'}</button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal open title="Chuyển thiết bị sang ruộng khác" onClose={onClose}>
      <form className="stack" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); setConfirming(true); }}>
        <p className="small muted">Chỉ chuyển được giữa các ruộng của cùng chủ sở hữu: {device.owner_name ?? device.owner_email}.</p>
        <label className="field" htmlFor="tr-plot">Ruộng đích *
          <select id="tr-plot" required value={target} onChange={(e) => setTarget(e.target.value)} disabled={plots.isLoading}>
            <option value="">{plots.isLoading ? 'Đang tải…' : '— Chọn ruộng —'}</option>
            {options.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.farm_name}</option>)}
          </select>
          {plots.isError && <span className="small">Không tải được danh sách ruộng.</span>}
          {plots.isSuccess && options.length === 0 && <span className="small muted" style={{ fontWeight: 400 }}>Chủ sở hữu này không có ruộng nào khác đang hoạt động.</span>}
        </label>
        <label className="field" htmlFor="tr-reason">Lý do
          <textarea id="tr-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
        </label>
        <div className="dialog-actions">
          <button type="button" className="btn secondary" onClick={onClose}>Hủy</button>
          <button type="submit" className="btn" disabled={!target}>Tiếp tục</button>
        </div>
      </form>
    </Modal>
  );
}
