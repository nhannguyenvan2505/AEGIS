import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { googleStartUrl } from '../../services/api';

WebBrowser.maybeCompleteAuthSession();

const GOOGLE_ERROR_MESSAGES: Record<string, string> = {
  google_not_configured:
    'Backend chưa cấu hình Google OAuth (AEGIS_GOOGLE_CLIENT_ID / SECRET).',
  account_disabled: 'Tài khoản của bạn hiện đang bị khóa hoặc ngừng hoạt động.',
  invalid_state: 'Phiên đăng nhập Google đã hết hạn hoặc không hợp lệ. Vui lòng thử lại.',
  google_auth_failed: 'Xác thực Google thất bại. Vui lòng thử lại.',
};

function queryStringParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return typeof value === 'string' ? value : '';
}

export async function requestGoogleExchangeCode(): Promise<string | null> {
  const redirectUri = Linking.createURL('auth-google');
  const startUrl = googleStartUrl(redirectUri);
  const result = await WebBrowser.openAuthSessionAsync(startUrl, redirectUri, {
    createTask: true,
    useProxyActivity: false,
    showInRecents: false,
  });
  if (result.type !== 'success' || !result.url) {
    return null;
  }

  const parsed = Linking.parse(result.url);
  const errCode = queryStringParam(parsed.queryParams?.error);
  if (errCode) {
    if (errCode === 'cancelled') return null;
    throw new Error(GOOGLE_ERROR_MESSAGES[errCode] ?? GOOGLE_ERROR_MESSAGES.google_auth_failed);
  }

  const code = queryStringParam(parsed.queryParams?.code);
  if (!code) {
    throw new Error(GOOGLE_ERROR_MESSAGES.google_auth_failed);
  }
  return code;
}
