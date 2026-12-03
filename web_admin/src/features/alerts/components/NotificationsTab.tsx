import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../core/api/client';
import { useAuth } from '../../../core/auth/AuthContext';
import { formatDateTime, parseJson } from '../../../core/utils/format';
import { DataTable, FilterBar, Pagination } from '../../../shared/data-table/DataTable';
import { DeliveryBadge } from '../../../shared/status/Badges';
import { Card, KeyValue } from '../../../shared/ui/Card';
import { Modal } from '../../../shared/ui/Dialogs';
import { useAction } from '../../../shared/hooks/useAction';
import { usePagedQuery } from '../../../shared/hooks/usePagedQuery';
import { useUrlFilters } from '../../../shared/hooks/useUrlFilters';
import { CATEGORY_LABEL, CATEGORY_OPTIONS, type Broadcast, type NotificationRow } from '../types';
import { BroadcastDialog } from './BroadcastDialog';

const CHANNEL = [{ value: 'in_app', label: 'Trong ứng dụng' }, { value: 'push', label: 'Thông báo đẩy' }];
const DELIVERY = [{ value: 'pending', label: 'Chờ gửi' }, { value: 'sent', label: 'Đã gửi' }, { value: 'failed', label: 'Lỗi' }];

function Detail({ item, onClose }: { item: NotificationRow; onClose(): void }) {
  return (
    <Modal open title={item.title} onClose={onClose}>
      <p style={{ whiteSpace: 'pre-wrap' }}>{item.message}</p>
      <KeyValue rows={[
        ['Loại', CATEGORY_LABEL[item.category]], ['Người nhận', `${item.user_name ?? ''} ${item.user_email}`.trim()],
        ['Kênh', item.channel === 'in_app' ? 'Trong ứng dụng' : 'Thông báo đẩy'], ['Trạng thái gửi', <DeliveryBadge value={item.delivery_status} />],
        ['Đã đọc', item.channel === 'in_app' ? (item.is_read ? `Có (${formatDateTime(item.read_at)})` : 'Chưa') : null],
        ['Tạo lúc', formatDateTime(item.created_at)], ['Gửi lúc', formatDateTime(item.sent_at)], ['Người soạn', item.created_by_email ?? 'Hệ thống'],
        ['Lỗi gần nhất', item.last_error],
      ]} />
      <div className="dialog-actions"><button className="btn secondary" onClick={onClose}>Đóng</button></div>
    </Modal>
  );
}

/** Đợt gửi của admin (soạn mới, sửa = gửi bản mới) và danh sách từng thông báo tới từng người nhận. Không có xóa. */
export function NotificationsTab() {
  const { can } = useAuth();
  const batches = usePagedQuery<Broadcast>('broadcasts', '/notifications/broadcasts', {}, 1, 10);
  const { filters, page, setFilter, setPage } = useUrlFilters(['user', 'category', 'channel', 'delivery_status']);
  const list = usePagedQuery<NotificationRow>('notifications', '/notifications', filters, page);
  const [composing, setComposing] = useState<{ from?: Broadcast } | null>(null);
  const [detail, setDetail] = useState<NotificationRow | null>(null);
  const qc = useQueryClient();
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['broadcasts'] }); void qc.invalidateQueries({ queryKey: ['notifications'] }); };
  const resend = useAction((id: number) => api(`/notifications/${id}/resend`, { method: 'POST' }), { invalidate: ['notifications'], success: 'Đã đưa vào hàng đợi gửi lại.' });
  return (
    <>
      <Card title="Thông báo do quản trị gửi" actions={can('admin') && <button className="btn small" onClick={() => setComposing({})}>Soạn thông báo</button>}>
        <DataTable rows={batches.data?.items} loading={batches.isLoading} error={batches.error} onRetry={() => void batches.refetch()} rowKey={(b) => b.id} empty="Chưa có thông báo nào được gửi."
          columns={[
            { header: 'Thông báo', cell: (b) => <><strong>{b.title}</strong><div className="small muted">{b.parent_title ? `Thay thế cho: ${b.parent_title}` : CATEGORY_LABEL[b.category]}</div></> },
            { header: 'Phạm vi', cell: (b) => (b.scope === 'all' ? 'Toàn bộ người dùng' : `${(parseJson<string[]>(b.farm_ids) ?? []).length} nông trại`) },
            { header: 'Người nhận', cell: (b) => `${b.recipient_count} (đã đọc ${b.read_count})` },
            { header: 'Gửi lúc', cell: (b) => formatDateTime(b.created_at) }, { header: 'Người gửi', cell: (b) => b.created_by_email ?? '—' },
            { header: '', cell: (b) => can('admin') && <button className="btn secondary small" onClick={() => setComposing({ from: b })}>Sửa</button> },
          ]} />
        {batches.data && batches.data.total > batches.data.items.length && <p className="small muted">Hiển thị {batches.data.items.length} đợt gần nhất trong tổng {batches.data.total}.</p>}
      </Card>
      <Card title="Tất cả thông báo">
        <FilterBar values={filters} onChange={setFilter} defs={[
          { name: 'user', label: 'Người nhận', placeholder: 'Tên hoặc email' },
          { name: 'category', label: 'Loại', type: 'select', options: CATEGORY_OPTIONS },
          { name: 'channel', label: 'Kênh', type: 'select', options: CHANNEL }, { name: 'delivery_status', label: 'Gửi', type: 'select', options: DELIVERY },
        ]} />
        <DataTable rows={list.data?.items} loading={list.isLoading} error={list.error} onRetry={() => void list.refetch()} rowKey={(n) => n.id} onRowClick={(n) => setDetail(n)} empty="Không có thông báo nào."
          columns={[
            { header: 'Thông báo', cell: (n) => <><strong>{n.title}</strong><div className="small muted">{n.message.slice(0, 90)}{n.message.length > 90 ? '…' : ''}</div></> },
            { header: 'Loại', cell: (n) => CATEGORY_LABEL[n.category] }, { header: 'Người nhận', cell: (n) => n.user_email },
            { header: 'Kênh', cell: (n) => (n.channel === 'in_app' ? 'Trong ứng dụng' : 'Đẩy') }, { header: 'Gửi', cell: (n) => <DeliveryBadge value={n.delivery_status} /> },
            { header: 'Đã đọc', cell: (n) => (n.channel === 'in_app' ? (n.is_read ? 'Có' : 'Chưa') : '—') }, { header: 'Lúc', cell: (n) => formatDateTime(n.created_at) },
            { header: '', cell: (n) => can('admin') && n.delivery_status === 'failed' && <button className="btn secondary small" onClick={(e) => { e.stopPropagation(); void resend(n.id); }}>Gửi lại</button> },
          ]} />
        {list.data && <Pagination page={list.data.page} pageSize={list.data.page_size} total={list.data.total} onPage={setPage} />}
      </Card>
      {composing && <BroadcastDialog from={composing.from} onClose={() => setComposing(null)} onSent={refresh} />}
      {detail && <Detail item={detail} onClose={() => setDetail(null)} />}
    </>
  );
}
