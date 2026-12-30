import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ChevronRight,
  LayoutGrid,
  Play,
  ScanSearch,
  Swords,
} from "lucide-react";
import { useMemo } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Board } from "@/components/Board";
import { CoachAvatar } from "@/components/CoachAvatar";
import { Spinner } from "@/components/common";
import { useAuth } from "@/context/AuthContext";
import { useGames } from "@/context/GamesContext";
import { useSettings } from "@/context/SettingsContext";
import { TIER_LABELS, TIER_ORDER, getBand } from "@/engine/bot";
import { avg, greeting, timeAgo } from "@/lib/utils";

const PREVIEW_FEN = "1n4k1/5ppp/4p3/8/8/8/PPP2PPP/2KR4 w - - 0 17";

export default function HomePage() {
  const { user } = useAuth();
  const { games, loading } = useGames();
  const { settings } = useSettings();
  const navigate = useNavigate();

  const band = getBand(settings.lastBandId);
  const firstName = user?.name?.split(/\s+/)[0] ?? "Player";

  const stats = useMemo(() => {
    const training = games.filter((g) => g.type === "training");
    const analysis = games.filter((g) => g.type === "analysis");
    const accs: number[] = [];
    let blunders = 0;
    let blunderSides = 0;

    for (const g of games) {
      const s = g.summary;
      if (!s) continue;
      if (g.type === "training" && g.userColor && s.accuracy) {
        accs.push(g.userColor === "w" ? s.accuracy.w : s.accuracy.b);
      } else if (g.type === "analysis" && s.accuracy) {
        accs.push((s.accuracy.w + s.accuracy.b) / 2);
      }
      if (s.players) {
        if (g.type === "training" && g.userColor) {
          const p = g.userColor === "w" ? s.players.w : s.players.b;
          blunders += p?.counts?.blunder ?? 0;
          blunderSides += 1;
        } else if (g.type === "analysis") {
          blunders += (s.players.w?.counts?.blunder ?? 0) + (s.players.b?.counts?.blunder ?? 0);
          blunderSides += 2;
        }
      }
    }

    const avgAcc = accs.length ? avg(accs) : null;
    const trend = accs.length >= 6 ? avg(accs.slice(0, 5)) - avg(accs.slice(5, 10)) : null;
    return {
      total: games.length,
      trainingCount: training.length,
      analysisCount: analysis.length,
      avgAcc,
      trend,
      blundersPerGame: blunderSides ? blunders / blunderSides : null,
    };
  }, [games]);

  const recent = games.slice(0, 6);
  const date = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
  const coachBrief =
    stats.total === 0
      ? `Ready to climb past 1000, ${firstName}? Sync your Chess.com games, drill an opening branch, or challenge Stockfish 19.`
      : `${stats.total} session${stats.total === 1 ? "" : "s"} logged${stats.avgAcc !== null ? ` at ${Math.round(stats.avgAcc)}% avg accuracy` : ""}. Review your last mistake or drill an opening line next.`;

  return (
    <div className="mx-auto w-full max-w-[1380px] px-4 pt-6 pb-8 sm:px-6 lg:px-8">
      {/* ---------- Masthead Row ---------- */}
      <div className="mb-6 flex flex-col gap-4 border-b border-line pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="text-[12px] font-medium text-faint">
            {greeting()}, {firstName} · {date}
          </div>
          <h1 className="mt-1 text-[28px] leading-[1.12] font-bold tracking-[-0.03em] text-ink sm:text-[34px]">
            Your chess workstation.
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary px-4 py-2"
            onClick={() => void navigate({ to: "/train" })}
          >
            <Swords size={14} /> Train vs {band.isFullStrength ? "SF 19" : band.label}
          </button>
          <button
            type="button"
            className="btn-soft px-4 py-2"
            onClick={() => void navigate({ to: "/analyze" })}
          >
            <ScanSearch size={14} /> Analyze
          </button>
          <button
            type="button"
            className="btn-soft px-4 py-2"
            onClick={() => void navigate({ to: "/openings" })}
          >
            <BookOpen size={14} /> Openings
          </button>
          <button
            type="button"
            className="btn-soft px-4 py-2"
            onClick={() => void navigate({ to: "/setup" })}
          >
            <LayoutGrid size={14} /> Setup
          </button>
        </div>
      </div>

      {/* ---------- Asymmetric 12-Col Bento Grid ---------- */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left 7 cols: Coach brief + Recent sessions ledger */}
        <div className="flex flex-col gap-5 lg:col-span-7">
          <div className="card p-4 sm:p-5">
            <CoachAvatar
              flat
              mood={stats.total > 0 ? "happy" : "idle"}
              message={coachBrief}
              sublabel="Coach · Daily Briefing"
            />
          </div>

          <div className="card flex-1 overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="text-[13px] font-semibold text-ink">Recent sessions</span>
              <button
                type="button"
                onClick={() => void navigate({ to: "/history" })}
                className="inline-flex cursor-pointer items-center gap-0.5 text-[12px] font-medium text-muted hover:text-ink"
              >
                Full ledger <ChevronRight size={13} />
              </button>
            </div>

            {loading && recent.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-12 text-[12px] text-faint">
                <Spinner size={14} /> Loading sessions…
              </div>
            ) : recent.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
                <div className="text-[13px] font-semibold text-ink">No saved sessions yet</div>
                <p className="max-w-xs text-[12px] text-faint">
                  Analyze a game from PGN/Chess.com or finish a training match to populate your log.
                </p>
                <button
                  type="button"
                  className="btn-soft mt-1.5 px-3 py-1.5 text-[12px]"
                  onClick={() => void navigate({ to: "/analyze" })}
                >
                  <Play size={12} /> Open analyzer
                </button>
              </div>
            ) : (
              <div className="divide-y divide-line">
                {recent.map((g) => {
                  const acc = g.summary?.accuracy;
                  const mine =
                    g.type === "training" && g.userColor && acc
                      ? g.userColor === "w"
                        ? acc.w
                        : acc.b
                      : null;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => void navigate({ to: "/analyze", search: { game: g.id } })}
                      className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-surface-2"
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-bg-2 text-muted">
                        {g.type === "training" ? <Swords size={13} /> : <BarChart3 size={13} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink">
                          {g.title}
                        </span>
                        <span className="block truncate text-[11px] text-faint">
                          {g.type === "training" ? g.bandLabel || "Training" : "Analysis"}
                          {g.result && g.result !== "*" ? ` · ${g.result}` : ""}
                        </span>
                      </span>
                      {mine !== null ? (
                        <span className="hidden font-mono text-[12px] font-semibold text-primary-2 tabular-nums sm:block">
                          {Math.round(mine)}%
                        </span>
                      ) : acc ? (
                        <span className="hidden font-mono text-[11px] font-medium text-muted tabular-nums sm:block">
                          {Math.round(acc.w)}% / {Math.round(acc.b)}%
                        </span>
                      ) : null}
                      <span className="hidden text-[11px] text-faint tabular-nums sm:block">
                        {timeAgo(g.createdAt)}
                      </span>
                      <ChevronRight size={14} className="shrink-0 text-faint" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right 5 cols: Featured board + 2x2 hairline KPI matrix */}
        <div className="flex flex-col gap-5 lg:col-span-5">
          <div className="card overflow-hidden">
            <div className="grid grid-cols-2 border-b border-line">
              <div className="border-r border-line p-4">
                <div className="text-[11px] text-faint">Saved sessions</div>
                <div className="mt-1 text-[24px] leading-none font-bold tracking-[-0.03em] text-ink tabular-nums">
                  {stats.total}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] text-faint">Avg accuracy</div>
                <div className="mt-1 text-[24px] leading-none font-bold tracking-[-0.03em] text-ink tabular-nums">
                  {stats.avgAcc !== null ? `${Math.round(stats.avgAcc)}%` : "—"}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 border-b border-line">
              <div className="border-r border-line p-4">
                <div className="text-[11px] text-faint">Training games</div>
                <div className="mt-1 text-[24px] leading-none font-bold tracking-[-0.03em] text-ink tabular-nums">
                  {stats.trainingCount}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] text-faint">Blunders / game</div>
                <div className="mt-1 text-[24px] leading-none font-bold tracking-[-0.03em] text-ink tabular-nums">
                  {stats.blundersPerGame !== null ? stats.blundersPerGame.toFixed(1) : "—"}
                </div>
              </div>
            </div>
            <div className="p-4">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted">
                <span>
                  Active opponent:{" "}
                  <strong className="text-ink">
                    {band.isFullStrength ? "Full Strength" : band.label}
                  </strong>
                </span>
                <span className="font-mono font-semibold text-ink">
                  {band.isFullStrength ? "Best engine move" : `${band.expectedAccuracy}% acc`}
                </span>
              </div>
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                {TIER_ORDER.map((t) => (
                  <div
                    key={t}
                    style={{ width: `${band.probs[t] * 100}%`, background: TIER_LABELS[t].color }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="card flex items-center gap-4 p-4">
            <div className="w-[132px] shrink-0 sm:w-[152px]">
              <Board
                fen={PREVIEW_FEN}
                orientation="white"
                arrows={[{ from: "d1", to: "d8", color: "#059669" }]}
                movable="none"
                coords={false}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="section-title">Classic finish</div>
              <div className="mt-1 text-[15px] font-bold text-ink">17. Rd8#</div>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                Morphy's Opera Game ends with a deflected rook sacrifice. Open it in Analyze to see
                the Brilliant FX and Eval Graph.
              </p>
              <button
                type="button"
                className="btn-soft mt-3 px-3 py-1.5 text-[12px]"
                onClick={() => void navigate({ to: "/analyze" })}
              >
                Inspect game <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ---------- Bottom 3-Column Hairline Strip (zero extra card boxes) ---------- */}
      <div className="mt-6 grid divide-y divide-line border-t border-line pt-5 md:grid-cols-3 md:divide-x md:divide-y-0">
        <button
          type="button"
          onClick={() => void navigate({ to: "/analyze" })}
          className="group flex cursor-pointer items-start gap-3 py-3 text-left md:pr-6 md:py-1"
        >
          <ScanSearch size={18} className="mt-0.5 shrink-0 text-primary" />
          <span>
            <span className="flex items-center gap-1 text-[13.5px] font-semibold text-ink group-hover:underline">
              Game Review & Chess.com Sync <ArrowRight size={13} className="text-faint" />
            </span>
            <span className="mt-0.5 block text-[12px] text-muted">
              Two-pass Stockfish review, harmonic accuracy, Book/Great/Miss, and Try Again.
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => void navigate({ to: "/openings" })}
          className="group flex cursor-pointer items-start gap-3 py-3 text-left md:px-6 md:py-1"
        >
          <BookOpen size={18} className="mt-0.5 shrink-0 text-primary" />
          <span>
            <span className="flex items-center gap-1 text-[13.5px] font-semibold text-ink group-hover:underline">
              Opening Tree & Boss Matches <ArrowRight size={13} className="text-faint" />
            </span>
            <span className="mt-0.5 block text-[12px] text-muted">
              3,865 ECO lines grouped by branch with guided learn, quiz mastery, and live bot tests.
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => void navigate({ to: "/setup" })}
          className="group flex cursor-pointer items-start gap-3 py-3 text-left md:pl-6 md:py-1"
        >
          <LayoutGrid size={18} className="mt-0.5 shrink-0 text-primary" />
          <span>
            <span className="flex items-center gap-1 text-[13.5px] font-semibold text-ink group-hover:underline">
              Interactive Board Editor <ArrowRight size={13} className="text-faint" />
            </span>
            <span className="mt-0.5 block text-[12px] text-muted">
              Legal drag-and-drop plus click-square piece picker with keyboard shortcuts.
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}
