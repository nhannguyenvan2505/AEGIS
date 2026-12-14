// Mã hành động ghi trong audit_logs -> câu tiếng Việt. Mã chưa có ở đây được hiện nguyên văn.
export const ACTIONS: Record<string, string> = {
  'admin.login': 'Đăng nhập trang quản trị',
  'admin.logout': 'Đăng xuất trang quản trị',
  'admin.change_password': 'Đổi mật khẩu (trang quản trị)',
  'auth.login': 'Đăng nhập ứng dụng',
  'auth.register_otp': 'Đăng ký bằng mã OTP',
  'auth.register_google': 'Đăng ký bằng Google',
  'auth.set_initial_password': 'Đặt mật khẩu lần đầu',
  'auth.change_password_otp': 'Đổi mật khẩu bằng mã OTP',
  'auth.password_reset': 'Đặt lại mật khẩu',
  'user.create': 'Tạo tài khoản',
  'user.update': 'Sửa tài khoản',
  'user.reset_password': 'Cấp mã đặt lại mật khẩu',
  'user.revoke_sessions': 'Buộc đăng xuất',
  user_role_changed: 'Đổi vai trò',
  'farm.create': 'Tạo nông trại',
  'farm.update': 'Sửa nông trại',
  'plot.create': 'Tạo thửa ruộng',
  'plot.update': 'Sửa thửa ruộng',
  'device.create': 'Thêm thiết bị',
  'device.update': 'Sửa thiết bị',
  'device.transfer': 'Chuyển thiết bị sang thửa khác',
  'device.release': 'Gỡ thiết bị',
  'device.remote_config': 'Cấu hình thiết bị từ xa',
  'iot.ingest': 'Nhập số đo thủ công',
  'iot.bind': 'Gắn thiết bị vào thửa',
  'iot.remote_config': 'Cấu hình thiết bị từ xa',
  'alert.status': 'Đổi trạng thái cảnh báo',
  'threshold.create': 'Thêm ngưỡng cảnh báo',
  'threshold.update': 'Sửa ngưỡng cảnh báo',
  'threshold.delete': 'Xóa ngưỡng cảnh báo',
  'disease.create': 'Thêm bệnh',
  'disease.update': 'Sửa bệnh',
  'disease.delete': 'Xóa bệnh',
  'recommendation.create': 'Thêm khuyến nghị',
  'recommendation.update': 'Sửa khuyến nghị',
  'recommendation.delete': 'Xóa khuyến nghị',
  'model.register': 'Đăng ký mô hình AI',
  'model.activate': 'Kích hoạt mô hình AI',
  'notification.broadcast': 'Gửi thông báo chung',
  'notification.resend': 'Gửi lại thông báo',
  'setting.update': 'Đổi cài đặt hệ thống',
  'training_image.review': 'Duyệt ảnh huấn luyện',
  'training_image.export': 'Tải bộ ảnh huấn luyện',
};

const TYPES: Record<string, string> = {
  user: 'Tài khoản', farm: 'Nông trại', plot: 'Thửa ruộng', device: 'Thiết bị', esp32: 'Thiết bị', alert: 'Cảnh báo',
  threshold: 'Ngưỡng cảnh báo', disease: 'Bệnh', recommendation: 'Khuyến nghị', model: 'Mô hình AI',
  notification: 'Thông báo', broadcast: 'Thông báo chung', setting: 'Cài đặt', analysis: 'Ảnh chẩn đoán',
};

export interface AuditRow {
  id: number; action: string; entity_type: string | null; entity_id: string | null; ip_address: string | null;
  details: unknown; created_at: string; user_email: string | null; target_email: string | null;
}

// Đăng nhập, đăng xuất, đổi mật khẩu: người thực hiện tác động lên chính tài khoản của mình.
const isSelfAction = (action: string) => action.startsWith('admin.') || action.startsWith('auth.');

export function describeTarget(row: AuditRow): string {
  if (isSelfAction(row.action)) return 'Chính tài khoản này';
  const type = row.entity_type ? (TYPES[row.entity_type] ?? row.entity_type) : '';
  if (row.target_email) return `${type}: ${row.target_email}`;
  const details = (typeof row.details === 'string' ? parse(row.details) : row.details) as Record<string, unknown> | null;
  const name = details?.disease_name ?? details?.title ?? details?.device_code;
  if (typeof name === 'string') return `${type}: ${name}`;
  if (!row.entity_id) return type || '—';
  if (row.entity_type === 'setting' || row.entity_type === 'esp32') return `${type}: ${row.entity_id}`;
  return `${type} #${row.entity_id.slice(0, 8)}`;
}

function parse(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}
