import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { USE_MOCK } from '../config/appConfig';
import { getSupabaseClient } from '../config/supabaseClient';

export interface AuthUser {
  id: string;
  email: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isMockAuth: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const MOCK_AUTH_STORAGE_KEY = 'cogxar_mock_user';

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Manages authentication state via Supabase Auth (or local mock session when VITE_USE_MOCK=true).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (USE_MOCK) {
      try {
        const raw = sessionStorage.getItem(MOCK_AUTH_STORAGE_KEY);
        if (raw) {
          setUser(JSON.parse(raw) as AuthUser);
        } else {
          // Auto-create no user until login or allow login screen to work
          setUser(null);
        }
      } catch {
        setUser(null);
      }
      setLoading(false);
      return;
    }

    let active = true;
    const supabase = getSupabaseClient();

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        const sessionUser = data.session?.user;
        setUser(
          sessionUser
            ? { id: sessionUser.id, email: sessionUser.email ?? 'operator@cogxar' }
            : null,
        );
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
        setLoading(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const sessionUser = session?.user;
      setUser(
        sessionUser
          ? { id: sessionUser.id, email: sessionUser.email ?? 'operator@cogxar' }
          : null,
      );
      setLoading(false);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      return { error: 'Please enter both email and password.' };
    }

    if (USE_MOCK) {
      const mockUser: AuthUser = { id: 'mock-operator', email: trimmedEmail };
      sessionStorage.setItem(MOCK_AUTH_STORAGE_KEY, JSON.stringify(mockUser));
      setUser(mockUser);
      return { error: null };
    }

    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: trimmedEmail,
      password,
    });

    if (error) {
      return { error: error.message };
    }

    if (data.user) {
      setUser({ id: data.user.id, email: data.user.email ?? trimmedEmail });
    }
    return { error: null };
  }, []);

  const signOut = useCallback(async () => {
    if (USE_MOCK) {
      sessionStorage.removeItem(MOCK_AUTH_STORAGE_KEY);
      setUser(null);
      return;
    }

    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isMockAuth: USE_MOCK,
      signIn,
      signOut,
    }),
    [user, loading, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * Accesses the current authentication context.
 */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
