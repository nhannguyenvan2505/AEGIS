import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';

export interface Crumb {
  label: string;
  to?: string;
}

const HomeGlyph = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 10.5L12 3l9 7.5" />
    <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
  </svg>
);

/**
 * Nút quay lại cho mọi trang chức năng (trừ Tổng quan). Có lịch sử trong phiên thì lùi một bước
 * (bộ lọc dùng replace nên không làm đầy lịch sử); mở thẳng từ liên kết thì về trang cha (breadcrumb cuối có `to`) hoặc Tổng quan.
 */
function BackButton({ crumbs }: { crumbs?: Crumb[] }) {
  const navigate = useNavigate();
  const goBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) {
      navigate(-1);
      return;
    }
    const parent = [...(crumbs ?? [])].reverse().find((c) => c.to)?.to;
    navigate(parent ?? '/dashboard', { replace: true });
  };
  return (
    <button type="button" className="back-button" onClick={goBack} aria-label="Quay lại trang trước">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 18l-6-6 6-6" />
      </svg>
      Quay lại
    </button>
  );
}

export function PageHeader({ title, subtitle, crumbs, actions }: { title: string; subtitle?: string; crumbs?: Crumb[]; actions?: ReactNode }) {
  // Chỉ trang chi tiết (có trang cha trong breadcrumb) mới có nút quay lại; trang chính của menu thì dừng.
  const showBack = (crumbs ?? []).some((c) => c.to);
  return (
    <div className="page-header">
      <div>
        {showBack && <BackButton crumbs={crumbs} />}
        {crumbs ? (
          <nav className="breadcrumbs" aria-label="Đường dẫn">
            <span className="crumb-home">
              <HomeGlyph />
              Quản trị
            </span>
            {crumbs.map((c, i) => {
              const isLast = i === crumbs.length - 1;
              return (
                <span key={c.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span className="crumb-sep" aria-hidden="true">›</span>
                  {c.to ? <Link to={c.to}>{c.label}</Link> : <span className={isLast ? 'crumb-current' : undefined}>{c.label}</span>}
                </span>
              );
            })}
          </nav>
        ) : (
          <div className="breadcrumbs" aria-hidden="true">
            <span className="crumb-home">
              <HomeGlyph />
              Quản trị AEGIS
            </span>
          </div>
        )}
        <h1>{title}</h1>
        {subtitle && <div className="sub">{subtitle}</div>}
      </div>
      <div className="spacer" />
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}
