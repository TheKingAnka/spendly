import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, setAuthEpoch } from '../lib/api';
import type { User } from '../lib/types';

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  currency: string;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  loginDemo: () => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (user: User) => void;
  patchUser: (patch: Partial<Pick<User, 'name' | 'currency' | 'theme'>>) => Promise<User>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** Materialise due recurring transactions before any page reads the data. */
async function syncRecurring(): Promise<void> {
  try {
    await api.post('/transactions/run-recurring');
  } catch {
    // Recurring rules are best-effort; a failure must never block sign-in.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const authGeneration = useRef(0);

  const bumpAuthGeneration = useCallback(() => {
    const next = authGeneration.current + 1;
    authGeneration.current = next;
    setAuthEpoch(next);
    return next;
  }, []);

  const invalidateSession = useCallback(() => {
    bumpAuthGeneration();
    setUserState(null);
  }, [bumpAuthGeneration]);

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      // Capture at the start: a sign-in that finishes during this request
      // must keep the user it just signed in.
      const generation = authGeneration.current;
      try {
        const response = await api.get<{ user: User | null }>('/auth/me');
        if (response.user) await syncRecurring();
        if (active && authGeneration.current === generation) setUserState(response.user);
      } catch {
        if (active && authGeneration.current === generation) setUserState(null);
      } finally {
        if (active) setLoading(false);
      }
    };
    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    // An expired or revoked session must send the user back to the sign-in page.
    // Ignore a late 401 from a request that started before the current sign-in.
    const onUnauthorized = (event: Event) => {
      const epoch = (event as CustomEvent<{ epoch?: number }>).detail?.epoch;
      if (epoch === undefined || epoch === authGeneration.current) invalidateSession();
    };
    window.addEventListener('spendly:unauthorized', onUnauthorized);
    return () => window.removeEventListener('spendly:unauthorized', onUnauthorized);
  }, [invalidateSession]);

  useEffect(() => {
    const preference = user?.theme ?? 'light';
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const apply = () => {
      const resolved = preference === 'system' ? (media.matches ? 'dark' : 'light') : preference;
      document.documentElement.dataset.theme = resolved;
      document.documentElement.style.colorScheme = resolved;
    };

    apply();
    if (preference !== 'system') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [user?.theme]);

  const login = useCallback(async (email: string, password: string) => {
    const response = await api.post<{ user: User }>('/auth/login', { email, password });
    // This sign-in is now the source of truth. Invalidate any bootstrap or
    // refresh response that started before it.
    const generation = bumpAuthGeneration();
    // A 401 from recurring sync invalidates the session; never restore it afterwards.
    await syncRecurring();
    if (authGeneration.current === generation) setUserState(response.user);
    return response.user;
  }, [bumpAuthGeneration]);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const response = await api.post<{ user: User }>('/auth/register', { name, email, password });
    bumpAuthGeneration();
    setUserState(response.user);
    return response.user;
  }, [bumpAuthGeneration]);

  const loginDemo = useCallback(async () => {
    const response = await api.post<{ user: User }>('/auth/demo');
    const generation = bumpAuthGeneration();
    await syncRecurring();
    if (authGeneration.current === generation) setUserState(response.user);
    return response.user;
  }, [bumpAuthGeneration]);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      bumpAuthGeneration();
      setUserState(null);
    }
  }, [bumpAuthGeneration]);

  const refresh = useCallback(async () => {
    const generation = authGeneration.current;
    const response = await api.get<{ user: User | null }>('/auth/me');
    if (authGeneration.current === generation) setUserState(response.user);
  }, []);

  const patchUser = useCallback(
    async (patch: Partial<Pick<User, 'name' | 'currency' | 'theme'>>) => {
      const generation = authGeneration.current;
      const response = await api.patch<{ user: User }>('/auth/profile', patch);
      if (authGeneration.current === generation) {
        // Merge only the fields this request changed. Two quick preference
        // saves must not let the older reply restore an older value.
        setUserState((current) =>
          current && current.id === response.user.id ? { ...current, ...patch } : response.user,
        );
      }
      return response.user;
    },
    [],
  );

  const setUser = useCallback(
    (nextUser: User) => {
      bumpAuthGeneration();
      setUserState(nextUser);
    },
    [bumpAuthGeneration],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      currency: user?.currency ?? 'USD',
      isAuthenticated: Boolean(user),
      login,
      register,
      loginDemo,
      logout,
      refresh,
      setUser,
      patchUser,
    }),
    [user, loading, login, register, loginDemo, logout, refresh, setUser, patchUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
