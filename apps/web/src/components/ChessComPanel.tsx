import { chessComUsernameSchema } from "@repo/shared";
import { useForm } from "@tanstack/react-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Crown, Globe, RefreshCw, Search, Trash2, UserCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Modal, ProgressBar, Spinner } from "@/components/common";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api, type ChessComGameItem, type ChessComProfile } from "@/lib/api";
import { cn, timeAgo } from "@/lib/utils";

interface ChessComPanelProps {
  onSelectGame: (pgn: string, title: string) => void;
  compact?: boolean;
}

const TIME_CLASSES = ["all", "rapid", "blitz", "bullet", "daily"] as const;

export function ChessComPanel({ onSelectGame, compact = false }: ChessComPanelProps) {
  const { refresh: refreshAuth, offline, user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [activeUsername, setActiveUsername] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [extraGames, setExtraGames] = useState<ChessComGameItem[]>([]);
  const [timeClass, setTimeClass] = useState<(typeof TIME_CLASSES)[number]>("all");
  const [loadingPgnId, setLoadingPgnId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [mainPromptProfile, setMainPromptProfile] = useState<ChessComProfile | null>(null);
  const [settingMain, setSettingMain] = useState(false);

  const profilesQuery = useQuery({
    queryKey: ["chesscom-profiles", user?.id],
    queryFn: () => api.listChessComProfiles(),
    enabled: !!user,
    refetchInterval: (q) => {
      const profs = q.state.data?.profiles ?? [];
      return profs.some((p) => p.username === activeUsername && !p.backfillDone) ? 60_000 : false;
    },
  });

  const profiles = useMemo(
    () => profilesQuery.data?.profiles ?? [],
    [profilesQuery.data?.profiles],
  );
  const hasMain = profilesQuery.data?.hasMain ?? false;

  useEffect(() => {
    if (!activeUsername && profiles[0]) {
      setActiveUsername(profiles[0].username);
    } else if (
      activeUsername &&
      profiles.length > 0 &&
      !profiles.some((p) => p.username === activeUsername)
    ) {
      setActiveUsername(profiles[0]?.username ?? null);
    }
  }, [activeUsername, profiles]);

  const gamesQuery = useQuery({
    queryKey: ["chesscom-games", user?.id, activeUsername, timeClass],
    queryFn: () =>
      api.listChessComGames(activeUsername!, {
        limit: 100,
        offset: 0,
        timeClass: timeClass === "all" ? undefined : timeClass,
      }),
    enabled: !compact && !!user && !!activeUsername,
  });

  useEffect(() => {
    setExtraGames([]);
  }, [activeUsername, timeClass]);

  const games = [...(gamesQuery.data?.games ?? []), ...extraGames];
  const totalGames = gamesQuery.data?.total ?? 0;
  const activeProfile = profiles.find((p) => p.username === activeUsername) ?? null;

  const runSync = async (rawName: string) => {
    const parsed = chessComUsernameSchema.safeParse(rawName);
    if (!parsed.success) {
      setSyncError(parsed.error.issues[0]?.message ?? "Enter a valid Chess.com username.");
      return;
    }
    setSyncError(null);
    setSyncing(true);
    try {
      const res = await api.syncChessCom(parsed.data);
      setActiveUsername(res.profile.username);
      setExtraGames([]);
      await queryClient.invalidateQueries({ queryKey: ["chesscom-profiles"] });
      await queryClient.invalidateQueries({ queryKey: ["chesscom-games"] });
      toast(
        res.profile.backfillDone
          ? `Synced ${res.profile.displayName} · ${res.total} games`
          : `Loaded ${res.total} recent games · filling older archive slowly in background`,
        "success",
      );
      if (res.needsMainPrompt) {
        setMainPromptProfile(res.profile);
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Could not fetch from Chess.com");
    } finally {
      setSyncing(false);
    }
  };

  const syncForm = useForm({
    defaultValues: { username: "" },
    onSubmit: async ({ value }) => {
      await runSync(value.username);
      syncForm.reset();
    },
  });

  const confirmMain = async () => {
    if (!mainPromptProfile) return;
    setSettingMain(true);
    try {
      await api.setMainChessComProfile(mainPromptProfile.username);
      await queryClient.invalidateQueries({ queryKey: ["chesscom-profiles"] });
      await refreshAuth();
      toast(
        `${mainPromptProfile.displayName} saved as your main account (24h auto-sync on)`,
        "success",
      );
      setMainPromptProfile(null);
    } catch {
      toast("Could not set main account", "error");
    } finally {
      setSettingMain(false);
    }
  };

  const removeProfile = async (username: string) => {
    try {
      await api.deleteChessComProfile(username);
      await queryClient.invalidateQueries({ queryKey: ["chesscom-profiles"] });
      toast("Chess.com profile removed", "info");
    } catch {
      toast("Could not remove profile", "error");
    }
  };

  const loadMoreGames = async () => {
    if (!activeProfile) return;
    setLoadingMore(true);
    try {
      const res = await api.listChessComGames(activeProfile.username, {
        limit: 100,
        offset: games.length,
        timeClass: timeClass === "all" ? undefined : timeClass,
      });
      setExtraGames((prev) => [...prev, ...res.games]);
    } catch {
      toast("Could not load more games", "error");
    } finally {
      setLoadingMore(false);
    }
  };

  const openGame = async (g: ChessComGameItem) => {
    if (!activeUsername) return;
    setLoadingPgnId(g.gameId);
    try {
      const full = await api.getChessComGamePgn(activeUsername, g.gameId);
      onSelectGame(full.pgn, `${full.white} vs ${full.black}`);
    } catch {
      toast("Could not load game PGN", "error");
    } finally {
      setLoadingPgnId(null);
    }
  };

  if (offline || !user) {
    return (
      <div className="rounded-xl border border-warn/25 bg-warn/8 px-4 py-3 text-xs text-warn">
        Chess.com sync needs an active API session to store profiles and archives in D1.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Modal
        open={!!mainPromptProfile}
        onClose={() => setMainPromptProfile(null)}
        title="Save as main Live Chess account?"
      >
        {mainPromptProfile && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3 rounded-xl border border-line bg-bg-2 p-3.5">
              {mainPromptProfile.avatarUrl ? (
                <img
                  src={mainPromptProfile.avatarUrl}
                  alt=""
                  className="h-12 w-12 rounded-xl object-cover"
                />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <UserCheck size={22} />
                </span>
              )}
              <div className="min-w-0">
                <div className="truncate text-base font-extrabold text-ink">
                  {mainPromptProfile.displayName}
                </div>
                <div className="flex flex-wrap gap-x-2 text-[11px] text-muted">
                  {mainPromptProfile.ratings.rapid && (
                    <span>Rapid {mainPromptProfile.ratings.rapid}</span>
                  )}
                  {mainPromptProfile.ratings.blitz && (
                    <span>Blitz {mainPromptProfile.ratings.blitz}</span>
                  )}
                  {mainPromptProfile.ratings.bullet && (
                    <span>Bullet {mainPromptProfile.ratings.bullet}</span>
                  )}
                </div>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-muted">
              Is <span className="font-bold text-ink">{mainPromptProfile.displayName}</span> your
              main Chess.com account? If yes, Live Chess will migrate your profile name to{" "}
              <span className="font-semibold text-primary-2">{mainPromptProfile.displayName}</span>,
              keep all your history attached, and auto-sync new games every{" "}
              <span className="font-semibold text-ink">24 hours</span>.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                className="btn-primary flex-1"
                onClick={() => void confirmMain()}
                disabled={settingMain}
              >
                {settingMain ? <Spinner size={14} /> : <Crown size={15} />} Yes, save as main
                account
              </button>
              <button
                type="button"
                className="btn-soft flex-1"
                onClick={() => setMainPromptProfile(null)}
              >
                No, keep as guest lookup
              </button>
            </div>
          </div>
        )}
      </Modal>

      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          void syncForm.handleSubmit();
        }}
      >
        <syncForm.Field name="username">
          {(field) => (
            <div className="relative flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint"
              />
              <input
                id="chesscom-username"
                name="chesscom-username"
                className="input pl-9"
                placeholder={
                  hasMain
                    ? "Sync another username (guest lookup)…"
                    : "Enter your Chess.com username…"
                }
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => {
                  field.handleChange(e.target.value);
                  if (syncError) setSyncError(null);
                }}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
          )}
        </syncForm.Field>
        <syncForm.Subscribe selector={(s) => s.values.username}>
          {(username) => (
            <button
              type="submit"
              className="btn-primary shrink-0 px-4"
              disabled={syncing || !username.trim()}
            >
              {syncing ? <Spinner size={15} /> : <Globe size={15} />}
              {syncing ? "Fetching…" : "Fetch games"}
            </button>
          )}
        </syncForm.Subscribe>
      </form>
      {syncError && (
        <div className="rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-xs text-danger">
          {syncError}
        </div>
      )}

      {profiles.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {profiles.map((p) => {
            const active = p.username === activeUsername;
            return (
              <div
                key={p.username}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border pl-2.5 pr-1.5 py-1 text-[11.5px] font-medium transition-colors",
                  active
                    ? "border-ink bg-ink text-bg"
                    : "border-line-2 bg-surface text-muted hover:text-ink",
                )}
              >
                <button
                  type="button"
                  className="flex cursor-pointer items-center gap-1.5"
                  onClick={() => setActiveUsername(p.username)}
                >
                  {p.isMain ? (
                    <Crown size={12} className="text-primary" />
                  ) : (
                    <Globe size={11} className="text-faint" />
                  )}
                  <span>{p.displayName}</span>
                  <span
                    className={cn(
                      "rounded px-1 text-[9px] font-bold uppercase",
                      p.isMain ? "bg-primary text-primary-ink" : "bg-surface-2 text-faint",
                    )}
                  >
                    {p.isMain ? "Main" : "Guest"}
                  </span>
                </button>
                <button
                  type="button"
                  className="ml-0.5 cursor-pointer rounded-full p-0.5 text-faint hover:bg-danger/15 hover:text-danger"
                  onClick={() => void removeProfile(p.username)}
                  title={`Remove ${p.displayName}`}
                  aria-label={`Remove ${p.displayName}`}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {activeProfile && (
        <div className="rounded-xl border border-line bg-bg-2/80 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              {activeProfile.avatarUrl ? (
                <img
                  src={activeProfile.avatarUrl}
                  alt=""
                  className="h-9 w-9 shrink-0 rounded-lg object-cover"
                />
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-primary">
                  <Globe size={17} />
                </span>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-[13px] font-bold text-ink">
                    {activeProfile.displayName}
                  </span>
                  {!activeProfile.isMain && !hasMain && (
                    <button
                      type="button"
                      className="cursor-pointer text-[10.5px] font-semibold text-primary-2 hover:underline"
                      onClick={() => setMainPromptProfile(activeProfile)}
                    >
                      Set as main
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-2 text-[10.5px] text-faint">
                  <span>{activeProfile.gameCount} games cached</span>
                  {activeProfile.lastSyncedAt && (
                    <span>· synced {timeAgo(activeProfile.lastSyncedAt)}</span>
                  )}
                  {activeProfile.isMain && <span>· auto-sync every 24h</span>}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn-soft px-3 py-1.5 text-[11.5px]"
              onClick={() => void runSync(activeProfile.displayName)}
              disabled={syncing}
            >
              <RefreshCw size={13} className={syncing ? "animate-spin" : ""} /> Sync now
            </button>
          </div>

          {!activeProfile.backfillDone && activeProfile.totalArchives > 0 && (
            <div className="mt-2.5">
              <div className="mb-1 flex items-center justify-between text-[10.5px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Spinner size={11} className="text-primary" /> Slowly filling full archive in
                  background…
                </span>
                <span className="tabular-nums text-faint">
                  {activeProfile.backfillCursor}/{activeProfile.totalArchives} months
                </span>
              </div>
              <ProgressBar
                value={(activeProfile.backfillCursor / activeProfile.totalArchives) * 100}
              />
            </div>
          )}
        </div>
      )}

      {!compact && activeProfile && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {TIME_CLASSES.map((tc) => (
                <button
                  key={tc}
                  type="button"
                  onClick={() => setTimeClass(tc)}
                  className={cn(
                    "cursor-pointer rounded-md border px-2.5 py-1 text-[11px] font-medium capitalize transition-colors",
                    timeClass === tc
                      ? "border-ink bg-ink font-semibold text-bg"
                      : "border-line bg-surface text-muted hover:text-ink",
                  )}
                >
                  {tc}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-faint tabular-nums">{totalGames} games</span>
          </div>

          {gamesQuery.isPending && games.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted">
              <Spinner size={14} className="text-primary" /> Loading games…
            </div>
          ) : games.length === 0 ? (
            <div className="rounded-xl border border-line bg-bg-2/60 px-4 py-6 text-center text-xs text-faint">
              No games found for this filter yet.
            </div>
          ) : (
            <div className="flex max-h-[340px] flex-col gap-1.5 overflow-y-auto pr-1">
              {games.map((g) => {
                const isWhite = g.white.username.toLowerCase() === activeProfile.username;
                const won = (isWhite && g.result === "1-0") || (!isWhite && g.result === "0-1");
                const draw = g.result === "1/2-1/2";
                const opp = isWhite ? g.black : g.white;
                const me = isWhite ? g.white : g.black;
                return (
                  <button
                    key={g.gameId}
                    type="button"
                    onClick={() => void openGame(g)}
                    disabled={loadingPgnId === g.gameId}
                    className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-surface-3"
                  >
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-extrabold",
                        draw
                          ? "bg-surface-3 text-muted"
                          : won
                            ? "bg-primary/18 text-primary-2"
                            : "bg-danger/16 text-danger",
                      )}
                    >
                      {loadingPgnId === g.gameId ? (
                        <Spinner size={12} />
                      ) : draw ? (
                        "½"
                      ) : won ? (
                        "W"
                      ) : (
                        "L"
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-bold text-ink">
                        vs {opp.username}
                        {opp.rating ? (
                          <span className="ml-1 font-medium text-faint">({opp.rating})</span>
                        ) : null}
                      </span>
                      <span className="block truncate text-[10.5px] text-muted">
                        {isWhite ? "White" : "Black"}
                        {me.rating ? ` (${me.rating})` : ""} · {g.timeClass ?? "chess"} ·{" "}
                        {timeAgo(g.endTime)}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-md bg-bg-2 px-2 py-1 text-[10.5px] font-semibold text-primary-2">
                      Analyze
                    </span>
                  </button>
                );
              })}
              {games.length < totalGames && (
                <button
                  type="button"
                  className="btn-soft mt-1 w-full py-2 text-xs"
                  onClick={() => void loadMoreGames()}
                  disabled={loadingMore}
                >
                  {loadingMore ? <Spinner size={13} /> : null} Load more ({games.length}/
                  {totalGames})
                </button>
              )}
            </div>
          )}
        </>
      )}

      {!activeProfile && !syncing && (
        <p className="text-[11px] leading-relaxed text-faint">
          Uses Chess.com's free public API (no key needed). First sync loads your latest 100 games
          right away, then gently backfills older months via Cron.
        </p>
      )}
    </div>
  );
}
