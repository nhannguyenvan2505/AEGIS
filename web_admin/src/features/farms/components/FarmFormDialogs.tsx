import { useQuery } from '@tanstack/react-query';
import { api, type Paged } from '../../../core/api/client';
import { FormDialog, type FormValues } from '../../../shared/ui/Dialogs';
import type { UserRow } from '../../users/types';
import type { Farm, Plot } from '../types';

const PLOT_STATUS = [{ value: 'active', label: 'Đang canh tác' }, { value: 'inactive', label: 'Ngừng' }];

/** Tạo (chọn chủ sở hữu) hoặc sửa (không có ô chủ sở hữu: backend cũng bỏ qua owner_id) nông trại. */
export function FarmFormDialog({ farm, onClose, onSubmit }: { farm?: Farm; onClose(): void; onSubmit(body: Record<string, unknown>): Promise<unknown> }) {
  const users = useQuery({
    queryKey: ['users', 'picker'], enabled: !farm,
    queryFn: ({ signal }) => api<Paged<UserRow>>('/users', { params: { page_size: 100 }, signal }),
  });
  const owners = (users.data?.items ?? []).map((u) => ({ value: u.id, label: `${u.full_name ?? u.email} · ${u.email}` }));
  return (
    <FormDialog open title={farm ? 'Sửa nông trại' : 'Thêm nông trại'} onClose={onClose}
      initial={farm ? { name: farm.name, address: farm.address ?? '', manager: farm.manager ?? '', notes: farm.notes ?? '' } : {}}
      onSubmit={(v: FormValues) => onSubmit(farm
        ? { name: v.name, address: v.address, manager: v.manager, notes: v.notes }
        : { owner_id: v.owner_id, name: v.name, address: v.address, manager: v.manager, notes: v.notes })}
      fields={[
        ...(farm ? [] : [{ name: 'owner_id', label: 'Chủ sở hữu', type: 'select' as const, required: true, options: owners, help: users.isError ? 'Không tải được danh sách người dùng.' : 'Không đổi được sau khi tạo.' }]),
        { name: 'name', label: 'Tên nông trại', required: true }, { name: 'address', label: 'Địa chỉ' }, { name: 'manager', label: 'Người quản lý' },
        { name: 'notes', label: 'Ghi chú', type: 'textarea' },
      ]} />
  );
}

/** Tạo hoặc sửa ruộng; ruộng mới luôn thuộc chủ sở hữu của nông trại. */
export function PlotFormDialog({ plot, onClose, onSubmit }: { plot?: Plot; onClose(): void; onSubmit(body: Record<string, unknown>): Promise<unknown> }) {
  return (
    <FormDialog open title={plot ? 'Sửa ruộng' : 'Thêm ruộng'} onClose={onClose}
      initial={plot
        ? { name: plot.name, crop_type: plot.crop_type, area_ha: plot.area_ha === null ? '' : String(plot.area_ha), location_text: plot.location_text ?? '', soil_type: plot.soil_type ?? '', status: plot.status }
        : { crop_type: 'rice', status: 'active' }}
      onSubmit={(v: FormValues) => onSubmit({
        name: v.name, crop_type: v.crop_type, location_text: v.location_text, soil_type: v.soil_type, status: v.status,
        area_ha: v.area_ha === '' || v.area_ha === undefined ? null : Number(v.area_ha),
      })}
      fields={[
        { name: 'name', label: 'Tên ruộng', required: true }, { name: 'crop_type', label: 'Loại cây trồng', required: true },
        { name: 'area_ha', label: 'Diện tích (ha)', type: 'number' }, { name: 'location_text', label: 'Vị trí' },
        { name: 'soil_type', label: 'Loại đất' }, { name: 'status', label: 'Trạng thái', type: 'select', required: true, options: PLOT_STATUS },
      ]} />
  );
}
