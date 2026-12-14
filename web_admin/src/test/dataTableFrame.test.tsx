import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DataTable } from '../shared/data-table/DataTable';

const columns = [{ header: 'Email', cell: (r: { id: number }) => String(r.id) }];

describe('DataTable keepFrame', () => {
  it('không có kết quả tìm kiếm thì vẫn giữ khung và hàng tiêu đề', () => {
    render(<DataTable keepFrame rows={[]} rowKey={(r) => r.id} columns={columns} empty="Không có người dùng nào khớp." />);
    expect(screen.getByRole('columnheader', { name: 'Email' })).toBeInTheDocument();
    expect(screen.getByText('Không có người dùng nào khớp.')).toBeInTheDocument();
  });

  it('khung bảng có ô tìm kiếm mang lớp giữ chiều cao cố định, ít dòng khớp cũng không co lại', () => {
    const { container } = render(<DataTable keepFrame rows={[{ id: 1 }]} rowKey={(r) => r.id} columns={columns} />);
    expect(container.querySelector('.table-wrap')).toHaveClass('fixed');
  });

  it('bảng thường vẫn thay bằng trạng thái rỗng', () => {
    render(<DataTable rows={[]} rowKey={(r: { id: number }) => r.id} columns={columns} empty="Chưa có." />);
    expect(screen.queryByRole('columnheader', { name: 'Email' })).not.toBeInTheDocument();
    expect(screen.getByText('Chưa có.')).toBeInTheDocument();
  });
});
