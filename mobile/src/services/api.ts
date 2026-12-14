import type { Session, Analysis, HistoryFilters, HistoryPage } from '../types/domain';
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public requestId?: string,
    public retryAfter?: string,
  ) {
    super(message);
  }
}
export function apiBaseUrl(): string {
  const baseUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!baseUrl) throw new Error('Chưa cấu hình EXPO_PUBLIC_API_URL.');
  return baseUrl;
}
export async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
  timeout = 15000,
  timeoutMessage = 'Hết thời gian chờ. Kiểm tra lịch sử trước khi gửi lại ảnh.',
): Promise<T> {
  const baseUrl = apiBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const headers = new Headers(options.headers);
    if (!(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
    let data;
    try {
      data = response.status === 204 ? undefined : await response.json();
    } catch {
      if (response.ok)
        throw new ApiError(
          'Phản hồi máy chủ không đúng định dạng JSON.',
          response.status,
          'invalid_response',
        );
    }
    if (!response.ok)
      throw new ApiError(
        data?.error?.message ?? `Yêu cầu thất bại (${response.status}). Hãy thử tải lại.`,
        response.status,
        data?.error?.code,
        response.headers.get('X-Request-ID') ?? undefined,
        response.headers.get('Retry-After') ?? undefined,
      );
    return data as T;
  } catch (error) {
    if (controller.signal.aborted) throw new Error(timeoutMessage);
    if (error instanceof TypeError)
      throw new Error('Không kết nối được Backend. Kiểm tra mạng và địa chỉ API.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
export const login = (email: string, password: string) =>
  request<Session>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
  });
export type GoogleExchangeResult = Session & {
  is_new_user?: boolean;
  password_setup_token?: string;
};
export const googleStartUrl = (redirectUri: string) =>
  `${apiBaseUrl()}/auth/google/start?redirect_uri=${encodeURIComponent(redirectUri)}`;
export const exchangeGoogleCode = (code: string) =>
  request<GoogleExchangeResult>('/auth/google/exchange', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
export const setInitialGooglePassword = (
  token: string,
  setupToken: string,
  newPassword: string,
) =>
  request<{ success: boolean }>(
    '/auth/google/initial-password',
    {
      method: 'POST',
      body: JSON.stringify({ setup_token: setupToken, new_password: newPassword }),
    },
    token,
  );
export const register = (email: string, password: string) =>
  request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
  });
export type RegisterOtpRequestResult = {
  success: boolean;
  challenge_token: string;
  masked_email: string;
  expires_in: number;
  resend_after: number;
  delivery_mode: 'smtp' | 'dev_log' | 'test';
};
export type RegisterOtpConfirmResult = {
  success: boolean;
  user: {
    id: string;
    email: string;
    role: 'farmer';
    full_name?: string;
  };
};
export const requestRegisterOtp = (fullName: string, email: string, password: string) =>
  request<RegisterOtpRequestResult>('/auth/register/otp/request', {
    method: 'POST',
    body: JSON.stringify({
      full_name: fullName.trim() || undefined,
      email: email.trim(),
      password,
    }),
  });
export const confirmRegisterOtp = (challengeToken: string, otp: string) =>
  request<RegisterOtpConfirmResult>('/auth/register/otp/confirm', {
    method: 'POST',
    body: JSON.stringify({
      challenge_token: challengeToken,
      otp: otp.trim(),
    }),
  });
export const me = (token: string) => request<{ user: Session['user'] }>('/auth/me', {}, token);
export const logout = (token: string) => request('/auth/logout', { method: 'POST' }, token);
export const changePassword = (
  token: string,
  currentPassword: string,
  newPassword: string,
) =>
  request<{ success: boolean }>(
    '/auth/change-password',
    {
      method: 'POST',
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    },
    token,
  );
export type ChangePasswordOtpRequestResult = {
  success: boolean;
  masked_email: string;
  expires_in: number;
  resend_after: number;
  delivery_mode: 'smtp' | 'dev_log' | 'test';
};
export const requestChangePasswordOtp = (token: string) =>
  request<ChangePasswordOtpRequestResult>(
    '/auth/change-password/otp/request',
    { method: 'POST', body: JSON.stringify({}) },
    token,
  );
export const confirmChangePasswordOtp = (
  token: string,
  otp: string,
  newPassword: string,
) =>
  request<{ success: boolean }>(
    '/auth/change-password/otp/confirm',
    {
      method: 'POST',
      body: JSON.stringify({
        otp: otp.trim(),
        new_password: newPassword,
      }),
    },
    token,
  );
export const requestPasswordReset = (email: string) =>
  request<{ success: boolean; expires_in: number; resend_after: number }>(
    '/auth/forgot-password/request',
    { method: 'POST', body: JSON.stringify({ email: email.trim() }) },
  );
export const confirmPasswordReset = (email: string, otp: string, newPassword: string) =>
  request<{ success: boolean }>('/auth/forgot-password/confirm', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), otp: otp.trim(), new_password: newPassword }),
  });
export const history =(token: string, page = 1, filters: HistoryFilters = {}) => {
  const query = new URLSearchParams({ page: String(page), page_size: '20' });
  for (const [name, value] of Object.entries(filters)) if (value) query.set(name, value);
  return request<HistoryPage>(`/disease/analyses?${query}`, {}, token);
};
export type Recommendation = {
  id: number;
  title: string;
  recommendation_text: string;
  precautions: string | null;
  source_reference: string | null;
};
export const recommendations = (token: string, disease: string) =>
  request<{ items: Recommendation[] }>(
    `/disease/recommendations?disease=${encodeURIComponent(disease)}`,
    {},
    token,
  );
export const detail = (token: string, id: string) =>
  request<Analysis>(`/disease/analyses/${encodeURIComponent(id)}`, {}, token);
export const detect = (token: string, image: FormData) =>
  request<Analysis>('/disease/detect', { method: 'POST', body: image }, token, 90000);