import { useEffect, useState } from 'react';
import { api, apiBlobUrl } from '../../../core/api/client';
import { ApiError } from '../../../core/api/errors';
import { formatDateTime, formatPercent } from '../../../core/utils/format';
import { DataTable, FilterBar, Pagination } from '../../../shared/data-table/DataTable';
import { useToast } from '../../../shared/feedback/Toast';
import { useAction } from '../../../shared/hooks/useAction';
import { usePagedQuery } from '../../../shared/hooks/usePagedQuery';
import { useUrlFilters } from '../../../shared/hooks/useUrlFilters';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { DISEASE_LABEL } from '../../../shared/status/Badges';
import { Card } from '../../../shared/ui/Card';

interface TrainingImage {
  id: string; created_at: string; disease: string | null; top_confidence: number | null;
  detection_count: number; decision: 'accepted' | 'rejected' | null; image_url: string;
  user_answer: string | null; diagnosis_status: string | null; confirmed_label: string | null;
  expires_at: string | null;
}
interface Pending { total: number; reported: number; nothing_found: number; uncertain: number }

/** Cùng thứ tự lý do với số đếm ở máy chủ; ảnh không thuộc lý do nào thì xếp theo độ tin cậy. */
function priority(r: TrainingImage): [string, string] {
  if (r.user_answer) return ['danger', 'Người dùng báo sai'];
  if (!r.detection_count) return ['warn', 'Không thấy vùng bệnh'];
  if (r.diagnosis_status === 'uncertain_lesion') return ['warn', 'Model không chắc'];
  return ['neutral', 'Bình thường'];
}

const ANSWER_LABEL: Record<string, string> = { healthy: 'Lá khỏe', other: 'Bệnh khác', unsure: 'Không rõ' };
const CONFIRMABLE = ['rice_blast', 'brown_spot', 'sheath_blight', 'healthy', 'other'];

/** Ảnh cần Bearer nên tải qua fetch rồi mở bằng blob URL; bấm vào để xem cỡ lớn. */
function Thumbnail({ path }: { path: string }) {
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let made: string | undefined;
    apiBlobUrl(path.replace(/^\/api\/admin/, ''), controller.signal)
      .then((value) => { made = value; setUrl(value); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (made) URL.revokeObjectURL(made); };
  }, [path]);
  if (failed) return <span className="muted small">Không tải được ảnh</span>;
  if (!url) return <span className="muted small">Đang tải…</span>;
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Ảnh quét của người dùng" style={{ width: 160, height: 160, objectFit: 'contain' }} /></a>;
}

export default function TrainingImagePage() {
  const { filters, page, setFilter, setPage } = useUrlFilters(['status']);
  const query = usePagedQuery<TrainingImage>('training-images', '/training-images', filters, page);
  const pending = (query.data as { pending?: Pending } | undefined)?.pending;
  const { notify } = useToast();
  const review = useAction((v: { id: string; decision: 'accepted' | 'rejected'; label?: string | null }) =>
    api(`/training-images/${v.id}`, { method: 'PUT', body: { decision: v.decision, label: v.label } }),
    { invalidate: ['training-images'], success: 'Đã lưu quyết định.' });

  async function decide(id: string, decision: 'accepted' | 'rejected', label?: string | null) {
    try { await review({ id, decision, label }); } catch (error) { notify((error as ApiError).message, 'error'); }
  }
  async function download() {
    try {
      const url = await apiBlobUrl('/training-images/export');
      const link = document.createElement('a');
      link.href = url;
      link.download = 'aegis-anh-huan-luyen.zip';
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) { notify((error as ApiError).message, 'error'); }
  }

  return (
    <>
      <PageHeader title="Ảnh huấn luyện" subtitle="Ảnh người dùng đã đồng ý cho dùng. Giữ ảnh rõ, đúng lá lúa; khung bệnh được vẽ sau khi tải bộ ảnh về. Chọn bệnh đã xác nhận thì quét lại đúng ảnh đó sẽ được trả nhãn này. Ảnh đã loại quá 7 ngày bị loại vĩnh viễn khỏi huấn luyện."
        actions={<button className="btn" onClick={() => void download()}>Tải bộ ảnh đã giữ (.zip)</button>} />
      <Card>
        {pending && pending.total > 0 && <p className="small">
          Chờ duyệt {pending.total} ảnh, trong đó nên xem trước: {pending.reported} bị người dùng báo sai,{' '}
          {pending.nothing_found} không thấy vùng bệnh, {pending.uncertain} model không chắc. Danh sách đã xếp các ảnh này lên đầu.
        </p>}
        <FilterBar values={filters} onChange={setFilter} defs={[{ name: 'status', label: 'Trạng thái', type: 'select', noAll: true,
          options: [{ value: 'pending', label: 'Chờ duyệt' }, { value: 'accepted', label: 'Đã giữ' }, { value: 'rejected', label: 'Đã loại' }] }]} />
        <DataTable rows={query.data?.items} loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} rowKey={(r) => r.id}
          empty="Không có ảnh nào."
          columns={[
            { header: 'Ảnh', cell: (r) => <Thumbnail path={r.image_url} /> },
            { header: 'Model trả lời', cell: (r) => r.disease
              ? <>{DISEASE_LABEL[r.disease] ?? r.disease} · {formatPercent(r.top_confidence ?? 0)}<div className="small muted">{r.detection_count} vùng</div></>
              : 'Không phát hiện vùng bệnh' },
            { header: 'Người dùng báo', cell: (r) => r.user_answer
              ? <>Sai · {DISEASE_LABEL[r.user_answer] ?? ANSWER_LABEL[r.user_answer] ?? r.user_answer}</>
              : <span className="muted small">Chưa báo</span> },
            { header: 'Bệnh đã xác nhận', cell: (r) => <select aria-label="Bệnh đã xác nhận" value={r.confirmed_label ?? ''}
              onChange={(e) => void decide(r.id, 'accepted', e.target.value || null)}>
              <option value="">Chưa xác nhận</option>
              {CONFIRMABLE.map((key) => <option key={key} value={key}>{DISEASE_LABEL[key] ?? ANSWER_LABEL[key]}</option>)}
            </select> },
            { header: 'Ưu tiên', cell: (r) => <span className={`badge ${priority(r)[0]}`}>{priority(r)[1]}</span> },
            { header: 'Chụp lúc', cell: (r) => <>{formatDateTime(r.created_at)}
              {r.expires_at && <div className="small muted">Loại vĩnh viễn: {formatDateTime(r.expires_at)}</div>}</> },
            { header: '', cell: (r) => <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn small" disabled={r.decision === 'accepted'} onClick={() => void decide(r.id, 'accepted')}>Giữ</button>
              <button className="btn secondary small" disabled={r.decision === 'rejected'} onClick={() => void decide(r.id, 'rejected')}>Loại</button>
            </div> },
          ]} />
        {query.data && <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />}
      </Card>
    </>
  );
}
