import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Globe,
  RotateCcw,
  ScanSearch,
} from "lucide-react";
import { Chess } from "chess.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Board } from "@/components/Board";
import { Segmented, Spinner } from "@/components/common";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api, type ChessComProfile, type PersonalExplorerResponse } from "@/lib/api";
import { cn } from "@/lib/utils";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export function PersonalExplorer() {
  const { user, offline } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [profiles, setProfiles] = useState<ChessComProfile[]>([]);
  const [username, setUsername] = useState<string>("");
  const [side, setSide] = useState<"all" | "w" | "b">("all");
  const [moves, setMoves] = useState<string[]>([]);
  const [data, setData] = useState<PersonalExplorerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [openingId, setOpeningId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    void api
      .listChessComProfiles()
      .then((res) => {
        setProfiles(res.profiles);
        if (res.profiles[0]) setUsername(res.profiles[0].username);
        else setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [user]);

  const loadExplorer = useCallback(async (u: string, s: "all" | "w" | "b", m: string[]) => {
    if (!u) return;
    setLoading(true);
    try {
      const res = await api.getPersonalExplorer({ username: u, side: s, moves: m });
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (username) void loadExplorer(username, side, moves);
  }, [username, side, moves, loadExplorer]);

  const boardFen = useMemo(() => {
    try {
      const ch = new Chess();
      for (const san of moves) ch.move(san);
      return ch.fen();
    } catch {
      return START_FEN;
    }
  }, [moves]);

  const inspectGame = async (gameId: string) => {
    if (!username) return;
    setOpeningId(gameId);
    try {
      const full = await api.getChessComGamePgn(username, gameId);
      const saved = await api.createGame({
        type: "analysis",
        title: `${full.white} vs ${full.black}`,
        pgn: full.pgn,
        result: full.result,
      });
      void navigate({ to: "/analyze", search: { game: saved.id } });
    } catch {
      toast("Could not open game", "error");
    } finally {
      setOpeningId(null);
    }
  };

  if (offline || !user) {
    return (
      <div className="card mx-auto max-w-md px-6 py-10 text-center">
        <div className="text-sm font-semibold text-ink">Personal Explorer is offline</div>
        <p className="mt-1 text-xs text-muted">
          Start the API (`pnpm dev`) to query your synced Chess.com games.
        </p>
      </div>
    );
  }

  if (!loading && profiles.length === 0) {
    return (
      <div className="card mx-auto flex max-w-lg flex-col items-center gap-3 px-6 py-14 text-center">
        <Globe size={24} className="text-primary" />
        <div className="text-[15px] font-bold text-ink">No Chess.com account synced yet</div>
        <p className="max-w-sm text-xs leading-relaxed text-muted">
          Sync your Chess.com username in Analyze or Settings to see your real win/draw/loss rates
          by opening branch and spot your biggest opening leaks.
        </p>
        <button
          type="button"
          className="btn-primary mt-1 px-4 py-2 text-xs"
          onClick={() => void navigate({ to: "/analyze" })}
        >
          Sync Chess.com games
        </button>
      </div>
    );
  }

  const winPct = data && data.totalGames ? Math.round((data.wins / data.totalGames) * 100) : 0;
  const drawPct = data && data.totalGames ? Math.round((data.draws / data.totalGames) * 100) : 0;
  const lossPct = data && data.totalGames ? Math.round((data.losses / data.totalGames) * 100) : 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Controls bar */}
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="explorer-profile"
            className="text-[11px] font-semibold tracking-wider text-faint uppercase"
          >
            Account
          </label>
          <select
            id="explorer-profile"
            name="explorer-profile"
            className="input w-auto py-1.5 text-xs"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              setMoves([]);
            }}
          >
            {profiles.map((p) => (
              <option key={p.username} value={p.username}>
                {p.displayName} ({p.gameCount})
              </option>
            ))}
          </select>
          <Segmented<"all" | "w" | "b">
            options={[
              { value: "all", label: "All" },
              { value: "w", label: "As White" },
              { value: "b", label: "As Black" },
            ]}
            value={side}
            onChange={(v) => {
              setSide(v);
              setMoves([]);
            }}
          />
        </div>
        <div className="text-[11.5px] text-muted tabular-nums">
          {data
            ? `${data.scannedGames ?? data.totalGames} games indexed · ${data.totalGames} match line`
            : "Loading…"}
        </div>
      </div>

      {/* Main layout */}
      <div className="grid items-start gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <div className="card p-3">
            <Board
              fen={boardFen}
              orientation={side === "b" ? "black" : "white"}
              movable="none"
              coords
            />
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  className="icon-btn h-8 w-8"
                  disabled={moves.length === 0}
                  onClick={() => setMoves((m) => m.slice(0, -1))}
                  aria-label="Step back"
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn h-8 w-8"
                  disabled={moves.length === 0}
                  onClick={() => setMoves([])}
                  aria-label="Reset line"
                >
                  <RotateCcw size={14} />
                </button>
              </div>
              <button
                type="button"
                className="btn-soft px-2.5 py-1.5 text-[11px]"
                onClick={() => void navigate({ to: "/analyze", search: { fen: boardFen } })}
              >
                <ScanSearch size={12} /> Analyze position
              </button>
            </div>
          </div>

          {data && data.leaks.length > 0 && (
            <div className="card overflow-hidden">
              <div className="flex items-center gap-1.5 border-b border-line px-4 py-2.5 text-[12px] font-semibold text-ink">
                <AlertTriangle size={13} className="text-danger" /> Opening Leak Radar
              </div>
              <div className="divide-y divide-line">
                {data.leaks.map((lk) => (
                  <button
                    key={`${lk.side}:${lk.sanLine}`}
                    type="button"
                    onClick={() => {
                      setSide(lk.side);
                      setMoves(lk.moves);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-surface-2/60"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono text-[11.5px] font-semibold text-ink">
                        {lk.sanLine}
                      </div>
                      <div className="text-[10.5px] text-faint">
                        {lk.side === "w" ? "White" : "Black"} · {lk.games} games ({lk.losses}L /{" "}
                        {lk.wins}W)
                      </div>
                    </div>
                    <span className="chip shrink-0 border-danger/30 bg-danger/10 text-[10px] font-bold text-danger tabular-nums">
                      {lk.lossPct}% loss
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          {/* Breadcrumb + summary */}
          <div className="card p-4">
            <div className="mb-2.5 flex flex-wrap items-center gap-1 text-[11.5px] font-semibold text-faint">
              <button
                type="button"
                className="cursor-pointer hover:text-ink"
                onClick={() => setMoves([])}
              >
                Start
              </button>
              {moves.map((san, idx) => (
                <span key={`${san}-${idx}`} className="inline-flex items-center gap-1">
                  <ChevronRight size={12} />
                  <button
                    type="button"
                    className={cn(
                      "cursor-pointer font-mono hover:text-ink",
                      idx === moves.length - 1 && "text-ink",
                    )}
                    onClick={() => setMoves(moves.slice(0, idx + 1))}
                  >
                    {idx % 2 === 0 ? `${idx / 2 + 1}. ` : ""}
                    {san}
                  </button>
                </span>
              ))}
            </div>

            {data && data.totalGames > 0 && (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px]">
                  <span className="font-semibold text-ink tabular-nums">
                    {data.totalGames} games · <span className="text-primary-2">{winPct}% W</span> /{" "}
                    <span className="text-muted">{drawPct}% D</span> /{" "}
                    <span className="text-danger">{lossPct}% L</span>
                  </span>
                  {data.avgOppRating && (
                    <span className="text-[11px] text-faint">Avg opp {data.avgOppRating}</span>
                  )}
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-3">
                  <div className="bg-primary" style={{ width: `${winPct}%` }} />
                  <div className="bg-zinc-400" style={{ width: `${drawPct}%` }} />
                  <div className="bg-danger" style={{ width: `${lossPct}%` }} />
                </div>
              </div>
            )}
          </div>

          {/* Next moves table */}
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5 text-[12px] font-semibold text-ink">
              <span>Moves played from here</span>
              {loading && <Spinner size={13} />}
            </div>
            {data && data.moves.length > 0 ? (
              <div className="divide-y divide-line">
                {data.moves.map((m) => (
                  <button
                    key={m.san}
                    type="button"
                    onClick={() => setMoves((prev) => [...prev, m.san])}
                    className="grid w-full cursor-pointer grid-cols-[72px_72px_minmax(0,1fr)_56px] items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-2/60"
                  >
                    <span className="font-mono text-[13px] font-bold text-ink">{m.san}</span>
                    <span className="text-[11.5px] text-muted tabular-nums">{m.games} g</span>
                    <div className="flex h-2 overflow-hidden rounded-full bg-surface-3">
                      <div
                        className="bg-primary"
                        style={{ width: `${m.winPct}%` }}
                        title={`Win ${m.winPct}%`}
                      />
                      <div
                        className="bg-zinc-400"
                        style={{ width: `${m.drawPct}%` }}
                        title={`Draw ${m.drawPct}%`}
                      />
                      <div
                        className="bg-danger"
                        style={{ width: `${m.lossPct}%` }}
                        title={`Loss ${m.lossPct}%`}
                      />
                    </div>
                    <span className="text-right font-mono text-[11px] font-semibold text-muted tabular-nums">
                      {m.winPct}% W
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="px-4 py-10 text-center text-xs text-faint">
                No further moves recorded from this position.
              </div>
            )}
          </div>

          {/* Recent matching games */}
          {data && data.sampleGames.length > 0 && (
            <div className="card overflow-hidden">
              <div className="border-b border-line px-4 py-2.5 text-[12px] font-semibold text-ink">
                Matching games
              </div>
              <div className="divide-y divide-line">
                {data.sampleGames.map((g) => (
                  <div key={g.gameId} className="flex items-center justify-between gap-2 px-4 py-2">
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-semibold text-ink">
                        vs {g.oppName}{" "}
                        {g.oppRating ? (
                          <span className="font-normal text-faint">({g.oppRating})</span>
                        ) : null}
                      </div>
                      <div className="text-[10.5px] text-faint">
                        {g.userColor === "w" ? "White" : "Black"} ·{" "}
                        <span
                          className={
                            g.outcome === "win"
                              ? "text-primary-2"
                              : g.outcome === "loss"
                                ? "text-danger"
                                : "text-muted"
                          }
                        >
                          {g.outcome.toUpperCase()}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-soft px-2.5 py-1 text-[11px]"
                      onClick={() => void inspectGame(g.gameId)}
                      disabled={openingId === g.gameId}
                    >
                      {openingId === g.gameId ? <Spinner size={12} /> : <ScanSearch size={12} />}{" "}
                      Review
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
