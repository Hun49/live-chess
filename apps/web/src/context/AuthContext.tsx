import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { authClient } from "@/lib/auth-client";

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isPending, error: sessionError, refetch } = authClient.useSession();
  const [offline, setOffline] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const attemptedAnonRef = useRef(false);

  const userId = data?.user?.id ?? null;

  useEffect(() => {
    if (isPending) return;
    if (userId) {
      attemptedAnonRef.current = false;
      setOffline(false);
      return;
    }
    if (sessionError) {
      setOffline(true);
      return;
    }
    if (attemptedAnonRef.current) return;
    attemptedAnonRef.current = true;

    let cancelled = false;
    setBootstrapping(true);
    void authClient.signIn
      .anonymous()
      .then((res) => {
        if (cancelled) return;
        if (res.error) {
          setOffline(true);
          return;
        }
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
  }, [isPending, userId, sessionError, refetch]);

  const refresh = useCallback(async () => {
    attemptedAnonRef.current = false;
    await refetch();
  }, [refetch]);

  const user = (data?.user as unknown as AppUser | undefined) ?? null;

  return (
    <AuthContext.Provider value={{ user, loading: isPending || bootstrapping, offline, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
