import { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ApiError } from '../../../core/api/errors';
import { canAccess } from '../../../app/nav.config';
import { useAuth } from '../../../core/auth/AuthContext';
import { Icon } from '../../../shared/ui/Icon';

export default function LoginPage() {
  const { user, login } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/dashboard';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | Error | null>(null);

  // Chỉ quay lại trang cũ nếu vai trò vừa đăng nhập được phép vào.
  if (user) return <Navigate to={canAccess(from, user.role) ? from : '/dashboard'} replace />;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };

  const wait = error instanceof ApiError && error.status === 429 && error.retryAfter ? ` Thử lại sau ${error.retryAfter} giây.` : '';

  return (
    <div className="login">
      <aside className="login-aside" aria-hidden="true">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="sprout" />
          </span>
          <div>
            <strong className="brand-title">AEGIS</strong>
            <div className="brand-caption">QUẢN TRỊ HỆ THỐNG</div>
          </div>
        </div>
        <div className="login-hero-photo">
          <img src="/rice-field-morning.jpg" alt="" />
        </div>
        <div>
          <h2>Giám sát bệnh lúa bằng AI và IoT</h2>
          <p>Không gian quản lý dữ liệu đồng ruộng, thiết bị cảm biến và cảnh báo trong một nơi duy nhất.</p>
        </div>
        <ul>
          <li>
            <span className="dot">
              <Icon name="scan" />
            </span>
            <div>
              <strong>Gợi ý từ ảnh lá lúa</strong>
              <span>Theo dõi kết quả phân tích AI và độ tin cậy</span>
            </div>
          </li>
          <li>
            <span className="dot">
              <Icon name="wifi" />
            </span>
            <div>
              <strong>Quan sát số đo IoT</strong>
              <span>4 loại cảm biến và trạng thái kết nối mỗi ruộng</span>
            </div>
          </li>
          <li>
            <span className="dot">
              <Icon name="bell" />
            </span>
            <div>
              <strong>Ưu tiên cảnh báo & phân quyền</strong>
              <span>Nắm tình hình ruộng và lưu nhật ký mọi thao tác</span>
            </div>
          </li>
        </ul>
      </aside>
      <div className="login-main">
        <div className="login-box">
          <form className="card login-card" onSubmit={submit}>
            <div>
              <span className="login-pill">
                <Icon name="shield" />
                TRUY CẬP QUẢN TRỊ
              </span>
              <h1>AEGIS Admin</h1>
              <div className="muted sub">Đăng nhập bằng tài khoản quản trị.</div>
            </div>
            <label className="field">
              Email
              <input type="email" autoComplete="username" placeholder="admin@aegis.local" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="field">
              Mật khẩu
              <input type="password" autoComplete="current-password" placeholder="••••••••••••" required minLength={12} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {error && (
              <div className="error-box" role="alert">
                {error.message}
                {wait}
              </div>
            )}
            <button className="btn login-submit" type="submit" disabled={busy}>
              {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
            </button>
            <div className="login-note">Chỉ dành cho tài khoản được cấp quyền quản trị.</div>
          </form>
          <div className="login-foot">AEGIS · NỀN TẢNG GIÁM SÁT ĐỒNG RUỘNG</div>
        </div>
      </div>
    </div>
  );
}
