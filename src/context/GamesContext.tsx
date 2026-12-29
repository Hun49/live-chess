import { useEffect, type ReactNode } from 'react';
import { useGamesStore } from '@/store/useAppStore';
import { useAuth } from './AuthContext';

export function GamesProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const setUserId = useGamesStore((s) => s.setUserId);

  useEffect(() => {
    if (authLoading) return;
    setUserId(user?.id ?? null);
  }, [authLoading, user?.id, setUserId]);

  return <>{children}</>;
}

export function useGames() {
  const games = useGamesStore((s) => s.games);
  const loading = useGamesStore((s) => s.loading);
  const refresh = useGamesStore((s) => s.refresh);
  const saveGame = useGamesStore((s) => s.saveGame);
  const removeGame = useGamesStore((s) => s.removeGame);
  const renameGame = useGamesStore((s) => s.renameGame);
  return { games, loading, refresh, saveGame, removeGame, renameGame };
}
