import { ApiError } from '../../core/api/errors';

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  const hint =
    e?.code === 'admin_unavailable'
      ? ' Backend cần chạy với MySQL (STORAGE_BACKEND=mysql).'
      : e?.status === 429 && e.retryAfter
        ? ` Thử lại sau ${e.retryAfter} giây.`
        : '';
  return (
    <div className={`error-box${onRetry ? ' error-panel' : ''}`} role="alert">
      {onRetry && (
        <span className="error-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22.61 16.95A5 5 0 0 0 18 10h-1.26a8 8 0 0 0-7.05-6M5 5a8 8 0 0 0 4 15h9a5 5 0 0 0 1.7-.3M1 1l22 22" />
          </svg>
        </span>
      )}
      <div>
        <strong>{e ? e.message : 'Đã xảy ra lỗi.'}</strong>
        {hint}
      </div>
      {e?.requestId && <div className="rid">Mã yêu cầu: {e.requestId}</div>}
      {onRetry && (
        <div style={{ marginTop: 10 }}>
          <button className="btn small" onClick={onRetry}>
            ↻ Thử lại
          </button>
        </div>
      )}
    </div>
  );
}

export function LoadingState({ rows = 4 }: { rows?: number }) {
  return (
    <div className="loading-panel" aria-busy="true" aria-label="Đang tải">
      <div className="loading-head" aria-hidden="true">
        <span className="spinner" />
        <span>Đang tải dữ liệu…</span>
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" />
      ))}
    </div>
  );
}

export function EmptyState({ children = 'Không có dữ liệu.' }: { children?: string }) {
  return (
    <div className="empty">
      <svg className="empty-art" viewBox="0 0 120 76" fill="none" aria-hidden="true">
        <ellipse cx="60" cy="62" rx="46" ry="9" fill="#E8F2EA" />
        <path d="M18 60c18-6 36-6 54-2s22 3 30 0" stroke="#B7D7C2" strokeWidth="2" strokeLinecap="round" />
        <circle cx="88" cy="22" r="8" fill="#F6DFC0" />
        <path d="M58 60V28" stroke="#0B7A54" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M58 44c0-9-7-15-17-15 0 9 7 15 17 15z" fill="#A9DFC0" stroke="#0B7A54" strokeWidth="2" strokeLinejoin="round" />
        <path d="M58 36c0-8 6.5-14 16-14 0 8.5-6.5 14-16 14z" fill="#75CE9F" stroke="#0B7A54" strokeWidth="2" strokeLinejoin="round" />
        <circle cx="58" cy="24" r="3" fill="#0B7A54" />
      </svg>
      <div>{children}</div>
    </div>
  );
}

/** Bắt buộc hiển thị ở mọi nơi có dữ liệu thiết bị/telemetry/dự báo mô phỏng. */
export function SimulatedDataBanner({ children }: { children?: string }) {
  return (
    <div className="notice info-banner" role="note">
      <strong>Dữ liệu mô phỏng.</strong> {children ?? 'Telemetry IoT hiện là mock/synthetic, chưa phải dữ liệu thực địa.'}
    </div>
  );
}
