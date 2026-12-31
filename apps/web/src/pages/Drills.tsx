import {
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Cpu,
  Flame,
  Lightbulb,
  Radar,
  RotateCcw,
  ScanSearch,
  SkipForward,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { Chess } from "chess.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Board } from "@/components/Board";
import { CoachAvatar, type CoachMood } from "@/components/CoachAvatar";
import { PlayerInsightsView } from "@/components/PlayerInsightsView";
import { WeaknessScannerPanel } from "@/components/WeaknessScannerPanel";
import { ProgressBar, Segmented, Spinner } from "@/components/common";
import { useAuth } from "@/context/AuthContext";
import { useEngine } from "@/context/EngineContext";
import { useToast } from "@/context/ToastContext";
import starterDrillsData from "@/data/starter-drills.json";
import {
  computeThreatRadar,
  legalDests,
  pvLineText,
  pvToSan,
  uciToSan,
} from "@/engine/chess-utils";
import { buildDrillSpokenLine } from "@/engine/coach-script";
import { formatScore } from "@/engine/metrics";
import type { EvalResult } from "@/engine/types";
import { api, type BlunderDrillItem, type DrillCategory, type WeaknessReport } from "@/lib/api";
import { playSound } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { DRILL_CATEGORY_META } from "@/lib/weakness";

type DrillTab = "insights" | "my" | "starter";
type DrillFilter = "due" | "all" | "blunder" | "miss" | "mastered";
type CatFilter = "all" | DrillCategory;

interface StarterDrill {
  id: string;
  theme: string;
  category: DrillCategory;
  title: string;
  fenBefore: string;
  bestSan: string;
  bestUci: string;
  color: "w" | "b";
  hint: string;
}

const STARTER_DRILLS = starterDrillsData as StarterDrill[];

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function DrillsPage() {
  const { user, offline } = useAuth();
  const { engine, status: engineStatus } = useEngine();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [tab, setTab] = useState<DrillTab>("insights");
  const [scanReport, setScanReport] = useState<WeaknessReport | null>(null);
  const [previewBlunder, setPreviewBlunder] = useState(false);
  const [drills, setDrills] = useState<BlunderDrillItem[]>([]);
  const [stats, setStats] = useState<{
    total: number;
    due: number;
    mastered: number;
    accuracy: number | null;
  }>({
    total: 0,
    due: 0,
    mastered: 0,
    accuracy: null,
  });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<DrillFilter>("due");
  const [catFilter, setCatFilter] = useState<CatFilter>("all");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState<"solving" | "wrong" | "solved" | "revealed">("solving");
  const [lastWrongSan, setLastWrongSan] = useState<string | null>(null);
  const [hintStep, setHintStep] = useState<0 | 1 | 2>(0);
  const [failedThisTry, setFailedThisTry] = useState(false);
  const [showRadar, setShowRadar] = useState(false);
  const [orientationOverride, setOrientationOverride] = useState<"white" | "black" | null>(null);
  const [fxSquare, setFxSquare] = useState<{
    square: string;
    kind: "brilliant" | "error";
    nonce: number;
  } | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null);

  // Inline Stockfish analysis & free exploration inside Drills
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [exploreMode, setExploreMode] = useState(false);
  const [exploreFen, setExploreFen] = useState<string | null>(null);
  const [engineEval, setEngineEval] = useState<EvalResult | null>(null);
  const [evalBusy, setEvalBusy] = useState(false);

  // Woodpecker timed sprint state
  const [sprint, setSprint] = useState<{
    queue: string[];
    idx: number;
    solvedClean: number;
    startedAt: number;
    elapsedSec: number;
    done: boolean;
  } | null>(null);
  const errTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadDrills = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.listDrills();
      setDrills(res.drills);
      setStats(res.stats);
      setFilter((prev) =>
        prev === "due" && res.stats.due === 0 && res.stats.total > 0 ? "all" : prev,
      );
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadDrills();
  }, [loadDrills]);

  const sprintRunning = !!sprint && !sprint.done;
  useEffect(() => {
    if (!sprintRunning) return;
    const id = setInterval(() => {
      setSprint((prev) =>
        prev && !prev.done
          ? { ...prev, elapsedSec: Math.floor((Date.now() - prev.startedAt) / 1000) }
          : prev,
      );
    }, 1000);
    return () => clearInterval(id);
  }, [sprintRunning]);

  useEffect(() => {
    return () => {
      if (errTimerRef.current) clearTimeout(errTimerRef.current);
    };
  }, []);

  // Normalize active list across My Games vs Starter Pack
  const myFiltered = useMemo(() => {
    const now = Date.now();
    return drills.filter((d) => {
      if (catFilter !== "all" && (d.category ?? "tactics") !== catFilter) return false;
      if (filter === "due") return !d.mastered && d.nextDueAt <= now;
      if (filter === "mastered") return d.mastered;
      if (filter === "blunder") return d.classification === "blunder";
      if (filter === "miss") return d.classification === "miss";
      return true;
    });
  }, [drills, filter, catFilter]);

  const starterFiltered = useMemo(() => {
    if (catFilter === "all") return STARTER_DRILLS;
    return STARTER_DRILLS.filter((d) => d.category === catFilter);
  }, [catFilter]);

  const queueItems = tab === "starter" ? starterFiltered : myFiltered;

  const activeStarter = useMemo(() => {
    if (tab !== "starter") return null;
    if (activeId)
      return STARTER_DRILLS.find((d) => d.id === activeId) ?? starterFiltered[0] ?? null;
    return starterFiltered[0] ?? null;
  }, [tab, activeId, starterFiltered]);

  const activeMy = useMemo(() => {
    if (tab !== "my") return null;
    if (sprint && !sprint.done)
      return drills.find((d) => d.id === sprint.queue[sprint.idx]) ?? null;
    if (activeId) return drills.find((d) => d.id === activeId) ?? null;
    return myFiltered[0] ?? null;
  }, [tab, sprint, drills, activeId, myFiltered]);

  const active = tab === "starter" ? activeStarter : activeMy;
  const blunderPreviewInfo = useMemo(() => {
    if (!previewBlunder || !activeMy || !activeMy.playedUci || activeMy.playedUci.length < 4) {
      return null;
    }
    try {
      const ch = new Chess(activeMy.fenBefore);
      const mv = ch.move({
        from: activeMy.playedUci.slice(0, 2),
        to: activeMy.playedUci.slice(2, 4),
        promotion: activeMy.playedUci[4] || undefined,
      });
      if (!mv) return null;
      return {
        fen: ch.fen(),
        from: mv.from,
        to: mv.to,
      };
    } catch {
      return null;
    }
  }, [previewBlunder, activeMy]);
  const boardFen =
    exploreMode && exploreFen
      ? exploreFen
      : blunderPreviewInfo
        ? blunderPreviewInfo.fen
        : (active?.fenBefore ?? "");

  const resetTurn = useCallback(() => {
    setStatus("solving");
    setLastWrongSan(null);
    setHintStep(0);
    setFailedThisTry(false);
    setOrientationOverride(null);
    setFxSquare(null);
    setPendingPromo(null);
    setPreviewBlunder(false);
    setShowAnalysis(false);
    setExploreMode(false);
    setExploreFen(null);
    setEngineEval(null);
  }, []);

  const selectDrill = useCallback(
    (id: string) => {
      setSprint(null);
      setActiveId(id);
      resetTurn();
    },
    [resetTurn],
  );

  // Live inline Stockfish evaluation whenever the Analysis drawer is opened
  useEffect(() => {
    if (!showAnalysis || !boardFen || !engine || engineStatus !== "ready") return;
    let alive = true;
    const ctrl = new AbortController();
    setEvalBusy(true);
    engine
      .evaluate(boardFen, { depth: 15, multipv: 3, signal: ctrl.signal })
      .then((res) => {
        if (!alive || res.cancelled) return;
        setEngineEval(res);
        setEvalBusy(false);
      })
      .catch(() => {
        if (alive) setEvalBusy(false);
      });
    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [showAnalysis, boardFen, engine, engineStatus]);

  const startWoodpecker = () => {
    const pool =
      tab === "starter"
        ? starterFiltered
        : myFiltered.length
          ? myFiltered
          : drills.filter((d) => !d.mastered);
    if (!pool.length) {
      toast("No drills queued yet — try Starter Pack or scan 100 games", "info");
      return;
    }
    const queue = pool.slice(0, 20).map((d) => d.id);
    setSprint({ queue, idx: 0, solvedClean: 0, startedAt: Date.now(), elapsedSec: 0, done: false });
    setActiveId(queue[0]);
    resetTurn();
  };

  const advance = useCallback(() => {
    if (sprint && !sprint.done) {
      const nextIdx = sprint.idx + 1;
      if (nextIdx >= sprint.queue.length) {
        setSprint({ ...sprint, done: true });
        return;
      }
      setSprint({ ...sprint, idx: nextIdx });
      setActiveId(sprint.queue[nextIdx]);
      resetTurn();
      return;
    }
    if (!active || queueItems.length <= 1) {
      resetTurn();
      return;
    }
    const curIdx = queueItems.findIndex((d) => d.id === active.id);
    const next = queueItems[(curIdx + 1) % queueItems.length];
    if (next) {
      setActiveId(next.id);
      resetTurn();
    }
  }, [sprint, active, queueItems, resetTurn]);

  const recordMyAttempt = useCallback(async (drillId: string, correct: boolean) => {
    try {
      const { drill: updated } = await api.recordDrillAttempt(drillId, correct);
      setDrills((prev) => {
        const next = prev.map((d) => (d.id === updated.id ? updated : d));
        const now = Date.now();
        const due = next.filter((d) => !d.mastered && d.nextDueAt <= now).length;
        const mastered = next.filter((d) => d.mastered).length;
        const att = next.reduce((a, d) => a + d.attempts, 0);
        const cor = next.reduce((a, d) => a + d.correct, 0);
        setStats({
          total: next.length,
          due,
          mastered,
          accuracy: att ? Math.round((cor / att) * 100) : null,
        });
        return next;
      });
    } catch {
      /* ignore */
    }
  }, []);

  const attemptMove = useCallback(
    (from: string, to: string, promotion?: string) => {
      if (!active) return;
      if (exploreMode) {
        try {
          const ch = new Chess(boardFen);
          const mv = ch.move({ from, to, promotion: promotion ?? "q" });
          if (mv) {
            setExploreFen(ch.fen());
            playSound(mv.captured ? "capture" : "move");
          }
        } catch {
          playSound("illegal");
        }
        return;
      }
      if (status === "solved" || status === "revealed") return;
      try {
        const ch = new Chess(active.fenBefore);
        const mv = ch.move({ from, to, promotion });
        if (!mv) return;
        if (!activeId) setActiveId(active.id);
        const playedBase = `${from}${to}`;
        const bestBase = active.bestUci.slice(0, 4);
        if (playedBase === bestBase || mv.san === active.bestSan) {
          playSound("brilliant", { gain: 0.85 });
          setStatus("solved");
          setFxSquare({ square: mv.to, kind: "brilliant", nonce: Date.now() });
          const clean = !failedThisTry && hintStep === 0;
          if (clean && sprint && !sprint.done) {
            setSprint((s) => (s ? { ...s, solvedClean: s.solvedClean + 1 } : s));
          }
          if (tab === "my") void recordMyAttempt(active.id, clean);
        } else {
          playSound("illegal");
          setStatus("wrong");
          setLastWrongSan(mv.san);
          setFailedThisTry(true);
          setFxSquare({ square: mv.to, kind: "error", nonce: Date.now() });
          if (errTimerRef.current) clearTimeout(errTimerRef.current);
          errTimerRef.current = setTimeout(() => setFxSquare(null), 650);
          if (tab === "my") void recordMyAttempt(active.id, false);
        }
      } catch {
        playSound("illegal");
      }
    },
    [
      active,
      activeId,
      boardFen,
      exploreMode,
      status,
      failedThisTry,
      hintStep,
      sprint,
      tab,
      recordMyAttempt,
    ],
  );

  const onMove = useCallback(
    (from: string, to: string) => {
      if (!active) return;
      if (!exploreMode && (status === "solved" || status === "revealed")) return;
      const ch = new Chess(boardFen);
      const legal = ch.moves({ square: from as any, verbose: true }).filter((m) => m.to === to);
      if (!legal.length) return;
      if (legal.some((m) => m.promotion)) {
        setPendingPromo({ from, to });
        return;
      }
      attemptMove(from, to);
    },
    [active, boardFen, exploreMode, status, attemptMove],
  );

  const getDests = useCallback(
    (from: string) => {
      if (!active) return [];
      if (!exploreMode && (status === "solved" || status === "revealed")) return [];
      try {
        return legalDests(new Chess(boardFen), from);
      } catch {
        return [];
      }
    },
    [active, boardFen, exploreMode, status],
  );

  const removeActive = async () => {
    if (!activeMy) return;
    try {
      await api.deleteDrill(activeMy.id);
      setDrills((prev) => {
        const next = prev.filter((d) => d.id !== activeMy.id);
        const now = Date.now();
        setStats((s) => ({
          ...s,
          total: next.length,
          due: next.filter((d) => !d.mastered && d.nextDueAt <= now).length,
          mastered: next.filter((d) => d.mastered).length,
        }));
        return next;
      });
      setActiveId(null);
      resetTurn();
      toast("Drill removed", "info");
    } catch {
      toast("Could not remove drill", "error");
    }
  };

  const radarHighlights = useMemo(
    () => (showRadar && boardFen ? computeThreatRadar(boardFen) : []),
    [showRadar, boardFen],
  );

  const boardHighlights = useMemo(() => {
    const list: Array<{
      square: string;
      kind: "hint" | "error" | "selected" | "hanging" | "threat";
    }> = [...radarHighlights];
    if (active && !exploreMode && hintStep >= 1 && status !== "solved" && status !== "revealed") {
      list.push({ square: active.bestUci.slice(0, 2), kind: "hint" });
    }
    return list;
  }, [radarHighlights, active, exploreMode, hintStep, status]);

  const arrows = useMemo(() => {
    if (!active) return [];
    if (blunderPreviewInfo) {
      return [{ from: blunderPreviewInfo.from, to: blunderPreviewInfo.to, color: "#e5484d" }];
    }
    if (exploreMode && engineEval?.lines[0]?.pv[0]) {
      const u = engineEval.lines[0].pv[0];
      return [{ from: u.slice(0, 2), to: u.slice(2, 4), color: "#059669" }];
    }
    if (!exploreMode && (status === "solved" || status === "revealed" || hintStep === 2)) {
      return [
        { from: active.bestUci.slice(0, 2), to: active.bestUci.slice(2, 4), color: "#059669" },
      ];
    }
    return [];
  }, [active, blunderPreviewInfo, exploreMode, engineEval, status, hintStep]);

  const orientation = orientationOverride ?? (active?.color === "b" ? "black" : "white");
  const turnSide: "w" | "b" = boardFen.split(" ")[1] === "b" ? "b" : "w";
  const coachMood: CoachMood = blunderPreviewInfo
    ? "mistake"
    : exploreMode
      ? "idle"
      : status === "solved"
        ? "pass"
        : status === "wrong"
          ? "mistake"
          : status === "revealed"
            ? "warning"
            : "thinking";
  const coachMessage =
    blunderPreviewInfo && activeMy
      ? `Showing your game move: ${activeMy.playedSan} (-${Math.round(activeMy.winLoss)}%). Click "Back to position" to find the better move!`
      : exploreMode
        ? "Free exploration active — play moves to test why the best line wins! Hit Reset to go back."
        : !active
          ? tab === "my"
            ? "Analyze games (picking your side) or run the 100-Game Scan to build personal drills — or switch to Starter Pack (<1000) to drill classic patterns right away!"
            : "Pick any Starter Pack pattern to build instant tactical vision."
          : activeStarter
            ? status === "solved"
              ? `Nice find! ${activeStarter.bestSan} nails this ${activeStarter.theme} pattern. Tap Analyze to see the engine lines!`
              : status === "revealed"
                ? `Solution: ${activeStarter.bestSan}. ${activeStarter.hint}`
                : status === "wrong"
                  ? `Not ${lastWrongSan} — ${activeStarter.hint}`
                  : `${activeStarter.title} (${activeStarter.color === "w" ? "White" : "Black"} to move). ${hintStep >= 1 ? activeStarter.hint : "Spot the winning tactic!"}`
            : activeMy
              ? status === "solved"
                ? `Clean find! ${activeMy.bestSan} beats ${activeMy.playedSan} (saved ${Math.round(activeMy.winLoss)}% win chance).`
                : status === "revealed"
                  ? `Solution: ${activeMy.bestSan}. In the game you played ${activeMy.playedSan} (-${Math.round(activeMy.winLoss)}%).`
                  : status === "wrong"
                    ? `Not ${lastWrongSan} — look for a forcing capture, check, or threat instead of ${activeMy.playedSan}.`
                    : `You played ${activeMy.playedSan} (${activeMy.classification}, -${Math.round(activeMy.winLoss)}%). Find the stronger move for ${activeMy.color === "w" ? "White" : "Black"}!`
              : "";

  const coachSpoken = useMemo(() => {
    if (exploreMode || !active) return null;
    if (sprint?.done) return buildDrillSpokenLine({ status: "solving", sprintDone: true });
    if (status === "solving") return null; // never narrate the drill prompt on page load
    return buildDrillSpokenLine({
      status,
      bestSan: active.bestSan,
      theme: activeStarter?.theme ?? activeMy?.category,
      seed: active.id.charCodeAt(active.id.length - 1),
    });
  }, [exploreMode, active, sprint?.done, status, activeStarter?.theme, activeMy?.category]);

  const coachSpeakKey = sprint?.done
    ? "sprint-done"
    : active && status !== "solving"
      ? `${active.id}-${status}-${lastWrongSan ?? ""}`
      : null;

  if (tab !== "starter" && (offline || !user)) {
    return (
      <div className="page">
        <div className="mx-auto max-w-6xl">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-[22px] font-bold tracking-[-0.025em] text-ink">
              Insights & Drills
            </h1>
            <Segmented<DrillTab>
              options={[
                { value: "insights", label: "My insights" },
                { value: "my", label: "My drills" },
                { value: "starter", label: `Starter (${STARTER_DRILLS.length})` },
              ]}
              value={tab}
              onChange={(v) => {
                setTab(v);
                setActiveId(null);
                resetTurn();
              }}
            />
          </div>
          <div className="card mx-auto max-w-md px-6 py-10 text-center">
            <div className="text-sm font-semibold text-ink">
              Personal insights & drills need the server
            </div>
            <p className="mt-1 text-xs text-muted">
              Sign in or connect to the API for your D1 game insights & blunder drills, or switch to
              the offline Starter Pack.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="mx-auto max-w-6xl min-w-0">
        {/* Top title + Library switcher */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-bold tracking-[-0.025em] text-ink">
              Insights & Drills
            </h1>
            <p className="text-[12px] text-muted">
              Scan 0–100 games to uncover strengths & leaks, then fix past mistakes in targeted
              drills.
            </p>
          </div>
          <Segmented<DrillTab>
            options={[
              { value: "insights", label: "My insights" },
              { value: "my", label: `My drills (${stats.total})` },
              { value: "starter", label: `Starter (${STARTER_DRILLS.length})` },
            ]}
            value={tab}
            onChange={(v) => {
              setSprint(null);
              setTab(v);
              setActiveId(null);
              setCatFilter("all");
              resetTurn();
            }}
          />
        </div>

        {/* 0-100 Game Background Weakness Scanner — stays mounted across Insights & My Drills */}
        {tab !== "starter" && (
          <WeaknessScannerPanel
            compact={tab === "my"}
            onReportChange={setScanReport}
            onDrillsUpdated={() => void loadDrills()}
          />
        )}

        {tab === "insights" ? (
          <PlayerInsightsView
            report={scanReport}
            drills={drills}
            onDrillCategory={(cat) => {
              setSprint(null);
              setTab("my");
              setCatFilter(cat);
              setFilter("all");
              setActiveId(null);
              resetTurn();
            }}
            onOpenStarter={() => {
              setSprint(null);
              setTab("starter");
              setCatFilter("all");
              setActiveId(null);
              resetTurn();
            }}
          />
        ) : (
          <>
            {/* Header + KPI strip */}
            <div className="card mb-4 p-5">
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <CoachAvatar
                  flat
                  mood={coachMood}
                  message={coachMessage}
                  spokenText={coachSpoken}
                  autoSpeak
                  speakKey={coachSpeakKey}
                  sublabel={
                    tab === "starter"
                      ? "Starter Pack · Pattern Coach"
                      : "Blunder Gym · Woodpecker Coach"
                  }
                  className="max-w-2xl flex-1"
                />
                <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="card-2 min-w-0 px-2.5 py-2 text-center">
                    <div className="truncate text-[9.5px] font-bold tracking-wide text-faint uppercase">
                      Total
                    </div>
                    <div className="text-lg font-extrabold text-ink tabular-nums">
                      {tab === "starter" ? STARTER_DRILLS.length : stats.total}
                    </div>
                  </div>
                  <div className="card-2 min-w-0 px-2.5 py-2 text-center">
                    <div className="truncate text-[9.5px] font-bold tracking-wide text-faint uppercase">
                      Due
                    </div>
                    <div className="text-lg font-extrabold text-warn tabular-nums">
                      {tab === "starter" ? starterFiltered.length : stats.due}
                    </div>
                  </div>
                  <div className="card-2 min-w-0 px-2.5 py-2 text-center">
                    <div className="truncate text-[9.5px] font-bold tracking-wide text-faint uppercase">
                      Mastered
                    </div>
                    <div className="text-lg font-extrabold text-primary-2 tabular-nums">
                      {tab === "starter" ? "—" : stats.mastered}
                    </div>
                  </div>
                  <div className="card-2 min-w-0 px-2.5 py-2 text-center">
                    <div className="truncate text-[9.5px] font-bold tracking-wider text-faint uppercase">
                      Acc
                    </div>
                    <div className="text-lg font-extrabold text-ink tabular-nums">
                      {tab === "starter"
                        ? "—"
                        : stats.accuracy !== null
                          ? `${stats.accuracy}%`
                          : "—"}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Filter bar + Woodpecker trigger */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {tab === "my" &&
                  (
                    [
                      ["due", `Due (${stats.due})`],
                      ["all", `All (${stats.total})`],
                      ["blunder", "Blunders"],
                      ["miss", "Misses"],
                      ["mastered", "Mastered"],
                    ] as Array<[DrillFilter, string]>
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setSprint(null);
                        setFilter(val);
                        setActiveId(null);
                        resetTurn();
                      }}
                      className={cn(
                        "cursor-pointer rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                        filter === val && !sprint
                          ? "border-ink bg-ink font-semibold text-bg"
                          : "border-line bg-surface text-muted hover:bg-surface-2 hover:text-ink",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                {(
                  [
                    ["all", "All themes"],
                    ["hanging", "Hanging"],
                    ["tactics", "Tactics"],
                    ["opening", "Opening"],
                    ...(tab === "my" ? [["conversion", "Blown wins"]] : []),
                    ["endgame", "Endgame"],
                    ...(tab === "my" ? [["time", "Time trouble"]] : []),
                  ] as Array<[CatFilter, string]>
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setSprint(null);
                      setCatFilter(val);
                      setActiveId(null);
                      resetTurn();
                    }}
                    className={cn(
                      "cursor-pointer rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                      catFilter === val
                        ? "border-primary bg-primary/10 font-semibold text-primary-2"
                        : "border-line bg-surface text-faint hover:text-ink",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                {sprint && !sprint.done && (
                  <span className="chip border-primary/30 bg-primary/10 font-mono text-primary-2 tabular-nums">
                    <Clock size={12} /> {formatTimer(sprint.elapsedSec)} · {sprint.idx + 1}/
                    {sprint.queue.length}
                  </span>
                )}
                <button
                  type="button"
                  className="btn-primary px-3.5 py-1.5 text-[12px]"
                  onClick={startWoodpecker}
                  disabled={queueItems.length === 0}
                >
                  <Zap size={13} /> Woodpecker Run
                </button>
              </div>
            </div>

            {tab === "my" && loading ? (
              <div className="flex items-center justify-center gap-2 py-16 text-xs text-faint">
                <Spinner size={15} /> Loading drills…
              </div>
            ) : sprint?.done ? (
              <div className="card mx-auto max-w-md p-8 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <Flame size={24} />
                </div>
                <h2 className="text-xl font-extrabold text-ink">Woodpecker Cycle Complete</h2>
                <p className="mt-1.5 text-xs text-muted">
                  {sprint.solvedClean}/{sprint.queue.length} solved cleanly on the first try in{" "}
                  <strong className="font-mono text-ink">{formatTimer(sprint.elapsedSec)}</strong>.
                </p>
                <div className="mt-5 flex justify-center gap-2">
                  <button
                    type="button"
                    className="btn-primary px-4 py-2 text-xs"
                    onClick={startWoodpecker}
                  >
                    <RotateCcw size={13} /> Run again faster
                  </button>
                  <button
                    type="button"
                    className="btn-soft px-4 py-2 text-xs"
                    onClick={() => setSprint(null)}
                  >
                    Back to drills
                  </button>
                </div>
              </div>
            ) : tab === "my" && drills.length === 0 ? (
              <div className="card flex flex-col items-center gap-2.5 px-6 py-16 text-center">
                <CheckCircle2 size={24} className="text-primary" />
                <div className="text-[15px] font-bold text-ink">No personal drills yet</div>
                <p className="max-w-md text-xs leading-relaxed text-muted">
                  Analyze a game (selecting which side you played), run a 100-Game Scan above, or
                  start right now with the curated <strong>Starter Pack</strong>.
                </p>
                <div className="mt-2 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    className="btn-primary px-4 py-2 text-xs"
                    onClick={() => {
                      setTab("starter");
                      setActiveId(null);
                      resetTurn();
                    }}
                  >
                    <Sparkles size={14} /> Open Starter Pack ({STARTER_DRILLS.length})
                  </button>
                  <button
                    type="button"
                    className="btn-soft px-4 py-2 text-xs"
                    onClick={() => void navigate({ to: "/analyze" })}
                  >
                    <ScanSearch size={14} /> Analyze a game
                  </button>
                </div>
              </div>
            ) : !active ? (
              <div className="card px-6 py-12 text-center text-xs text-muted">
                No drills match this filter. Try switching to “All” or another theme.
              </div>
            ) : (
              <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_390px]">
                {/* Board column */}
                <div className="mx-auto w-full max-w-[660px] xl:max-w-[min(640px,calc(100dvh-280px))]">
                  <Board
                    fen={boardFen}
                    orientation={orientation}
                    highlights={boardHighlights}
                    arrows={arrows}
                    fxSquare={exploreMode || blunderPreviewInfo ? null : fxSquare}
                    movable={
                      blunderPreviewInfo
                        ? "none"
                        : exploreMode
                          ? "both"
                          : status === "solved" || status === "revealed"
                            ? "none"
                            : active.color
                    }
                    onMove={onMove}
                    getDests={getDests}
                    coords
                  />
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        className="btn-soft px-3 py-1.5 text-xs"
                        disabled={exploreMode || status === "solved" || status === "revealed"}
                        onClick={() => setHintStep((h) => (h === 0 ? 1 : 2))}
                      >
                        <Lightbulb size={13} className="text-brilliant" />{" "}
                        {hintStep === 0 ? "Hint" : hintStep === 1 ? "Show arrow" : "Hint shown"}
                      </button>
                      <button
                        type="button"
                        className="btn-soft px-3 py-1.5 text-xs"
                        disabled={exploreMode || status === "solved" || status === "revealed"}
                        onClick={() => {
                          if (!activeId) setActiveId(active.id);
                          setPreviewBlunder(false);
                          setStatus("revealed");
                          setFailedThisTry(true);
                          if (tab === "my") void recordMyAttempt(active.id, false);
                        }}
                      >
                        Show answer
                      </button>
                      <button
                        type="button"
                        className={cn(
                          "btn-soft px-3 py-1.5 text-xs",
                          showAnalysis && "border-primary/50 bg-primary/10 text-primary-2",
                        )}
                        onClick={() => setShowAnalysis((v) => !v)}
                      >
                        <Cpu size={13} /> Analyze
                      </button>
                      <button
                        type="button"
                        className="btn-primary px-3 py-1.5 text-xs"
                        onClick={advance}
                      >
                        <SkipForward size={13} />{" "}
                        {status === "solved" || status === "revealed" ? "Next" : "Skip"}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        className={cn(
                          "icon-btn",
                          showRadar && "border-warn/50 bg-warn/10 text-warn",
                        )}
                        onClick={() => setShowRadar((v) => !v)}
                        aria-label="Toggle hanging piece radar"
                        title="Hanging-piece & threat radar"
                      >
                        <Radar size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() =>
                          setOrientationOverride(orientation === "white" ? "black" : "white")
                        }
                        aria-label="Flip board"
                        title="Flip board"
                      >
                        <ArrowUpDown size={15} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Drill sidebar */}
                <div className="flex flex-col gap-3">
                  <div className="card p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {activeStarter ? (
                            <span className="chip border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary-2 uppercase">
                              {activeStarter.theme}
                            </span>
                          ) : activeMy ? (
                            <>
                              <span
                                className={cn(
                                  "chip px-2 py-0.5 text-[10px] font-bold uppercase",
                                  activeMy.classification === "blunder"
                                    ? "border-danger/30 bg-danger/10 text-danger"
                                    : "border-warn/30 bg-warn/10 text-warn",
                                )}
                              >
                                {activeMy.classification}
                              </span>
                              <span className="chip px-2 py-0.5 text-[10px] tabular-nums">
                                -{Math.round(activeMy.winLoss)}%
                              </span>
                              <span className="chip px-2 py-0.5 text-[10px]">
                                {DRILL_CATEGORY_META[activeMy.category ?? "tactics"]?.shortLabel ??
                                  activeMy.category}
                              </span>
                            </>
                          ) : null}
                        </div>
                        <div className="mt-2 truncate text-[13.5px] font-bold text-ink">
                          {active.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-faint">
                          {active.color === "w" ? "White" : "Black"} to move
                          {activeMy
                            ? ` · Move ${Math.ceil(activeMy.ply / 2)}${activeMy.openingName ? ` · ${activeMy.openingName}` : ""}`
                            : ""}
                        </div>
                      </div>
                      {activeMy && (
                        <button
                          type="button"
                          className="icon-btn h-7 w-7"
                          onClick={() => void removeActive()}
                          title="Delete drill"
                          aria-label="Delete drill"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>

                    {activeMy && (
                      <div className="mt-3 rounded-lg border border-line bg-bg-2 p-2.5">
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold tracking-wide text-faint uppercase">
                              In your game
                            </div>
                            <div className="mt-0.5 font-mono text-[13px] font-bold text-danger">
                              {activeMy.playedSan}
                              <span className="ml-1 text-[10.5px] font-normal text-muted tabular-nums">
                                -{Math.round(activeMy.winLoss)}%
                              </span>
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[10px] font-bold tracking-wide text-faint uppercase">
                              Better move
                            </div>
                            <div
                              className={cn(
                                "mt-0.5 font-mono text-[13px] font-bold",
                                status === "solved" || status === "revealed"
                                  ? "text-primary-2"
                                  : "text-faint",
                              )}
                            >
                              {status === "solved" || status === "revealed"
                                ? activeMy.bestSan
                                : "Find it →"}
                            </div>
                          </div>
                        </div>
                        {activeMy.playedUci && activeMy.playedUci.length >= 4 && (
                          <button
                            type="button"
                            className={cn(
                              "btn-soft mt-2.5 w-full px-3 py-1.5 text-[11.5px]",
                              previewBlunder && "border-danger/50 bg-danger/10 text-danger",
                            )}
                            onClick={() => {
                              setExploreMode(false);
                              setExploreFen(null);
                              setPreviewBlunder((v) => !v);
                            }}
                          >
                            {previewBlunder
                              ? "Back to puzzle position"
                              : "Preview my mistake on board"}
                          </button>
                        )}
                      </div>
                    )}

                    {activeMy && (
                      <div className="mt-3">
                        <div className="mb-1 flex justify-between text-[10.5px] text-faint">
                          <span>Mastery streak</span>
                          <span className="tabular-nums">{activeMy.streak}/3 clean</span>
                        </div>
                        <ProgressBar value={(Math.min(3, activeMy.streak) / 3) * 100} />
                      </div>
                    )}

                    {activeMy?.gameId && (
                      <button
                        type="button"
                        className="btn-soft mt-3 w-full px-3 py-1.5 text-xs"
                        onClick={() =>
                          void navigate({
                            to: "/analyze",
                            search: {
                              game: activeMy.gameId ?? undefined,
                              ply: String(activeMy.ply),
                            },
                          })
                        }
                      >
                        <ScanSearch size={13} /> Open full game in Analyze
                      </button>
                    )}
                  </div>

                  {/* Inline Stockfish Analysis + Explore Drawer */}
                  {showAnalysis && (
                    <div className="card p-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                          <Cpu size={13} className="text-primary" /> Stockfish 19 Lines
                          {evalBusy && <Spinner size={12} />}
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            className={cn(
                              "btn-soft px-2 py-1 text-[10.5px]",
                              exploreMode && "border-primary bg-primary/10 text-primary-2",
                            )}
                            onClick={() => {
                              if (!exploreMode) {
                                setExploreFen(active.fenBefore);
                                setExploreMode(true);
                              } else {
                                setExploreMode(false);
                                setExploreFen(null);
                              }
                            }}
                          >
                            {exploreMode ? "Exit explore" : "Explore moves"}
                          </button>
                          {exploreMode && exploreFen !== active.fenBefore && (
                            <button
                              type="button"
                              className="icon-btn h-6 w-6"
                              onClick={() => setExploreFen(active.fenBefore)}
                              title="Reset position"
                              aria-label="Reset position"
                            >
                              <RotateCcw size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                      {engineEval?.lines.length ? (
                        <div className="flex flex-col gap-1.5">
                          {engineEval.lines.slice(0, 3).map((ln) => (
                            <div
                              key={ln.multipv}
                              className="rounded-lg border border-line bg-bg-2 px-2.5 py-2"
                            >
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-bold text-ink">
                                  {uciToSan(boardFen, ln.pv[0]) ?? ln.pv[0]}
                                </span>
                                <span className="font-mono font-semibold text-primary-2 tabular-nums">
                                  {formatScore(ln.score, true, turnSide)} · d{ln.depth}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] leading-relaxed text-muted">
                                {pvLineText(pvToSan(boardFen, ln.pv, 8), boardFen)}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11.5px] text-faint">
                          {engineStatus === "ready"
                            ? "Calculating top continuations…"
                            : "Engine loading…"}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="card overflow-hidden">
                    <div className="border-b border-line px-4 py-2.5 text-[12px] font-semibold text-ink">
                      Queue ({queueItems.length})
                    </div>
                    <div className="max-h-[300px] divide-y divide-line overflow-y-auto">
                      {queueItems.slice(0, 60).map((d) => {
                        const isAct = active.id === d.id;
                        const isMy = "playedSan" in d;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => selectDrill(d.id)}
                            className={cn(
                              "flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2 text-left transition-colors",
                              isAct ? "bg-surface-2" : "hover:bg-surface-2/60",
                            )}
                          >
                            <div className="min-w-0">
                              <div className="truncate text-[12.5px] font-semibold text-ink">
                                {isMy ? `${Math.ceil(d.ply / 2)}. ${d.playedSan} · ` : ""}
                                {d.title}
                              </div>
                              <div className="text-[10.5px] text-faint">
                                {isMy
                                  ? `-${Math.round(d.winLoss)}% · ${d.category ?? "tactics"} · ${d.mastered ? "Mastered" : `Streak ${d.streak}/3`}`
                                  : `${d.theme} · ${d.color === "w" ? "White" : "Black"}`}
                              </div>
                            </div>
                            <span
                              className={cn(
                                "h-2 w-2 shrink-0 rounded-full",
                                isMy
                                  ? d.mastered
                                    ? "bg-primary"
                                    : d.classification === "blunder"
                                      ? "bg-danger"
                                      : "bg-warn"
                                  : "bg-primary",
                              )}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {pendingPromo && active && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
            <div className="card w-full max-w-xs p-5 text-center">
              <div className="text-sm font-bold text-ink">Promote to</div>
              <div className="mt-3 grid grid-cols-4 gap-2">
                {(["q", "r", "b", "n"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="flex cursor-pointer items-center justify-center rounded-xl border border-line bg-surface-2 p-2 hover:border-primary/60"
                    onClick={() => {
                      attemptMove(pendingPromo.from, pendingPromo.to, p);
                      setPendingPromo(null);
                    }}
                  >
                    <img
                      src={`/pieces/${exploreMode ? turnSide : active.color}${p.toUpperCase()}.svg`}
                      alt={p}
                      className="h-12 w-12"
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
