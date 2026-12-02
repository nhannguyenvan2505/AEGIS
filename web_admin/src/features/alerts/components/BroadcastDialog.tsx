import { useState } from 'react';
import { api } from '../../../core/api/client';
import { ApiError } from '../../../core/api/errors';
import { parseJson } from '../../../core/utils/format';
import { useToast } from '../../../shared/feedback/Toast';
import { Modal } from '../../../shared/ui/Dialogs';
import { COMPOSE_CATEGORIES, type Broadcast } from '../types';
import { FarmPicker } from './FarmPicker';

interface Preview { recipient_count: number; push_count: number; unknown_farm_ids: string[] }
interface SendResult { recipient_count: number; duplicate: boolean }

/**
 * Soạn và gửi thông báo mới. "Sửa" cũng đi đường này: điền sẵn từ đợt cũ (`from`) nhưng gửi thành một đợt MỚI,
 * đợt cũ và những gì nông dân đã nhận không bị thay đổi. Bước 2 xác nhận số người nhận vì thông báo đã gửi không thu hồi được.
 */
export function BroadcastDialog({ from, onClose, onSent }: { from?: Broadcast; onClose(): void; onSent(): void }) {
  const { notify } = useToast();
  // request_id cố định cho cả hộp thoại: bấm đúp hay thử lại sau lỗi mạng không gửi hai lần.
  const [requestId] = useState(() => crypto.randomUUID());
  const [title, setTitle] = useState(from?.title ?? '');
  const [message, setMessage] = useState(from?.message ?? '');
  const [category, setCategory] = useState<string>(from?.category ?? 'announcement');
  const [scope, setScope] = useState<'all' | 'farms'>(from?.scope ?? 'all');
  const [farmIds, setFarmIds] = useState<string[]>(() => parseJson<string[]>(from?.farm_ids) ?? []);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const audience = { scope, farm_ids: scope === 'farms' ? farmIds : [] };

  const toPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (scope === 'farms' && farmIds.length === 0) { setError(new ApiError('invalid_field', 'Chọn ít nhất một nông trại.', 422)); return; }
    setBusy(true); setError(null);
    try { setPreview(await api<Preview>('/notifications/broadcast/preview', { method: 'POST', body: audience })); } catch (err) { setError(err); } finally { setBusy(false); }
  };

  const send = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api<SendResult>('/notifications/broadcast', {
        method: 'POST', body: { request_id: requestId, title, message, category, ...audience, replaces: from?.id },
      });
      notify(r.duplicate ? 'Thông báo này đã được gửi trước đó.' : `Đã gửi thông báo cho ${r.recipient_count} người.`);
      onSent(); onClose();
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const errorBox = error !== null && <div className="error-box" role="alert">{error instanceof ApiError ? error.message : 'Đã xảy ra lỗi.'}</div>;

  if (preview) {
    const none = preview.recipient_count === 0;
    return (
      <Modal open title="Xác nhận gửi thông báo" onClose={onClose}>
        <p><strong>{title}</strong></p>
        <p className="small" style={{ whiteSpace: 'pre-wrap' }}>{message}</p>
        <p>
          Sẽ gửi cho <strong>{preview.recipient_count}</strong> người ({scope === 'all' ? 'toàn bộ người dùng' : `chủ sở hữu của ${farmIds.length} nông trại`}).
          {preview.push_count > 0 && <> {preview.push_count} người có thiết bị nhận thông báo đẩy.</>}
        </p>
        {preview.unknown_farm_ids.length > 0 && <div className="notice" role="note">{preview.unknown_farm_ids.length} nông trại đã chọn không còn tồn tại và sẽ bị bỏ qua.</div>}
        {none && <div className="error-box" role="alert">Không có người nhận nào đang hoạt động trong phạm vi này.</div>}
        <p className="small muted">Thông báo đã gửi <strong>không thể sửa hay xóa</strong>. Muốn chỉnh, hãy gửi một thông báo mới.</p>
        {errorBox}
        <div className="dialog-actions">
          <button className="btn secondary" onClick={() => setPreview(null)} disabled={busy}>Quay lại</button>
          <button className="btn" onClick={() => void send()} disabled={busy || none}>{busy ? 'Đang gửi…' : 'Xác nhận gửi'}</button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal open title={from ? 'Sửa và gửi thông báo mới' : 'Soạn thông báo'} onClose={onClose}>
      <form onSubmit={toPreview} className="stack" style={{ gap: 12 }}>
        {from && <div className="notice" role="note">Thông báo gốc <strong>giữ nguyên</strong>. Bản này được gửi như một thông báo mới; người đã nhận thông báo gốc sẽ nhận thêm bản này.</div>}
        <label className="field" htmlFor="bc-title">Tiêu đề *
          <input id="bc-title" required maxLength={200} value={title} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field" htmlFor="bc-message">Nội dung *
          <textarea id="bc-message" required maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
          <span className="small muted" style={{ fontWeight: 400 }}>{message.length}/2000 ký tự</span>
        </label>
        <label className="field" htmlFor="bc-category">Loại thông báo *
          <select id="bc-category" required value={category} onChange={(e) => setCategory(e.target.value)}>
            {COMPOSE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
        <fieldset className="field" style={{ border: 0, padding: 0 }}>
          <legend>Gửi cho</legend>
          <label className="field check"><input type="radio" name="bc-scope" checked={scope === 'all'} onChange={() => setScope('all')} /> Toàn bộ người dùng</label>
          <label className="field check"><input type="radio" name="bc-scope" checked={scope === 'farms'} onChange={() => setScope('farms')} /> Chủ sở hữu của các nông trại được chọn</label>
        </fieldset>
        {scope === 'farms' && <FarmPicker value={farmIds} onChange={setFarmIds} />}
        {errorBox}
        <div className="dialog-actions">
          <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>Hủy</button>
          <button type="submit" className="btn" disabled={busy}>{busy ? 'Đang kiểm tra…' : 'Tiếp tục'}</button>
        </div>
      </form>
    </Modal>
  );
}
