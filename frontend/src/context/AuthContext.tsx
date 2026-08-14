import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { authApi, type UserInfo } from "../lib/auth";

type AuthState = {
  user: UserInfo | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<boolean>;
};

const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState(true);

  // On mount, try to restore session from existing cookies
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { user: u } = await authApi.me();
        if (!cancelled) setUser(u);
      } catch {
        // Try refresh
        try {
          const { user: u } = await authApi.refresh();
          if (!cancelled) setUser(u);
        } catch {
          if (!cancelled) setUser(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Silent background token refresh every 10 minutes (before 15m access token expiry)
  useEffect(() => {
    if (!user) return;
    const interval = setInterval(() => {
      authApi.refresh().then(({ user: u }) => setUser(u)).catch(() => undefined);
    }, 10 * 60 * 1000);
    return () => clearInterval(interval);
  }, [user]);

  const login = async (username: string, password: string) => {
    const { user: u } = await authApi.login(username, password);
    setUser(u);
  };

  const logout = async () => {
    try {
      await authApi.logout();
    } catch {
      /* ignore */
    }
    setUser(null);
  };

  const refresh = async (): Promise<boolean> => {
    try {
      const { user: u } = await authApi.refresh();
      setUser(u);
      return true;
    } catch {
      setUser(null);
      return false;
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}
