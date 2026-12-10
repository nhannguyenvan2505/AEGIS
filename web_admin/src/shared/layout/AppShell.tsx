import { NavLink, Outlet } from 'react-router-dom';
import { NAV } from '../../app/nav.config';
import { useAuth } from '../../core/auth/AuthContext';
import { Icon } from '../ui/Icon';

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || 'A';

export function AppShell() {
  const { user, logout } = useAuth();
  if (!user) return null;
  const display = user.full_name || user.email;
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="sprout" />
          </span>
          <div>
            <div className="brand-name">AEGIS</div>
            <div className="brand-sub">Quản trị hệ thống</div>
          </div>
        </div>
        <nav aria-label="Điều hướng chính">
          {NAV.map((group) => {
            const items = group.items.filter((i) => i.roles.includes(user.role));
            if (items.length === 0) return null;
            return (
              <div key={group.title}>
                <div className="group">{group.title}</div>
                {items.map((i) => (
                  <NavLink key={i.to} to={i.to} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
                    <Icon name={i.icon} />
                    {i.label}
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="side-foot">
          <Icon name="shield" />
          <span>AI nhận diện bệnh lúa và giám sát IoT</span>
        </div>
      </aside>
      <div className="main">
        <div className="topbar-wrap">
          <header className="topbar">
            <div className="topbar-context">
              <span className="context-icon" aria-hidden="true">
                <Icon name="dashboard" />
              </span>
              <span>Không gian quản trị</span>
            </div>
            <div className="spacer" />
            <div className="user-pill">
              <div className="avatar" aria-hidden="true">
                {initials(display)}
              </div>
              <div className="who">
                <strong>{display}</strong>
                <div className="small muted">{user.full_name ? `${user.email} · ${user.role}` : user.role}</div>
              </div>
            </div>
            <button className="btn secondary small" onClick={() => void logout()}>
              <Icon name="logout" />
              Đăng xuất
            </button>
          </header>
        </div>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
