import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { authClient } from '@/lib/auth-client';

export interface AppUser {
  id: string;
  name: string;
  email: string;
  isAnonymous?: boolean;
  createdAt?: string | Date;
}

interface AuthContextValue {
  user: AppUser | null;
  loading: boolean;
  offline: boolean;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

let anonPromise: Promise<unknown> | null = null;

function ensureAnonymousSession() {
  if (!anonPromise) {
    anonPromise = authClient.signIn
      .anonymous()
      .catch((err) => {
        throw err;
      })
      .finally(() => {
        // Allow a later retry (e.g. after the server comes back) without looping.
        setTimeout(() => {
          anonPromise = null;
        }, 1500);
      });
  }
  return anonPromise;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isPending, refetch } = authClient.useSession();
  const [offline, setOffline] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);

  const userId = data?.user?.id ?? null;

  useEffect(() => {
    if (isPending || userId) {
      if (userId) setOffline(false);
      return;
    }
    let cancelled = false;
    setBootstrapping(true);
    ensureAnonymousSession()
      .then(() => {
        if (cancelled) return;
        setOffline(false);
        return refetch();
      })
      .catch(() => {
        if (!cancelled) setOffline(true);
      })
      .finally(() => {
        if (!cancelled) setBootstrapping(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isPending, userId, refetch]);

  const refresh = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const user = (data?.user as unknown as AppUser | undefined) ?? null;

  return <AuthContext.Provider value={{ user, loading: isPending || bootstrapping, offline, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
