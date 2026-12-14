import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { ApiError, exchangeGoogleCode, login, logout, me, register } from '../services/api';
import { tokenStorage } from '../services/tokenStorage';
import { pushRegistry } from '../features/push/pushClient';
import { readGoogleAvatar, saveGoogleAvatar } from '../features/profile/profileStorage';
import type { Session } from '../types/domain';

type AuthState = {
  session: Session | null;
  ready: boolean;
  error: string;
  pendingPasswordSetupToken: string | null;
  clearPendingPasswordSetup: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogleCode: (code: string) => Promise<{ isNewUser: boolean }>;
  signUp: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  expireSession: (token: string) => Promise<void>;
};
const Context = createContext<AuthState | null>(null);
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const currentSession = useRef<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [pendingPasswordSetupToken, setPendingPasswordSetupToken] = useState<string | null>(null);
  const clearPendingPasswordSetup = useCallback(() => {
    setPendingPasswordSetupToken(null);
  }, []);
  const expireSession = useCallback(async (token: string) => {
    if (currentSession.current?.access_token !== token) return;
    currentSession.current = null;
    setSession(null);
    setPendingPasswordSetupToken(null);
    setError('Phiên đã hết hiệu lực. Vui lòng đăng nhập lại.');
    await tokenStorage.clear();
  }, []);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await tokenStorage.get();
        if (token) {
          const result = await me(token);
          const googleAvatar = result.user.avatar_url ?? (await readGoogleAvatar(result.user.id));
          if (active) {
            currentSession.current = {
              access_token: token,
              user: { ...result.user, avatar_url: googleAvatar },
            };
            setSession(currentSession.current);
          }
        }
      } catch (err) {
        // An old token that the server no longer accepts is dropped quietly: the user simply
        // lands on the login screen. Only other failures (such as no network) are shown.
        if (err instanceof ApiError && err.status === 401) await tokenStorage.clear();
        else if (active)
          setError(err instanceof Error ? err.message : 'Không thể khôi phục phiên.');
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  async function completeSession(result: Session, setupToken: string | null = null) {
    try {
      await tokenStorage.set(result.access_token);
    } catch (err) {
      await logout(result.access_token).catch(() => {});
      throw err;
    }
    currentSession.current = result;
    setPendingPasswordSetupToken(setupToken);
    setError('');
    setSession(result);
  }
  async function signIn(email: string, password: string) {
    if (!ready) throw new Error('Đang khôi phục phiên. Vui lòng đợi.');
    const result = await login(email, password);
    await completeSession(result, null);
  }
  async function signInWithGoogleCode(code: string) {
    if (!ready) throw new Error('Đang khôi phục phiên. Vui lòng đợi.');
    const result = await exchangeGoogleCode(code);
    await saveGoogleAvatar(result.user.id, result.user.avatar_url).catch(() => {});
    // Google accounts, new or not, go straight into the app without being asked for a password.
    await completeSession({
      access_token: result.access_token,
      expires_at: result.expires_at,
      user: result.user,
    });
    return { isNewUser: false };
  }
  async function signUp(email: string, password: string) {
    await register(email, password);
  }
  async function signOut() {
    const departing = currentSession.current;
    if (departing) {
      // Release this device first, or it keeps receiving the departing account's alerts.
      await pushRegistry.release(departing.access_token).catch(() => {});
      try {
        await logout(departing.access_token);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 401)) throw err;
      }
    }
    if (currentSession.current !== departing) return;
    await tokenStorage.clear();
    currentSession.current = null;
    setPendingPasswordSetupToken(null);
    setSession(null);
    setError('');
  }
  return (
    <Context.Provider
      value={{
        session,
        ready,
        error,
        pendingPasswordSetupToken,
        clearPendingPasswordSetup,
        signIn,
        signInWithGoogleCode,
        signUp,
        signOut,
        expireSession,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useAuth() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing AuthProvider');
  return value;
}
