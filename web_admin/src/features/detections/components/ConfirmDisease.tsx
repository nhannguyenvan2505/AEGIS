import { useState } from 'react';
import { api } from '../../../core/api/client';
import { ApiError } from '../../../core/api/errors';
import { useToast } from '../../../shared/feedback/Toast';
import { useAction } from '../../../shared/hooks/useAction';
import { Card } from '../../../shared/ui/Card';
import { CONFIRMABLE, confirmedName } from '../labels';

/** Xử lý chẩn đoán sai: chọn bệnh đúng của ảnh. Lưu cùng chỗ với trang Ảnh huấn luyện. */
export function ConfirmDisease({ analysisId, current, allowed }: { analysisId: string; current: string | null; allowed: boolean }) {
  const [label, setLabel] = useState(current ?? '');
  const { notify } = useToast();
  const save = useAction((value: string | null) =>
    api(`/training-images/${analysisId}`, { method: 'PUT', body: { decision: 'accepted', label: value } }),
    { invalidate: ['detections', 'training-images'], success: 'Đã lưu bệnh của ảnh.' });
  if (!allowed) return (
    <Card title="Xử lý chẩn đoán sai">
      <p className="muted">Không xác nhận được ảnh này: chủ ảnh chưa đồng ý cho dùng ảnh, hoặc ảnh đã bị loại vĩnh viễn.</p>
    </Card>
  );
  return (
    <Card title="Xử lý chẩn đoán sai">
      <p className="small">Chọn bệnh đúng của ảnh. Người dùng quét lại đúng ảnh này sẽ nhận bệnh bạn chọn, và ảnh được giữ để huấn luyện.</p>
      <div style={{ display: 'flex', gap: 8 }}>
        <select aria-label="Bệnh đúng của ảnh" value={label} onChange={(e) => setLabel(e.target.value)}>
          <option value="">Chưa xác nhận</option>
          {CONFIRMABLE.map((key) => <option key={key} value={key}>{confirmedName(key)}</option>)}
        </select>
        <button className="btn small" disabled={label === (current ?? '')}
          onClick={() => void save(label || null).catch((error: ApiError) => notify(error.message, 'error'))}>Lưu</button>
      </div>
    </Card>
  );
}
