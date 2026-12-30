import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, type ReactNode } from "react";
import { api, type CreateGamePayload, type GameListItem, type SavedGame } from "@/lib/api";
import { useAuth } from "./AuthContext";

const GAMES_KEY = (userId: string | null) => ["games", userId ?? "anon"] as const;

export function GamesProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function useGames() {
  const { user, loading: authLoading } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id ?? null;

  const query = useQuery({
    queryKey: GAMES_KEY(userId),
    queryFn: () => api.listGames(),
    enabled: !authLoading && !!userId,
  });

  const createMutation = useMutation({
    mutationFn: (payload: CreateGamePayload) => api.createGame(payload),
    onSuccess: async (saved: SavedGame) => {
      queryClient.setQueryData<GameListItem[]>(GAMES_KEY(userId), (prev) => [
        saved,
        ...(prev ?? []).filter((g) => g.id !== saved.id),
      ]);
      await queryClient.invalidateQueries({ queryKey: ["games"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteGame(id),
    onSuccess: (_data, id) => {
      queryClient.setQueryData<GameListItem[]>(GAMES_KEY(userId), (prev) =>
        (prev ?? []).filter((g) => g.id !== id),
      );
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => api.renameGame(id, title),
    onSuccess: (updated) => {
      queryClient.setQueryData<GameListItem[]>(GAMES_KEY(userId), (prev) =>
        (prev ?? []).map((g) => (g.id === updated.id ? { ...g, title: updated.title } : g)),
      );
    },
  });

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: GAMES_KEY(userId) });
  }, [queryClient, userId]);

  const saveGame = useCallback(
    (payload: CreateGamePayload) => createMutation.mutateAsync(payload),
    [createMutation],
  );
  const removeGame = useCallback((id: string) => deleteMutation.mutateAsync(id), [deleteMutation]);
  const renameGame = useCallback(
    (id: string, title: string) => renameMutation.mutateAsync({ id, title }),
    [renameMutation],
  );

  return {
    games: query.data ?? [],
    loading: query.isPending && !!userId,
    refresh,
    saveGame,
    removeGame,
    renameGame,
  };
}
