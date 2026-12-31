import { Chess, type Move } from "chess.js";
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  CheckCircle2,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cpu,
  GraduationCap,
  Lightbulb,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Swords,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OPENING_GUIDE_MAP } from "@repo/shared/seo";
import { useNavigate, useParams } from "@tanstack/react-router";
import { Board } from "@/components/Board";
import { CoachAvatar, type CoachMood } from "@/components/CoachAvatar";
import { MoveList } from "@/components/MoveList";
import { PersonalExplorer } from "@/components/PersonalExplorer";
import { ProgressBar, Segmented, Spinner } from "@/components/common";
import { useAuth } from "@/context/AuthContext";
import { useEngine } from "@/context/EngineContext";
import { useToast } from "@/context/ToastContext";
import { ELO_BANDS, FULL_STRENGTH_BAND } from "@/engine/bot";
import { kingsInCheckSquare, legalDests, soundForMove, uciToSan } from "@/engine/chess-utils";
import { buildOpeningSpokenLine } from "@/engine/coach-script";
import { formatScore } from "@/engine/metrics";
import { api, type OpeningProgressItem } from "@/lib/api";
import {
  TOTAL_OPENINGS,
  buildOpeningSteps,
  describeOpeningMove,
  getOpeningFamilies,
  isOpeningDue,
  type OpeningBranch,
  type OpeningFamily,
  type OpeningLine,
} from "@/lib/openings-catalog";
import { playSound } from "@/lib/sounds";
import { cn } from "@/lib/utils";

type CatalogFilter = "starter" | "due" | "all" | "w" | "b" | "mastered";
type TrainerMode = "learn" | "quiz";

export default function OpeningsPage() {
  const { user } = useAuth();
  const { engine, status: engineStatus } = useEngine();
  const { toast } = useToast();
  const navigate = useNavigate();
  const routeParams = useParams({ strict: false }) as { slug?: string };
  const initialGuide = routeParams.slug ? OPENING_GUIDE_MAP[routeParams.slug] : undefined;

  const families = useMemo(() => getOpeningFamilies(), []);
  const [progressMap, setProgressMap] = useState<Map<string, OpeningProgressItem>>(new Map());
  const [openingsTab, setOpeningsTab] = useState<"catalog" | "explorer">("catalog");

  // Browse state (Family -> Branch -> Line)
  const [filter, setFilter] = useState<CatalogFilter>(initialGuide ? "all" : "starter");
  const [query, setQuery] = useState(initialGuide?.name ?? "");
  const [varQuery, setVarQuery] = useState("");
  const [selectedFamily, setSelectedFamily] = useState<OpeningFamily | null>(null);
  const [selectedBranch, setSelectedBranch] = useState<OpeningBranch | null>(null);

  // Active opening trainer state
  const [activeLine, setActiveLine] = useState<OpeningLine | null>(null);
  const [mode, setMode] = useState<TrainerMode>("learn");
  const [side, setSide] = useState<"w" | "b">("w");
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [ply, setPly] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [hintUsed, setHintUsed] = useState(false);
  const [wrongCount, setWrongCount] = useState(0);
  const [quizFailedThisPly, setQuizFailedThisPly] = useState(false);
  const [quizComplete, setQuizComplete] = useState(false);
  const [coachMood, setCoachMood] = useState<CoachMood>("idle");
  const [coachMessage, setCoachMessage] = useState(
    "Pick an opening to learn the key moves, then drill it in Quiz mode until it feels automatic.",
  );
  const [coachSpoken, setCoachSpoken] = useState<{ text: string | null; key: string } | null>(null);
  const [fxSquare, setFxSquare] = useState<{
    square: string;
    kind: "brilliant" | "book" | "best" | "error";
    nonce: number;
  } | null>(null);
  const [sfBusy, setSfBusy] = useState(false);
  const [bossBandId, setBossBandId] = useState<string>("1000-1100");
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string } | null>(
    null,
  );
  const botTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadProgress = useCallback(async () => {
    if (!user) return;
    try {
      const items = await api.getOpeningProgress();
      const map = new Map<string, OpeningProgressItem>();
      for (const item of items) map.set(item.openingKey, item);
      setProgressMap(map);
    } catch {
      /* offline */
    }
  }, [user]);

  useEffect(() => {
    void loadProgress();
  }, [loadProgress]);

  useEffect(() => {
    return () => {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      if (errTimerRef.current) clearTimeout(errTimerRef.current);
    };
  }, []);

  const steps = useMemo(
    () => (activeLine ? buildOpeningSteps(activeLine.moves) : []),
    [activeLine],
  );
  const startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const currentFen = ply === 0 ? startFen : (steps[ply - 1]?.fenAfter ?? startFen);
  const nextStep = ply < steps.length ? steps[ply] : null;
  const lastMove =
    ply > 0 && steps[ply - 1] ? { from: steps[ply - 1].from, to: steps[ply - 1].to } : null;
  const checkSquare = useMemo(() => kingsInCheckSquare(currentFen), [currentFen]);
  const turn: "w" | "b" = currentFen.split(" ")[1] === "b" ? "b" : "w";

  const stats = useMemo(() => {
    let mastered = 0;
    let started = 0;
    let due = 0;
    let attempts = 0;
    let correct = 0;
    for (const p of progressMap.values()) {
      started++;
      attempts += p.attempts;
      correct += p.correct;
      if (p.mastered) mastered++;
      if (isOpeningDue(p)) due++;
    }
    return {
      mastered,
      started,
      due,
      accuracy: attempts ? Math.round((correct / attempts) * 100) : null,
    };
  }, [progressMap]);

  const filteredFamilies = useMemo(() => {
    const q = query.trim().toLowerCase();
    return families.filter((f) => {
      if (filter === "starter" && !q && !f.isStarter) return false;
      if (filter === "due" && !f.lines.some((l) => isOpeningDue(progressMap.get(l.key))))
        return false;
      if (filter === "w" && f.side !== "w") return false;
      if (filter === "b" && f.side !== "b") return false;
      if (filter === "mastered" && !f.lines.some((l) => progressMap.get(l.key)?.mastered))
        return false;
      if (!q) return true;
      return (
        f.family.toLowerCase().includes(q) ||
        f.eco.toLowerCase().includes(q) ||
        f.branches.some((b) => b.branch.toLowerCase().includes(q)) ||
        f.lines.some(
          (l) =>
            l.name.toLowerCase().includes(q) ||
            l.eco.toLowerCase().includes(q) ||
            l.sanLine.toLowerCase().includes(q),
        )
      );
    });
  }, [families, filter, query, progressMap]);

  const openLine = useCallback(
    (line: OpeningLine, nextMode: TrainerMode, chosenSide?: "w" | "b") => {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      if (errTimerRef.current) clearTimeout(errTimerRef.current);
      const s = chosenSide ?? line.recommendedSide;
      setActiveLine(line);
      setMode(nextMode);
      setSide(s);
      setOrientation(s === "w" ? "white" : "black");
      setPly(0);
      setShowHint(false);
      setHintUsed(false);
      setWrongCount(0);
      setQuizFailedThisPly(false);
      setQuizComplete(false);
      setFxSquare(null);
      setPendingPromotion(null);
      setCoachSpoken(null);
      if (nextMode === "learn") {
        setCoachMood("idle");
        setCoachMessage(
          `Guided Learn: play the highlighted move on the board (or step with Next) for ${line.name}.`,
        );
      } else {
        setCoachMood("thinking");
        setCoachMessage(
          `Quiz time! Play ${line.name} as ${s === "w" ? "White" : "Black"}. Find every move from memory.`,
        );
      }
    },
    [],
  );

  const finishQuiz = useCallback(
    (cleanFinish: boolean) => {
      if (!activeLine) return;
      setQuizComplete(true);
      const passedCleanly = cleanFinish && wrongCount === 0 && !hintUsed;
      setCoachMood(passedCleanly ? "brilliant" : "pass");
      setCoachMessage(
        passedCleanly
          ? `Flawless! ${activeLine.name} nailed cleanly! Ready to test it in a real Boss Match?`
          : `Line complete! You finished ${activeLine.name}. Drill again cleanly to hit 3/3 mastery, or launch a Boss Match below.`,
      );
      setCoachSpoken({
        text: buildOpeningSpokenLine({
          mode: "quiz",
          event: passedCleanly ? "mastered" : "complete",
          branch: activeLine.branch,
          seed: Date.now(),
        }),
        key: `quiz-done-${activeLine.key}-${Date.now()}`,
      });
      playSound(passedCleanly ? "brilliant" : "end", { gain: 0.9 });
      if (user) {
        void api
          .recordOpeningAttempt({
            openingKey: activeLine.key,
            eco: activeLine.eco,
            name: activeLine.name,
            correct: wrongCount === 0 && !hintUsed,
          })
          .then(() => loadProgress())
          .catch(() => undefined);
      }
    },
    [activeLine, wrongCount, hintUsed, user, loadProgress],
  );

  // Auto-play opponent replies in Quiz mode
  useEffect(() => {
    if (!activeLine || mode !== "quiz" || quizComplete) return;
    if (!nextStep) return;
    if (nextStep.color === side) return;

    botTimerRef.current = setTimeout(() => {
      const ch = new Chess(nextStep.fenBefore);
      try {
        const mv = ch.move(nextStep.san);
        if (mv) playSound(soundForMove(mv, ch));
      } catch {
        playSound("move");
      }
      const nextPly = ply + 1;
      setPly(nextPly);
      setShowHint(false);
      if (nextPly >= steps.length) {
        finishQuiz(true);
      } else {
        setCoachMood("thinking");
        setCoachMessage(
          `Opponent played ${nextStep.san}. What is your move in ${activeLine.branch}?`,
        );
      }
    }, 450);

    return () => {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
    };
  }, [activeLine, mode, ply, side, quizComplete, nextStep, steps.length, finishQuiz]);

  // Guided Learn allows playing the highlighted move directly on the board too!
  const canMove =
    !!activeLine && !quizComplete && !!nextStep && (mode === "learn" || nextStep.color === side);

  const getDests = useCallback(
    (from: string): string[] => {
      if (!canMove) return [];
      try {
        return legalDests(new Chess(currentFen), from);
      } catch {
        return [];
      }
    },
    [canMove, currentFen],
  );

  const handleMoveAttempt = useCallback(
    (from: string, to: string, promotion?: string) => {
      if (!activeLine || !nextStep || !canMove) return;
      const ch = new Chess(currentFen);
      let mv: Move | null = null;
      try {
        mv = ch.move({ from, to, promotion });
      } catch {
        mv = null;
      }
      if (!mv) {
        playSound("illegal");
        return;
      }
      const playedSan = mv.san;
      const expectedUci = nextStep.uci;
      const playedUci = mv.lan ?? `${mv.from}${mv.to}${mv.promotion ?? ""}`;

      if (playedSan === nextStep.san || playedUci === expectedUci) {
        playSound(soundForMove(mv, ch));
        setShowHint(false);
        setQuizFailedThisPly(false);
        setFxSquare({ square: mv.to, kind: mode === "learn" ? "book" : "best", nonce: Date.now() });
        const nextPly = ply + 1;
        setPly(nextPly);
        if (nextPly >= steps.length) {
          if (mode === "quiz") {
            finishQuiz(true);
          } else {
            setCoachMood("pass");
            setCoachMessage(
              `Great! You walked through ${activeLine.name}. Switch to Quiz to lock it in, or start a Boss Match!`,
            );
            setCoachSpoken({
              text: buildOpeningSpokenLine({
                mode: "learn",
                event: "complete",
                branch: activeLine.branch,
              }),
              key: `learn-done-${activeLine.key}`,
            });
          }
        } else if (mode === "quiz") {
          setCoachMood("happy");
          setCoachMessage(
            `Spot on! ${playedSan} is exact. ${describeOpeningMove(nextStep.fenBefore, playedSan)}`,
          );
          setCoachSpoken(null);
        }
      } else {
        playSound("illegal");
        setFxSquare({ square: to, kind: "error", nonce: Date.now() });
        if (mode === "quiz" && !quizFailedThisPly) {
          setWrongCount((n) => n + 1);
          setQuizFailedThisPly(true);
        }
        setCoachMood("mistake");
        setCoachMessage(
          mode === "learn"
            ? `In this line, follow the arrow: play ${nextStep.san}.`
            : `Not ${activeLine.branch} theory — you played ${playedSan}. Try another move or tap Hint!`,
        );
        setCoachSpoken({
          text: buildOpeningSpokenLine({
            mode,
            event: "wrong",
            san: playedSan,
            seed: ply + playedSan.length,
          }),
          key: `wrong-${ply}-${playedSan}-${Date.now()}`,
        });
        if (errTimerRef.current) clearTimeout(errTimerRef.current);
        errTimerRef.current = setTimeout(() => setFxSquare(null), 650);
      }
    },
    [
      activeLine,
      nextStep,
      canMove,
      currentFen,
      ply,
      steps.length,
      finishQuiz,
      quizFailedThisPly,
      mode,
    ],
  );

  const onMove = useCallback(
    (from: string, to: string) => {
      if (!canMove) return;
      const ch = new Chess(currentFen);
      const legal = ch.moves({ square: from as any, verbose: true }).filter((m) => m.to === to);
      if (!legal.length) return;
      if (legal.some((m) => m.promotion)) {
        setPendingPromotion({ from, to });
        return;
      }
      handleMoveAttempt(from, to);
    },
    [canMove, currentFen, handleMoveAttempt],
  );

  // Learn mode coaching notes update on step
  useEffect(() => {
    if (!activeLine || mode !== "learn") return;
    if (ply === 0) {
      setCoachMood("idle");
      setCoachMessage(
        `Start of ${activeLine.name}. Play ${steps[0]?.san ?? "—"} on the board (follow the arrow): ${steps[0] ? describeOpeningMove(steps[0].fenBefore, steps[0].san) : ""}`,
      );
      setCoachSpoken(null);
    } else if (ply >= steps.length) {
      setCoachMood("pass");
      setCoachMessage(
        `End of book line (${steps.length} plies). Try Quiz mode to test memory, or launch a Boss Match below!`,
      );
      setCoachSpoken({
        text: buildOpeningSpokenLine({
          mode: "learn",
          event: "complete",
          branch: activeLine.branch,
        }),
        key: `learn-end-${activeLine.key}`,
      });
    } else {
      const prev = steps[ply - 1];
      const nxt = steps[ply];
      const desc = describeOpeningMove(prev.fenBefore, prev.san);
      setCoachMood("happy");
      setCoachMessage(
        `${Math.ceil(prev.ply / 2)}${prev.color === "w" ? "." : "..."} ${prev.san} — ${desc} Next: ${nxt.san}.`,
      );
      setCoachSpoken({
        text: buildOpeningSpokenLine({
          mode: "learn",
          event: "step",
          san: prev.san,
          explanation: desc,
        }),
        key: `learn-step-${activeLine.key}-${ply}`,
      });
    }
  }, [activeLine, mode, ply, steps]);

  // Keyboard arrows in Learn mode
  useEffect(() => {
    if (!activeLine || mode !== "learn") return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setPly((p) => Math.max(0, p - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setPly((p) => Math.min(steps.length, p + 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeLine, mode, steps.length]);

  const askStockfish = async () => {
    if (!engine || engineStatus !== "ready") {
      toast("Engine is still loading", "info");
      return;
    }
    setSfBusy(true);
    setCoachMood("thinking");
    setCoachMessage("Checking this position with Stockfish 19…");
    try {
      const res = await engine.evaluate(currentFen, { depth: 14, multipv: 2 });
      const top = res.lines[0];
      if (!top) return;
      const bestSan = uciToSan(currentFen, top.pv[0]) ?? top.pv[0];
      const evalStr = formatScore(top.score, true, turn);
      setCoachMood("happy");
      setCoachMessage(
        `Stockfish 19 (d${res.depth}) reads ${evalStr} (White POV). Top continuation here is ${bestSan}.`,
      );
    } catch {
      toast("Could not evaluate position", "error");
    } finally {
      setSfBusy(false);
    }
  };

  const launchBossMatch = (bandIdToPlay: string) => {
    if (!activeLine) return;
    void navigate({
      to: "/train",
      state: {
        bandId: bandIdToPlay,
        userColor: side,
        openingLine: { name: activeLine.name, eco: activeLine.eco, moves: activeLine.moves },
        autoStart: true,
      },
    });
  };

  const nextVariation = () => {
    if (!activeLine) return;
    const pool = selectedBranch ? selectedBranch.lines : selectedFamily ? selectedFamily.lines : [];
    if (!pool.length) return;
    const idx = pool.findIndex((l) => l.key === activeLine.key);
    const next = pool[(idx + 1) % pool.length];
    if (next) openLine(next, mode, side);
  };

  const arrows = useMemo(() => {
    if (!nextStep) return [];
    if (mode === "learn" || showHint) {
      return [{ from: nextStep.from, to: nextStep.to, color: showHint ? "#1fc8e3" : "#00c896" }];
    }
    return [];
  }, [mode, nextStep, showHint]);

  // =========================================================================
  // TRAINER VIEW (Interactive Learn / Quiz + Boss Match handoff)
  // =========================================================================
  if (activeLine) {
    const prog = progressMap.get(activeLine.key);
    const sanMoves = steps.map((s) => s.san);
    const totalMoves = steps.length;
    const learnFinished = mode === "learn" && ply >= totalMoves;
    return (
      <div className="page">
        {/* Breadcrumb */}
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-faint">
          <button
            type="button"
            className="cursor-pointer hover:text-ink"
            onClick={() => {
              if (botTimerRef.current) clearTimeout(botTimerRef.current);
              setActiveLine(null);
              setSelectedBranch(null);
              setSelectedFamily(null);
            }}
          >
            Openings
          </button>
          <ChevronRight size={12} />
          <button
            type="button"
            className="cursor-pointer hover:text-ink"
            onClick={() => {
              if (botTimerRef.current) clearTimeout(botTimerRef.current);
              setActiveLine(null);
              setSelectedBranch(null);
            }}
          >
            {activeLine.family}
          </button>
          <ChevronRight size={12} />
          <button
            type="button"
            className="cursor-pointer hover:text-ink"
            onClick={() => {
              if (botTimerRef.current) clearTimeout(botTimerRef.current);
              setActiveLine(null);
            }}
          >
            {activeLine.branch}
          </button>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                if (botTimerRef.current) clearTimeout(botTimerRef.current);
                setActiveLine(null);
              }}
              aria-label="Back to branch"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="chip border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary-2">
                  {activeLine.eco}
                </span>
                <h2 className="truncate text-base font-extrabold tracking-tight text-ink sm:text-xl">
                  {activeLine.name}
                </h2>
                {prog?.mastered ? (
                  <span className="chip border-primary/30 bg-primary/15 px-2 py-0.5 text-[10px] text-primary">
                    <CheckCircle2 size={11} /> Mastered
                  </span>
                ) : prog ? (
                  <span className="chip px-2 py-0.5 text-[10px] text-muted">
                    Streak {prog.streak}/3
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 truncate text-[11px] text-muted">
                {activeLine.branch} · {totalMoves} plies
                {prog
                  ? ` · ${prog.correct} clean · ${prog.attempts} drill${prog.attempts === 1 ? "" : "s"}`
                  : " · Not practiced yet"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              options={[
                { value: "learn" as TrainerMode, label: "Learn" },
                { value: "quiz" as TrainerMode, label: "Quiz" },
              ]}
              value={mode}
              onChange={(m) => openLine(activeLine, m, side)}
            />
            <Segmented
              options={[
                { value: "w" as const, label: "White" },
                { value: "b" as const, label: "Black" },
              ]}
              value={side}
              onChange={(s) => openLine(activeLine, mode, s)}
            />
          </div>
        </div>

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_410px] xl:gap-7">
          {/* Board column */}
          <div className="mx-auto w-full max-w-[720px] xl:max-w-[min(740px,calc(100dvh-240px))]">
            <Board
              fen={currentFen}
              orientation={orientation}
              lastMove={lastMove}
              checkSquare={checkSquare}
              arrows={arrows}
              fxSquare={fxSquare}
              movable={canMove ? (mode === "learn" && nextStep ? nextStep.color : side) : "none"}
              onMove={onMove}
              getDests={getDests}
              coords
            />

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              {mode === "learn" ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setPly(0)}
                    disabled={ply === 0}
                    aria-label="Start"
                  >
                    <ChevronFirst size={17} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setPly((p) => Math.max(0, p - 1))}
                    disabled={ply === 0}
                    aria-label="Previous"
                  >
                    <ChevronLeft size={17} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setPly((p) => Math.min(totalMoves, p + 1))}
                    disabled={ply >= totalMoves}
                    aria-label="Next"
                  >
                    <ChevronRight size={17} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setPly(totalMoves)}
                    disabled={ply >= totalMoves}
                    aria-label="End"
                  >
                    <ChevronLast size={17} />
                  </button>
                  <span className="ml-1 text-[11px] font-semibold text-faint tabular-nums">
                    {ply}/{totalMoves}
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="btn-soft px-3 py-2 text-xs"
                    disabled={!canMove || showHint}
                    onClick={() => {
                      setShowHint(true);
                      setHintUsed(true);
                      setCoachMood("warning");
                      setCoachMessage(
                        `Hint: try moving to ${nextStep?.to.toUpperCase()} (${nextStep?.san}).`,
                      );
                      setCoachSpoken({
                        text: buildOpeningSpokenLine({
                          mode: "quiz",
                          event: "hint",
                          san: nextStep?.san,
                        }),
                        key: `hint-${activeLine.key}-${ply}`,
                      });
                    }}
                  >
                    <Lightbulb size={14} className="text-brilliant" /> Hint
                  </button>
                  <button
                    type="button"
                    className="btn-soft px-3 py-2 text-xs"
                    onClick={() => openLine(activeLine, "quiz", side)}
                  >
                    <RotateCcw size={14} /> Restart
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="btn-soft px-3 py-2 text-xs"
                  onClick={() => void askStockfish()}
                  disabled={sfBusy || engineStatus !== "ready"}
                >
                  {sfBusy ? <Spinner size={13} /> : <Cpu size={14} className="text-primary" />} Ask
                  Stockfish
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setOrientation((o) => (o === "white" ? "black" : "white"))}
                  aria-label="Flip board"
                  title="Flip board"
                >
                  <ArrowUpDown size={16} />
                </button>
              </div>
            </div>
          </div>

          {/* Side panel */}
          <div className="flex flex-col gap-3 xl:sticky xl:top-[4.75rem]">
            <div className="card p-4">
              <CoachAvatar
                flat
                mood={coachMood}
                message={coachMessage}
                spokenText={coachSpoken?.text ?? null}
                autoSpeak
                speakKey={coachSpoken?.key ?? null}
                sublabel={`Coach · ${activeLine.branch}`}
              />
              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between text-[10.5px] font-semibold text-faint">
                  <span>Line progress</span>
                  <span className="tabular-nums">
                    {ply}/{totalMoves} moves
                  </span>
                </div>
                <ProgressBar value={totalMoves ? (ply / totalMoves) * 100 : 0} />
              </div>
            </div>

            {/* Post-mastery / completion Boss Match card */}
            {(quizComplete || learnFinished) && (
              <div className="card border-primary/40 bg-bg-2 p-4">
                <div className="flex items-center gap-2 text-sm font-extrabold text-ink">
                  <Sparkles size={16} className="text-primary" />{" "}
                  {quizComplete ? "Opening Quiz Complete!" : "Line Studied!"}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {quizComplete
                    ? `Mistakes: ${wrongCount} · Hints: ${hintUsed ? "Yes" : "No"}. Now test this opening against a bot playing the main line into a real middlegame & endgame.`
                    : "Try Quiz mode to test memory, or launch a full game where the bot stays on this opening line until middlegame & mate."}
                </p>

                <div className="mt-3">
                  <label
                    className="mb-1 block text-[10.5px] font-bold tracking-wider text-faint uppercase"
                    htmlFor="boss-band"
                  >
                    Choose bot strength for Boss Match
                  </label>
                  <select
                    id="boss-band"
                    className="input py-2 text-xs"
                    value={bossBandId}
                    onChange={(e) => setBossBandId(e.target.value)}
                  >
                    <option value={FULL_STRENGTH_BAND.id}>
                      Full Strength · Stockfish 19 (always best move)
                    </option>
                    {ELO_BANDS.map((b) => (
                      <option key={b.id} value={b.id}>
                        Band {b.label} · {b.tagline} (≈{b.expectedAccuracy}% acc)
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  className="btn-primary mt-2.5 w-full px-3 py-2.5 text-xs"
                  onClick={() => launchBossMatch(bossBandId)}
                >
                  <Swords size={15} /> Play Boss Match ({activeLine.branch} → Mate)
                </button>

                <div className="mt-2 grid grid-cols-2 gap-2">
                  {mode === "learn" ? (
                    <button
                      type="button"
                      className="btn-soft px-3 py-2 text-xs"
                      onClick={() => openLine(activeLine, "quiz", side)}
                    >
                      <GraduationCap size={14} /> Start Quiz
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn-soft px-3 py-2 text-xs"
                      onClick={() => openLine(activeLine, "quiz", side)}
                    >
                      <RotateCcw size={14} /> Drill again
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-soft px-3 py-2 text-xs"
                    onClick={nextVariation}
                  >
                    <ChevronRight size={14} /> Next line
                  </button>
                </div>
              </div>
            )}

            <div className="card flex flex-col overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <span className="text-sm font-bold text-ink">Opening line</span>
                <span className="text-[11px] text-faint">
                  {mode === "quiz" ? "Revealed as you play" : `${totalMoves} plies`}
                </span>
              </div>
              <MoveList
                sanMoves={mode === "quiz" && !quizComplete ? sanMoves.slice(0, ply) : sanMoves}
                currentPly={ply}
                onSelect={mode === "learn" ? setPly : undefined}
                className="max-h-[260px] min-h-[110px]"
              />
            </div>
          </div>
        </div>

        {pendingPromotion && (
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
                      handleMoveAttempt(pendingPromotion.from, pendingPromotion.to, p);
                      setPendingPromotion(null);
                    }}
                  >
                    <img
                      src={`/pieces/${side}${p.toUpperCase()}.svg`}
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
    );
  }

  // =========================================================================
  // BRANCH LINES VIEW
  // =========================================================================
  if (selectedFamily && selectedBranch) {
    const branchMastered = selectedBranch.lines.filter(
      (l) => progressMap.get(l.key)?.mastered,
    ).length;
    return (
      <div className="page">
        <div className="mx-auto max-w-5xl">
          <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-faint">
            <button
              type="button"
              className="cursor-pointer hover:text-ink"
              onClick={() => {
                setSelectedBranch(null);
                setSelectedFamily(null);
              }}
            >
              Openings
            </button>
            <ChevronRight size={12} />
            <button
              type="button"
              className="cursor-pointer hover:text-ink"
              onClick={() => setSelectedBranch(null)}
            >
              {selectedFamily.family}
            </button>
            <ChevronRight size={12} />
            <span className="text-ink">{selectedBranch.branch}</span>
          </div>

          <div className="card mb-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="chip border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] text-primary-2">
                    {selectedBranch.eco}
                  </span>
                  <span className="chip px-2 py-0.5 text-[10px]">
                    {selectedFamily.side === "w" ? "White" : "Black"}
                  </span>
                </div>
                <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-ink">
                  {selectedFamily.family}:{" "}
                  <span className="text-primary">{selectedBranch.branch}</span>
                </h2>
              </div>
              <div className="text-right text-xs text-muted">
                <div className="font-bold text-ink tabular-nums">
                  {branchMastered}/{selectedBranch.lines.length} mastered
                </div>
                <div className="mt-1 w-32">
                  <ProgressBar
                    value={
                      selectedBranch.lines.length
                        ? (branchMastered / selectedBranch.lines.length) * 100
                        : 0
                    }
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {selectedBranch.lines.map((line) => {
              const prog = progressMap.get(line.key);
              const due = isOpeningDue(prog);
              return (
                <div
                  key={line.key}
                  className="card flex flex-col gap-3 p-4 transition-colors hover:border-line-2 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-primary">
                        {line.eco}
                      </span>
                      <span className="text-[13.5px] font-bold text-ink">{line.name}</span>
                      {prog?.mastered && (
                        <span className="chip border-primary/30 bg-primary/15 px-2 py-0.5 text-[10px] text-primary">
                          <CheckCircle2 size={10} /> Mastered
                        </span>
                      )}
                      {due && !prog?.mastered && (
                        <span className="chip border-warn/30 bg-warn/12 px-2 py-0.5 text-[10px] text-warn">
                          <Clock size={10} /> Due
                        </span>
                      )}
                      {prog && !prog.mastered && prog.streak > 0 && (
                        <span className="chip px-2 py-0.5 text-[10px] text-muted">
                          Streak {prog.streak}/3
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[11.5px] leading-relaxed text-faint">
                      {line.sanLine}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      className="btn-soft px-3 py-2 text-xs"
                      onClick={() => openLine(line, "learn", selectedFamily.side)}
                    >
                      <BookOpen size={14} /> Learn
                    </button>
                    <button
                      type="button"
                      className="btn-primary px-3 py-2 text-xs"
                      onClick={() => openLine(line, "quiz", selectedFamily.side)}
                    >
                      <GraduationCap size={14} /> Quiz
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // FAMILY BRANCHES VIEW (grouped prefix tree instead of flat 400-line dump)
  // =========================================================================
  if (selectedFamily) {
    const q = varQuery.trim().toLowerCase();
    const visibleBranches = selectedFamily.branches.filter((b) => {
      if (!q) return true;
      return (
        b.branch.toLowerCase().includes(q) ||
        b.lines.some((l) => l.name.toLowerCase().includes(q) || l.sanLine.toLowerCase().includes(q))
      );
    });
    const famMastered = selectedFamily.lines.filter((l) => progressMap.get(l.key)?.mastered).length;
    const famStarted = selectedFamily.lines.filter((l) => progressMap.has(l.key)).length;

    return (
      <div className="page">
        <div className="mx-auto max-w-5xl">
          <button
            type="button"
            className="btn-ghost mb-3 px-2.5 py-1.5 text-xs"
            onClick={() => {
              setSelectedFamily(null);
              setVarQuery("");
            }}
          >
            <ArrowLeft size={14} /> All opening families
          </button>

          <div className="card mb-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="chip border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] text-primary-2">
                    {selectedFamily.eco}
                  </span>
                  {selectedFamily.isStarter && (
                    <span className="chip border-warn/30 bg-warn/10 px-2 py-0.5 text-[10px] text-warn">
                      <Star size={10} /> 1000+ Starter
                    </span>
                  )}
                  <span className="chip px-2 py-0.5 text-[10px]">
                    {selectedFamily.side === "w" ? "White opening" : "Black defense"}
                  </span>
                </div>
                <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-ink">
                  {selectedFamily.family}
                </h2>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
                  {selectedFamily.tip}
                </p>
              </div>
              <div className="text-right text-xs text-muted">
                <div className="font-bold text-ink tabular-nums">
                  {famMastered} mastered · {famStarted} started
                </div>
                <div className="text-[11px] text-faint">
                  {selectedFamily.branches.length} branches · {selectedFamily.count} lines
                </div>
                <div className="mt-1.5 w-36">
                  <ProgressBar
                    value={selectedFamily.count ? (famMastered / selectedFamily.count) * 100 : 0}
                  />
                </div>
              </div>
            </div>

            <div className="relative mt-4">
              <Search
                size={15}
                className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint"
              />
              <input
                id="opening-branch-search"
                name="opening-branch-search"
                className="input pl-9"
                placeholder={`Search ${selectedFamily.family} branches (e.g. Main Line, Gambit, Najdorf)…`}
                value={varQuery}
                onChange={(e) => setVarQuery(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleBranches.map((br) => {
              const mastered = br.lines.filter((l) => progressMap.get(l.key)?.mastered).length;
              const started = br.lines.filter((l) => progressMap.has(l.key)).length;
              const leadLine = br.lines.find((l) => l.moves.length >= 6) ?? br.lines[0];
              return (
                <div
                  key={br.branch}
                  className="card flex flex-col p-4 transition-colors hover:border-primary/35"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="chip border-primary/20 bg-primary/8 px-2 py-0.5 text-[10px] text-primary-2">
                      {br.eco}
                    </span>
                    <span className="text-[11px] text-faint tabular-nums">
                      {br.lines.length} {br.lines.length === 1 ? "line" : "lines"}
                    </span>
                  </div>
                  <div className="mt-2 text-[14.5px] font-extrabold text-ink">{br.branch}</div>
                  {leadLine && (
                    <div className="mt-1 truncate font-mono text-[11px] text-faint">
                      {leadLine.sanLine}
                    </div>
                  )}

                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-[10px] text-muted">
                      <span>
                        {mastered}/{br.lines.length} mastered
                      </span>
                      {started > 0 && <span>{started} practiced</span>}
                    </div>
                    <ProgressBar value={br.lines.length ? (mastered / br.lines.length) * 100 : 0} />
                  </div>

                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      className="btn-soft flex-1 px-2.5 py-2 text-xs"
                      onClick={() => setSelectedBranch(br)}
                    >
                      <Play size={12} fill="currentColor" /> Open
                    </button>
                    {leadLine && (
                      <button
                        type="button"
                        className="btn-soft px-3 py-2 text-xs hover:border-primary/40 hover:text-primary"
                        onClick={() => {
                          setSelectedBranch(br);
                          openLine(leadLine, "learn", selectedFamily.side);
                        }}
                      >
                        Learn
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // CATALOG BROWSE VIEW
  // =========================================================================
  return (
    <div className="page">
      <div className="mx-auto max-w-6xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-bold tracking-[-0.025em] text-ink">Openings</h1>
            <p className="text-[12px] text-muted">
              Study 3,865 ECO lines or explore your own Chess.com win/loss stats.
            </p>
          </div>
          <Segmented<"catalog" | "explorer">
            options={[
              { value: "catalog", label: "Opening catalog" },
              { value: "explorer", label: "My explorer" },
            ]}
            value={openingsTab}
            onChange={setOpeningsTab}
          />
        </div>

        {openingsTab === "explorer" ? (
          <PersonalExplorer />
        ) : (
          <>
            <div className="card mb-4 p-5 sm:p-6">
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <CoachAvatar
                  flat
                  mood="idle"
                  message={`All ${TOTAL_OPENINGS.toLocaleString()} ECO openings grouped cleanly into ${families.length} families & named branches. Learn interactively, master 3/3 in Quiz, then play a Boss Match!`}
                  sublabel="2D Opening Coach"
                  className="max-w-2xl flex-1"
                />
                <div className="grid shrink-0 grid-cols-3 gap-2">
                  <div className="card-2 px-3 py-2 text-center">
                    <div className="text-[9.5px] font-bold tracking-wider text-faint uppercase">
                      Mastered
                    </div>
                    <div className="text-lg font-extrabold text-primary-2 tabular-nums">
                      {stats.mastered}
                    </div>
                  </div>
                  <div className="card-2 px-3 py-2 text-center">
                    <div className="text-[9.5px] font-bold tracking-wider text-faint uppercase">
                      Due
                    </div>
                    <div className="text-lg font-extrabold text-warn tabular-nums">{stats.due}</div>
                  </div>
                  <div className="card-2 px-3 py-2 text-center">
                    <div className="text-[9.5px] font-bold tracking-wider text-faint uppercase">
                      Accuracy
                    </div>
                    <div className="text-lg font-extrabold text-ink tabular-nums">
                      {stats.accuracy !== null ? `${stats.accuracy}%` : "—"}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-md">
                <Search
                  size={15}
                  className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint"
                />
                <input
                  id="opening-catalog-search"
                  name="opening-catalog-search"
                  className="input pl-9"
                  placeholder="Search opening, branch, ECO, or moves…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["starter", "1000+ Starter"],
                    ["due", `Due (${stats.due})`],
                    ["all", `All (${families.length})`],
                    ["w", "White"],
                    ["b", "Black"],
                    ["mastered", "Mastered"],
                  ] as Array<[CatalogFilter, string]>
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFilter(val)}
                    className={cn(
                      "cursor-pointer rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors",
                      filter === val
                        ? "border-ink bg-ink font-semibold text-bg"
                        : "border-line bg-surface text-muted hover:bg-surface-2 hover:text-ink",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredFamilies.length === 0 ? (
              <div className="card px-6 py-12 text-center text-xs text-muted">
                No openings match your filter. Try switching to “All” or clearing the search box.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredFamilies.map((f) => {
                  const famMastered = f.lines.filter(
                    (l) => progressMap.get(l.key)?.mastered,
                  ).length;
                  const famStarted = f.lines.filter((l) => progressMap.has(l.key)).length;
                  const quickLine = f.lines.find((l) => l.moves.length >= 6) ?? f.lines[0];
                  return (
                    <div
                      key={f.family}
                      className="card flex flex-col p-4 transition-colors hover:border-primary/35"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="chip border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] text-primary-2">
                            {f.eco}
                          </span>
                          <span className="chip px-2 py-0.5 text-[10px]">
                            {f.side === "w" ? "White" : "Black"}
                          </span>
                          {f.isStarter && <Star size={13} className="text-warn" />}
                        </div>
                        <span className="text-[11px] font-medium text-faint tabular-nums">
                          {f.branches.length} {f.branches.length === 1 ? "branch" : "branches"} ·{" "}
                          {f.count}
                        </span>
                      </div>
                      <div className="mt-2.5 text-[15px] font-extrabold text-ink">{f.family}</div>
                      <p className="mt-1 flex-1 text-xs leading-relaxed text-muted">{f.tip}</p>

                      <div className="mt-3">
                        <div className="mb-1 flex justify-between text-[10px] text-muted">
                          <span>{famMastered} mastered</span>
                          {famStarted > 0 ? (
                            <span>{famStarted} practiced</span>
                          ) : (
                            <span className="text-faint">Not started</span>
                          )}
                        </div>
                        <ProgressBar value={f.count ? (famMastered / f.count) * 100 : 0} />
                      </div>

                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          className="btn-soft flex-1 px-3 py-2 text-xs hover:border-line-2 hover:text-ink"
                          onClick={() => setSelectedFamily(f)}
                        >
                          <Play size={12} fill="currentColor" /> Branches
                        </button>
                        {quickLine && (
                          <button
                            type="button"
                            className="btn-soft px-3 py-2 text-xs"
                            onClick={() => {
                              setSelectedFamily(f);
                              openLine(quickLine, "quiz", f.side);
                            }}
                            title="Quiz the main line"
                          >
                            <GraduationCap size={14} /> Quiz
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
