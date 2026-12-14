import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../core/api/client';
import { ApiError } from '../../../core/api/errors';
import { useAuth } from '../../../core/auth/AuthContext';
import { formatDateTime, parseJson } from '../../../core/utils/format';
import { DataTable, FilterBar, Pagination } from '../../../shared/data-table/DataTable';
import { ErrorState } from '../../../shared/feedback/Feedback';
import { PageHeader } from '../../../shared/layout/PageHeader';
import { Card, KeyValue } from '../../../shared/ui/Card';
import { FormDialog, type FormValues } from '../../../shared/ui/Dialogs';
import { useAction } from '../../../shared/hooks/useAction';
import { usePagedQuery } from '../../../shared/hooks/usePagedQuery';
import { useUrlFilters } from '../../../shared/hooks/useUrlFilters';
import { metricRows, TYPE_LABEL } from '../metrics';

interface Model {
  id: number; model_type: string; version_name: string; algorithm: string; training_dataset: string | null; metrics_json: unknown;
  artifact_path: string; artifact_sha256: string | null; created_at: string;
}
interface Compare { models: Model[]; usage: { id: number; detections: number; avg_confidence: number }[] }
interface Running {
  reachable: boolean;
  items: { model_type: string; version: string; sha256: string; registered_id: number | null; registered_name: string | null }[];
}

const TYPE_OPTIONS = Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label }));

function RunningCard({ running, error }: { running?: Running; error: unknown }) {
  return (
    <Card title="Đang chạy thật trên dịch vụ AI">
      {error ? <ErrorState error={error} /> : !running ? <p className="muted">Đang hỏi dịch vụ AI…</p>
        : !running.reachable ? <p role="alert">Không hỏi được dịch vụ AI, nên chưa biết model nào đang chạy.</p>
        : <KeyValue rows={running.items.map((item) => [TYPE_LABEL[item.model_type] ?? item.model_type,
          <>
            <strong>{item.registered_name ?? item.version}</strong> <span className="mono">{item.sha256.slice(0, 12)}</span>
            {item.registered_id === null && <div role="alert"><span className="badge warn">Chưa đăng ký</span> Model đang chạy không có trong danh sách dưới đây.</div>}
          </>])} />}
      <p className="small muted">Muốn đổi model phải triển khai lại dịch vụ AI; trang này chỉ hiển thị.</p>
    </Card>
  );
}

function Metrics({ value }: { value: unknown }) {
  const rows = metricRows(value);
  return rows.length ? <KeyValue rows={rows.map((row) => [row.label, row.text])} /> : <p className="muted">Chưa ghi nhận chỉ số.</p>;
}

export default function ModelPage() {
  const { can } = useAuth();
  const { filters, page, setFilter, setPage } = useUrlFilters(['type']);
  const query = usePagedQuery<Model>('models', '/models', filters, page);
  const [registering, setRegistering] = useState(false);
  const [viewing, setViewing] = useState<Model | null>(null);
  const running = useQuery({ queryKey: ['models', 'running'], queryFn: ({ signal }) => api<Running>('/models/running', { signal }) });
  const isRunning = (m: Model) => !!running.data?.items.some((item) => item.model_type === m.model_type && item.sha256 === m.artifact_sha256);
  const [picked, setPicked] = useState<number[]>([]);
  const [pair, setPair] = useState<[number, number] | null>(null);

  const register = useAction((v: FormValues) => {
    const metrics = v.metrics ? parseJson<unknown>(String(v.metrics)) : undefined;
    if (v.metrics && metrics === null) throw new ApiError('invalid_json', 'Chỉ số (metrics) phải là JSON hợp lệ.', 422);
    return api('/models', { method: 'POST', body: { model_type: v.model_type, version_name: v.version_name, algorithm: v.algorithm, training_dataset: v.training_dataset || undefined,
      artifact_path: v.artifact_path, artifact_sha256: v.artifact_sha256 || undefined, metrics: metrics ?? undefined } });
  }, { invalidate: ['models'], success: 'Đã đăng ký phiên bản mô hình.' });
  const compare = useQuery({ queryKey: ['models', 'compare', pair], enabled: pair !== null, queryFn: ({ signal }) => api<Compare>('/models/compare', { params: { a: pair![0], b: pair![1] }, signal }) });
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-2)));

  return (
    <>
      <PageHeader title="Mô hình AI" subtitle="Các phiên bản mô hình nhận diện bệnh và dự báo rủi ro"
        actions={<>
          <button className="btn secondary" disabled={picked.length !== 2} onClick={() => setPair([picked[0], picked[1]])}>So sánh 2 phiên bản đã chọn</button>
          {can('admin') && <button className="btn" onClick={() => setRegistering(true)}>Đăng ký phiên bản</button>}
        </>} />
      <RunningCard running={running.data} error={running.error} />
      <Card>
        <FilterBar values={filters} onChange={setFilter} defs={[{ name: 'type', label: 'Loại', type: 'select', options: TYPE_OPTIONS }]} />
        <DataTable rows={query.data?.items} loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} rowKey={(m) => m.id}
          empty="Chưa có phiên bản mô hình nào được đăng ký."
          columns={[
            { header: 'So sánh', cell: (m) => <input type="checkbox" aria-label={`Chọn ${m.version_name} để so sánh`} checked={picked.includes(m.id)} onChange={() => toggle(m.id)} /> },
            { header: 'Phiên bản', cell: (m) => <><strong>{m.version_name}</strong><div className="small muted">{TYPE_LABEL[m.model_type] ?? m.model_type}</div></> }, { header: 'Thuật toán', cell: (m) => m.algorithm },
            { header: 'SHA-256', cell: (m) => <span className="mono">{m.artifact_sha256?.slice(0, 12) ?? '—'}</span> }, { header: 'Trạng thái', cell: (m) => isRunning(m) ? <span className="badge">Đang chạy</span> : <span className="muted small">{running.data?.reachable ? 'Không chạy' : 'Chưa rõ'}</span> },
            { header: 'Tạo lúc', cell: (m) => formatDateTime(m.created_at) },
            { header: '', cell: (m) => <button className="btn secondary small" onClick={() => setViewing(m)}>Chi tiết</button> },
          ]} />
        {query.data && <Pagination page={query.data.page} pageSize={query.data.page_size} total={query.data.total} onPage={setPage} />}
      </Card>
      {pair && (
        <Card title="So sánh phiên bản" actions={<button className="btn ghost small" onClick={() => setPair(null)}>Đóng</button>}>
          {compare.isError ? <ErrorState error={compare.error} /> : (
            <div className="grid-2">{compare.data?.models.map((m) => {
              const u = compare.data!.usage.find((x) => x.id === m.id);
              return (
                <div key={m.id}><h3>{m.version_name}</h3>
                  <p className="small muted">{u ? `${u.detections} vùng bệnh đã phát hiện, tin cậy trung bình ${(u.avg_confidence * 100).toFixed(1)}%` : 'Chưa có vùng bệnh nào ghi cho phiên bản này.'}</p>
                  <Metrics value={m.metrics_json} /></div>
              );
            })}</div>
          )}
        </Card>
      )}
      {viewing && (
        <Card title={`Chi tiết ${viewing.version_name}`} actions={<button className="btn ghost small" onClick={() => setViewing(null)}>Đóng</button>}>
          <KeyValue rows={[
            ['Loại', TYPE_LABEL[viewing.model_type] ?? viewing.model_type],
            ['Thuật toán', viewing.algorithm],
            ['Tập huấn luyện', viewing.training_dataset],
            ['Tệp', <span className="mono">{viewing.artifact_path}</span>],
            ['SHA-256', <span className="mono" style={{ wordBreak: 'break-all' }}>{viewing.artifact_sha256 ?? '—'}</span>],
            ['Đăng ký lúc', formatDateTime(viewing.created_at)],
          ]} />
          <h3>Chỉ số đã ghi nhận</h3>
          <Metrics value={viewing.metrics_json} />
        </Card>
      )}
      {registering && (
        <FormDialog open title="Đăng ký phiên bản mô hình" submitLabel="Đăng ký" onClose={() => setRegistering(false)} onSubmit={register} initial={{ model_type: 'yolo_detection' }}
          fields={[
            { name: 'model_type', label: 'Loại', type: 'select', required: true, options: TYPE_OPTIONS },
            { name: 'version_name', label: 'Tên phiên bản', required: true }, { name: 'algorithm', label: 'Thuật toán', required: true }, { name: 'training_dataset', label: 'Tập huấn luyện' },
            { name: 'artifact_path', label: 'Đường dẫn artifact trên máy chủ', required: true, help: 'Chỉ lưu metadata; tệp phải đã nằm sẵn trên máy chủ.' },
            { name: 'artifact_sha256', label: 'SHA-256 (64 ký tự hex thường)' }, { name: 'metrics', label: 'Chỉ số (JSON)', type: 'textarea', placeholder: '{"mAP50": 0.0}' },
          ]} />
      )}
    </>
  );
}
