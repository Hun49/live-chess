import { Chess } from "chess.js";
import {
  ArrowUpDown,
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileUp,
  Lightbulb,
  Plus,
  Radar,
  RotateCcw,
  ScanSearch,
  Sparkles,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Board } from "@/components/Board";
import { ChessComPanel } from "@/components/ChessComPanel";
import { CoachAvatar, type CoachMood } from "@/components/CoachAvatar";
import { EvalBar } from "@/components/EvalBar";
import { EvalGraph } from "@/components/EvalGraph";
import { MoveList } from "@/components/MoveList";
import { ReportView, isFullSummary } from "@/components/ReportView";
import { EmptyState, ProgressBar, Segmented, Spinner } from "@/components/common";
import { useEngine } from "@/context/EngineContext";
import { useGames } from "@/context/GamesContext";
import { useSettings } from "@/context/SettingsContext";
import { useToast } from "@/context/ToastContext";
import {
  analyzeGame,
  loadPgn,
  terminalScore,
  type GameSummary,
  type ParsedGame,
} from "@/engine/analysis";
import {
  computeThreatRadar,
  explainMoveCoach,
  kingsInCheckSquare,
  legalDests,
  pvLineText,
  pvToSan,
  uciToSan,
} from "@/engine/chess-utils";
import { buildAnalysisSpokenLine } from "@/engine/coach-script";
import { evalText, formatScore, scoreWinPercent } from "@/engine/metrics";
import type { EvalResult } from "@/engine/types";
import { api, type ChessComProfile } from "@/lib/api";
import { playSound } from "@/lib/sounds";
import { cn, downloadText } from "@/lib/utils";
import { classifyWeaknessCategory, parseClockSecondsFromPgn } from "@/lib/weakness";

const EXAMPLE_PGN = `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.??.??"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7
8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7
14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8# 1-0`;

type Loaded =
  | { mode: "position"; fen: string }
  | { mode: "game"; game: ParsedGame; pgn: string; title: string };
type PanelTab = "moves" | "lines" | "report";

function gameTitle(game: ParsedGame): string {
  const w = game.headers.White;
  const b = game.headers.Black;
  if (w && b) return `${w} vs ${b}`;
  if (game.headers.Event) return game.headers.Event;
  return "Analyzed game";
}

export default function AnalyzePage() {
  const { engine, getAnalysisPool, cache, status: engineStatus } = useEngine();
  const { analysisDepth } = useSettings();
  const { saveGame } = useGames();
  const { toast } = useToast();
  const navigate = useNavigate();
  const routeSearch = useSearch({ from: "/analyze" });
  const setSearch = useCallback(
    (next: { game?: string; fen?: string; ply?: string }, opts?: { replace?: boolean }) => {
      void navigate({ to: "/analyze", search: next, replace: opts?.replace ?? true });
    },
    [navigate],
  );

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [analysis, setAnalysis] = useState<GameSummary | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [refining, setRefining] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [currentPly, setCurrentPly] = useState(0);
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [tab, setTab] = useState<PanelTab>("moves");
  const [preview, setPreview] = useState<EvalResult | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [showArrow, setShowArrow] = useState(true);
  const [showRadar, setShowRadar] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [retryState, setRetryState] = useState<{
    status: "active" | "solved" | "wrong";
    lastPlayed?: string;
  } | null>(null);
  const [mainProfile, setMainProfile] = useState<ChessComProfile | null>(null);
  const [playerSide, setPlayerSide] = useState<"w" | "b" | "both" | null>(null);
  const [askSidePrompt, setAskSidePrompt] = useState(false);
  const harvestedForRef = useRef<string | null>(null);

  useEffect(() => {
    void api
      .listChessComProfiles()
      .then((res) => {
        const main = res.profiles.find((p) => p.isMain) ?? null;
        setMainProfile(main);
      })
      .catch(() => undefined);
  }, []);

  const matchMainSide = useCallback(
    (headers: Record<string, string>, main: ChessComProfile | null): "w" | "b" | null => {
      if (!main) return null;
      const targets = [main.username.toLowerCase(), main.displayName.toLowerCase()].filter(Boolean);
      const w = (headers.White ?? "").toLowerCase().trim();
      const b = (headers.Black ?? "").toLowerCase().trim();
      if (targets.includes(w)) return "w";
      if (targets.includes(b)) return "b";
      return null;
    },
    [],
  );

  // Re-check main Chess.com account if it finished loading after a game was already opened
  useEffect(() => {
    if (!loaded || loaded.mode !== "game" || playerSide !== null || !mainProfile) return;
    const matched = matchMainSide(loaded.game.headers, mainProfile);
    if (matched) {
      setPlayerSide(matched);
      setAskSidePrompt(false);
      setOrientation(matched === "b" ? "black" : "white");
    }
  }, [loaded, playerSide, mainProfile, matchMainSide]);

  const harvestForSide = useCallback(
    async (
      summary: GameSummary,
      gameSteps: ParsedGame["steps"],
      pgn: string,
      title: string,
      targetGameId: string | null,
      side: "w" | "b" | "both",
    ) => {
      const clocks = parseClockSecondsFromPgn(pgn);
      const items = summary.moves
        .filter((m) => {
          if (side !== "both" && m.color !== side) return false;
          return (
            (m.classification === "blunder" || m.classification === "miss" || m.loss >= 15) &&
            m.bestMoveUci &&
            m.bestMoveSan &&
            m.bestMoveUci !== m.uci
          );
        })
        .map((m) => {
          const st = gameSteps[m.ply - 1];
          if (!st) return null;
          return {
            ply: m.ply,
            fenBefore: st.fenBefore,
            playedSan: m.san,
            playedUci: m.uci,
            bestSan: m.bestMoveSan!,
            bestUci: m.bestMoveUci!,
            color: m.color,
            classification: m.classification === "miss" ? ("miss" as const) : ("blunder" as const),
            winLoss: m.loss,
            category: classifyWeaknessCategory({
              ply: m.ply,
              fenBefore: st.fenBefore,
              fenAfter: st.fenAfter,
              playedColor: m.color,
              clockSec: clocks[m.ply - 1] ?? null,
            }),
          };
        })
        .filter((x): x is NonNullable<typeof x> => !!x);
      if (items.length > 0) {
        await api
          .harvestDrills({
            gameId: targetGameId,
            source: "analysis",
            title,
            openingName: summary.opening?.name ?? null,
            items,
          })
          .catch(() => undefined);
      }
    },
    [],
  );

  // Input form state
  const [inputMode, setInputMode] = useState<"pgn" | "fen" | "chesscom">("pgn");
  const [text, setText] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);

  const runIdRef = useRef(0);
  const loadedGameIdRef = useRef<string | null>(null);
  const savedIdRef = useRef<string | null>(null);
  const loadedFenRef = useRef<string | null>(null);
  const analysisRef = useRef<GameSummary | null>(null);
  const reviewingRef = useRef(false);
  analysisRef.current = analysis;
  reviewingRef.current = reviewing;
  savedIdRef.current = savedId;
  const engineRef = useRef(engine);
  engineRef.current = engine;

  // Cancel any in-flight review when leaving the page.
  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      engineRef.current?.cancelCurrent();
    };
  }, []);

  const steps = loaded?.mode === "game" ? loaded.game.steps : [];
  const totalPlies = steps.length;

  const fen = loaded
    ? loaded.mode === "position"
      ? loaded.fen
      : currentPly === 0
        ? loaded.game.startFen
        : steps[Math.min(currentPly, steps.length) - 1].fenAfter
    : "";
  const currentStep = loaded?.mode === "game" && currentPly > 0 ? steps[currentPly - 1] : null;
  const retrying = retryState?.status === "active" || retryState?.status === "wrong";
  const boardFen = retrying && currentStep ? currentStep.fenBefore : fen;
  const turn: "w" | "b" = boardFen.split(" ")[1] === "b" ? "b" : "w";
  const lastMove =
    loaded?.mode === "game" && currentPly > 0
      ? { from: steps[currentPly - 1].from, to: steps[currentPly - 1].to }
      : null;
  const checkSquare = useMemo(() => (boardFen ? kingsInCheckSquare(boardFen) : null), [boardFen]);

  // ---------- loaders ----------
  const stopAnalysis = useCallback(() => {
    runIdRef.current += 1;
    reviewingRef.current = false;
    analysisRef.current = null;
    engine?.cancelCurrent();
    setReviewing(false);
  }, [engine]);

  const applyGame = useCallback(
    (
      game: ParsedGame,
      pgn: string,
      title: string,
      saved: GameSummary | null,
      savedGameId: string | null,
      initialPly = 0,
      knownSide?: "w" | "b" | null,
    ) => {
      stopAnalysis();
      loadedGameIdRef.current = savedGameId;
      loadedFenRef.current = null;
      harvestedForRef.current = null;
      setLoaded({ mode: "game", game, pgn, title });
      const full = saved && isFullSummary(saved) ? saved : null;
      setAnalysis(full);
      setSavedId(savedGameId);
      const clampedPly = Math.max(0, Math.min(game.steps.length, initialPly));
      setCurrentPly(clampedPly);
      const detected = knownSide ?? matchMainSide(game.headers, mainProfile);
      setPlayerSide(detected);
      setAskSidePrompt(!detected);
      setOrientation(detected === "b" ? "black" : "white");
      setPreview(null);
      setProgress({ done: 0, total: game.steps.length + 1 });
      setTab(clampedPly > 0 ? "moves" : full ? "report" : "moves");
    },
    [stopAnalysis, matchMainSide, mainProfile],
  );

  const applyPosition = useCallback(
    (rawFen: string) => {
      let canonical: string;
      try {
        canonical = new Chess(rawFen.trim()).fen();
      } catch {
        return false;
      }
      stopAnalysis();
      loadedGameIdRef.current = null;
      loadedFenRef.current = canonical;
      setLoaded({ mode: "position", fen: canonical });
      setAnalysis(null);
      setSavedId(null);
      setCurrentPly(0);
      setOrientation("white");
      setPreview(null);
      setTab("lines");
      return true;
    },
    [stopAnalysis],
  );

  // Deep-link: ?game=<id>[&ply=<n>]
  const gameParam = routeSearch.game ?? null;
  const plyParam = routeSearch.ply ?? null;
  useEffect(() => {
    if (!gameParam || gameParam === loadedGameIdRef.current) return;
    let alive = true;
    (async () => {
      try {
        const g = await api.getGame(gameParam);
        if (!alive) return;
        let parsed: ParsedGame;
        try {
          parsed = loadPgn(g.pgn);
        } catch {
          toast("Saved PGN could not be read", "error");
          return;
        }
        const parsedPly = Number.parseInt(plyParam ?? "", 10);
        const initialPly = Number.isFinite(parsedPly) ? parsedPly : 0;
        applyGame(
          parsed,
          g.pgn,
          g.title,
          isFullSummary(g.summary) ? g.summary : null,
          g.id,
          initialPly,
          g.userColor ?? null,
        );
      } catch {
        if (alive) toast("Could not load that saved game", "error");
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameParam]);

  // Deep-link: ?fen=<fen>
  const fenParam = routeSearch.fen ?? null;
  useEffect(() => {
    if (!fenParam) return;
    if (loadedFenRef.current === fenParam) return;
    applyPosition(fenParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fenParam]);

  // ---------- input submit ----------
  const submitGameText = useCallback(
    (raw: string, mode: "pgn" | "fen") => {
      setInputError(null);
      if (mode === "fen") {
        const candidate = raw.trim();
        if (!candidate) {
          setInputError("Paste a FEN or EPD position first.");
          return;
        }
        // EPD may include operations after 4 fields — keep the first 4 + defaults
        const parts = candidate.split(/\s+/);
        const fen4 = parts.slice(0, 4).join(" ");
        if (!applyPosition(parts.length >= 4 ? `${fen4} 0 1` : candidate)) {
          setInputError(
            "That FEN is not valid. Example: rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
          );
        } else {
          setSearch({ fen: parts.length >= 4 ? `${fen4} 0 1` : candidate }, { replace: true });
        }
        return;
      }
      try {
        const parsed = loadPgn(raw);
        applyGame(parsed, raw.trim(), gameTitle(parsed), null, null);
        setSearch({}, { replace: true });
      } catch (err) {
        setInputError(err instanceof Error ? err.message : "Could not read that PGN.");
      }
    },
    [applyGame, applyPosition, setSearch],
  );

  const onFile = async (file: File | undefined | null) => {
    if (!file) return;
    try {
      const content = await file.text();
      setInputMode("pgn");
      setText(content);
      submitGameText(content, "pgn");
    } catch {
      setInputError("Could not read that file.");
    }
  };

  const resetToInput = () => {
    stopAnalysis();
    loadedGameIdRef.current = null;
    loadedFenRef.current = null;
    setLoaded(null);
    setAnalysis(null);
    setSavedId(null);
    setPreview(null);
    setSearch({}, { replace: true });
  };

  // ---------- full-game analysis (2-pass progressive + parallel worker pool) ----------
  // Note: no effect cleanup here on purpose — state updates from this run (reviewing,
  // progress) re-render the page and must not cancel it. Cancellation happens in
  // stopAnalysis() (new game / reset), the unmount effect above, and shouldCancel.
  useEffect(() => {
    if (!loaded || loaded.mode !== "game") return;
    if (engineStatus !== "ready" || !engine) return;
    if (analysisRef.current || reviewingRef.current) return;
    const myRun = ++runIdRef.current;
    reviewingRef.current = true;
    setReviewing(true);
    setRefining(false);
    setProgress({ done: 0, total: loaded.game.steps.length + 1 });
    const existingId = savedIdRef.current;
    const currentLoaded = loaded;
    (async () => {
      try {
        const pool = await getAnalysisPool().catch(() => [engine]);
        const extraEngines = pool.slice(1);
        // Pass 1: fast node-budgeted scan (skips book & forced moves, never stalls on sharp middlegames)
        const fastSummary = await analyzeGame(engine, currentLoaded.game.steps, {
          startFen: currentLoaded.game.startFen,
          depth: Math.min(analysisDepth, 11),
          nodes: 85_000,
          cache,
          extraEngines,
          skipBookMoves: true,
          onProgress: (done, total) => {
            if (runIdRef.current === myRun) setProgress({ done, total });
          },
          shouldCancel: () => runIdRef.current !== myRun,
        });
        if (runIdRef.current !== myRun || !fastSummary) {
          if (runIdRef.current === myRun) {
            reviewingRef.current = false;
            setReviewing(false);
          }
          return;
        }
        analysisRef.current = fastSummary;
        setAnalysis(fastSummary);
        setReviewing(false);
        reviewingRef.current = false;

        let finalSummary = fastSummary;
        // Pass 2: adaptive turning-point refinement (only deep-search swings, sacrifices & opening exit!)
        if (analysisDepth > 11) {
          const refineOnlyPositions = new Set<number>();
          const bookEnd = fastSummary.opening?.plies ?? 0;
          for (
            let i = bookEnd;
            i < Math.min(bookEnd + 3, currentLoaded.game.steps.length + 1);
            i++
          ) {
            refineOnlyPositions.add(i);
          }
          for (const mv of fastSummary.moves) {
            if (
              mv.loss >= 4 ||
              mv.classification === "brilliant" ||
              mv.classification === "great" ||
              mv.classification === "inaccuracy" ||
              mv.classification === "mistake" ||
              mv.classification === "miss" ||
              mv.classification === "blunder"
            ) {
              refineOnlyPositions.add(mv.ply - 1);
              refineOnlyPositions.add(mv.ply);
            }
          }
          if (refineOnlyPositions.size > 0) {
            setRefining(true);
            setProgress({ done: 0, total: currentLoaded.game.steps.length + 1 });
            const deepSummary = await analyzeGame(engine, currentLoaded.game.steps, {
              startFen: currentLoaded.game.startFen,
              depth: analysisDepth,
              cache,
              extraEngines,
              skipBookMoves: true,
              refineOnlyPositions,
              seedSummary: fastSummary,
              onProgress: (done, total) => {
                if (runIdRef.current === myRun) setProgress({ done, total });
              },
              shouldCancel: () => runIdRef.current !== myRun,
            });
            if (runIdRef.current !== myRun) return;
            setRefining(false);
            if (deepSummary) {
              finalSummary = deepSummary;
              analysisRef.current = deepSummary;
              setAnalysis(deepSummary);
            }
          }
        }

        let targetGameId = existingId;
        if (!existingId && runIdRef.current === myRun) {
          const saved = await saveGame({
            type: "analysis",
            title: currentLoaded.title,
            pgn: currentLoaded.pgn,
            result: currentLoaded.game.result,
            summary: finalSummary,
          });
          if (saved && runIdRef.current === myRun) {
            targetGameId = saved.id;
            setSavedId(saved.id);
            loadedGameIdRef.current = saved.id;
            toast("Analysis saved to history", "success");
          }
        }

        // Auto-harvest only the user's side if matched/selected (otherwise wait for the inline side prompt!)
        if (
          playerSide &&
          runIdRef.current === myRun &&
          harvestedForRef.current !== `${targetGameId ?? currentLoaded.title}:${playerSide}`
        ) {
          harvestedForRef.current = `${targetGameId ?? currentLoaded.title}:${playerSide}`;
          void harvestForSide(
            finalSummary,
            currentLoaded.game.steps,
            currentLoaded.pgn,
            currentLoaded.title,
            targetGameId,
            playerSide,
          );
        }
      } catch (err) {
        console.error(err);
        if (runIdRef.current === myRun) {
          reviewingRef.current = false;
          setReviewing(false);
          setRefining(false);
          toast("Analysis failed — try reloading the engine", "error");
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, engineStatus, engine, analysisDepth, saveGame]);

  const terminal = useMemo(() => (boardFen ? terminalScore(boardFen) : null), [boardFen]);

  // ---------- position preview (skipped while Pass 1 review runs so it never competes) ----------
  useEffect(() => {
    if (!loaded || engineStatus !== "ready" || !engine) return;
    if (reviewing || refining) return;
    if (!boardFen || terminal) {
      setPreview(null);
      setPreviewBusy(false);
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const depth = Math.min(18, analysisDepth + 1);
    setPreviewBusy(true);

    (async () => {
      try {
        const hit = await cache.get(boardFen, depth, 3);
        if (!alive) return;
        if (hit) {
          setPreview(hit);
          setPreviewBusy(false);
          return;
        }
      } catch {
        /* cache is best-effort */
      }
      timer = setTimeout(() => {
        if (!alive) return;
        engine
          .evaluate(boardFen, { depth, multipv: 3, signal: controller.signal })
          .then((res) => {
            if (!alive) return;
            setPreviewBusy(false);
            if (!res.cancelled && res.lines.length) {
              setPreview(res);
              void cache.put(boardFen, depth, 3, res);
            }
          })
          .catch(() => {
            if (alive) setPreviewBusy(false);
          });
      }, 120);
    })();

    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      controller.abort();
    };
  }, [boardFen, terminal, loaded, engineStatus, engine, analysisDepth, cache, reviewing, refining]);

  // Keyboard navigation
  useEffect(() => {
    if (!loaded) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (loaded.mode !== "game") return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setCurrentPly((p) => Math.max(0, p - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setCurrentPly((p) => Math.min(totalPlies, p + 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [loaded, totalPlies]);

  const currentPreview = preview && preview.fen === boardFen ? preview : null;
  const moveInfo =
    loaded?.mode === "game" && currentPly > 0 ? analysis?.moves[currentPly - 1] : null;
  const prevMoveInfo =
    loaded?.mode === "game" && currentPly > 1 ? analysis?.moves[currentPly - 2] : null;

  useEffect(() => {
    setRetryState(null);
  }, [currentPly, loaded]);

  const isErrorMove =
    !!moveInfo &&
    (moveInfo.classification === "mistake" ||
      moveInfo.classification === "miss" ||
      moveInfo.classification === "blunder");
  const fxSquare =
    retrying || !moveInfo
      ? null
      : { square: moveInfo.to, kind: moveInfo.classification, nonce: currentPly };

  const lastBrilliantPlyRef = useRef<number>(-1);
  useEffect(() => {
    if (moveInfo?.classification === "brilliant" && lastBrilliantPlyRef.current !== currentPly) {
      lastBrilliantPlyRef.current = currentPly;
      playSound("brilliant", { gain: 0.9 });
    } else if (moveInfo?.classification !== "brilliant") {
      lastBrilliantPlyRef.current = -1;
    }
  }, [currentPly, moveInfo?.classification]);

  const coachMood: CoachMood = useMemo(() => {
    if (retryState?.status === "solved") return "pass";
    if (retryState?.status === "wrong") return "mistake";
    if (retryState?.status === "active") return "thinking";
    if (!moveInfo) return "idle";
    if (moveInfo.classification === "brilliant") return "brilliant";
    if (
      moveInfo.classification === "great" ||
      moveInfo.classification === "best" ||
      moveInfo.classification === "excellent"
    )
      return "happy";
    if (moveInfo.classification === "book") return "idle";
    if (moveInfo.classification === "inaccuracy") return "warning";
    return "mistake";
  }, [moveInfo, retryState]);

  const coachMessage = useMemo(() => {
    if (retryState?.status === "solved") {
      return `Nailed it! ${moveInfo?.bestMoveSan ?? "That"} was the exact best move!`;
    }
    if (retryState?.status === "wrong") {
      return `Not quite — ${retryState.lastPlayed ?? "that move"} isn't the top idea. Try again or tap Show best!`;
    }
    if (retryState?.status === "active" && currentStep) {
      return `Try again! Find a stronger move for ${currentStep.color === "w" ? "White" : "Black"} instead of ${currentStep.san}.`;
    }
    if (!moveInfo || !currentStep) {
      return analysis
        ? `Review complete (${Math.round(analysis.accuracy.w)}% vs ${Math.round(analysis.accuracy.b)}%). Step through moves or click any dot on the graph.`
        : "Scanning every move for accuracy, tactical swings, and Brilliant sacrifices…";
    }
    return explainMoveCoach({
      fenBefore: currentStep.fenBefore,
      san: moveInfo.san,
      bestMoveSan: moveInfo.bestMoveSan,
      classification: moveInfo.classification,
      loss: moveInfo.loss,
      openingName: analysis?.opening?.name,
    });
  }, [retryState, moveInfo, currentStep, analysis]);

  const coachSpoken = useMemo(() => {
    if (!loaded || loaded.mode !== "game" || reviewing) return null;
    if (!moveInfo || !currentStep) {
      // Speak summary ONCE when full review completes (never while scanning)
      if (analysis && !refining && currentPly === 0) {
        const myAcc =
          playerSide === "w"
            ? analysis.accuracy.w
            : playerSide === "b"
              ? analysis.accuracy.b
              : null;
        return myAcc !== null
          ? `Review's ready! You averaged ${Math.round(myAcc)} percent. Let's look at the key moments.`
          : `Review's ready! White averaged ${Math.round(analysis.accuracy.w)} percent and Black ${Math.round(analysis.accuracy.b)}.`;
      }
      return null;
    }
    const isUserMove =
      playerSide === "w" || playerSide === "b" ? moveInfo.color === playerSide : true;
    return buildAnalysisSpokenLine({
      ply: moveInfo.ply,
      fenBefore: currentStep.fenBefore,
      san: moveInfo.san,
      bestMoveSan: moveInfo.bestMoveSan,
      classification: moveInfo.classification,
      isUserMove,
      retryStatus: retryState?.status ?? null,
      lastRetryPlayed: retryState?.lastPlayed,
    });
  }, [
    loaded,
    reviewing,
    refining,
    moveInfo,
    currentStep,
    analysis,
    currentPly,
    playerSide,
    retryState,
  ]);

  const coachSpeakKey = retryState
    ? `retry-${currentPly}-${retryState.status}-${retryState.lastPlayed ?? ""}`
    : moveInfo
      ? `ply-${currentPly}-${moveInfo.classification}`
      : analysis && !refining
        ? `summary-${savedId ?? loaded?.mode}-${Math.round(analysis.accuracy.w)}`
        : null;

  const getRetryDests = useCallback(
    (from: string) => {
      if (!retrying || !currentStep) return [];
      try {
        return legalDests(new Chess(currentStep.fenBefore), from);
      } catch {
        return [];
      }
    },
    [retrying, currentStep],
  );

  const onRetryMove = useCallback(
    (from: string, to: string) => {
      if (!retrying || !currentStep || !moveInfo) return;
      try {
        const ch = new Chess(currentStep.fenBefore);
        const mv = ch.move({ from, to, promotion: "q" });
        if (!mv) return;
        const playedUci = `${from}${to}`;
        const bestBase = moveInfo.bestMoveUci?.slice(0, 4);
        if (playedUci === bestBase || mv.san === moveInfo.bestMoveSan) {
          playSound("brilliant", { gain: 0.85 });
          setRetryState({ status: "solved" });
        } else {
          playSound("illegal");
          setRetryState({ status: "wrong", lastPlayed: mv.san });
        }
      } catch {
        playSound("illegal");
      }
    },
    [retrying, currentStep, moveInfo],
  );

  let winPctWhite = 50;
  let evalLabel = "…";
  let hasEval = false;
  if (terminal) {
    const w = scoreWinPercent(terminal);
    winPctWhite = turn === "w" ? w : 100 - w;
    evalLabel = formatScore(terminal, true, turn);
    hasEval = true;
  } else if (currentPreview?.lines[0]) {
    const w = scoreWinPercent(currentPreview.lines[0].score);
    winPctWhite = turn === "w" ? w : 100 - w;
    evalLabel = formatScore(currentPreview.lines[0].score, true, turn);
    hasEval = true;
  } else if (retrying) {
    if (prevMoveInfo) {
      winPctWhite = prevMoveInfo.winPctWhite;
      evalLabel = formatScore(prevMoveInfo.scoreAfter, true, turn);
      hasEval = true;
    }
  } else if (moveInfo) {
    winPctWhite = moveInfo.winPctWhite;
    evalLabel = formatScore(moveInfo.scoreAfter, true, turn);
    hasEval = true;
  }
  const whiteAhead = hasEval ? winPctWhite >= 50 : true;

  const arrows = useMemo(() => {
    if (retrying) return [];
    if (!showArrow) return [];
    const list: Array<{ from: string; to: string; color: string }> = [];
    if (
      moveInfo &&
      moveInfo.bestMoveUci &&
      moveInfo.bestMoveUci !== moveInfo.uci &&
      (isErrorMove || moveInfo.classification === "inaccuracy")
    ) {
      // Played move arrow (amber/red) + Best move arrow (emerald)
      list.push({
        from: moveInfo.from,
        to: moveInfo.to,
        color: moveInfo.classification === "inaccuracy" ? "#e7c14a" : "#ff5c61",
      });
      list.push({
        from: moveInfo.bestMoveUci.slice(0, 2),
        to: moveInfo.bestMoveUci.slice(2, 4),
        color: "#00c896",
      });
      return list;
    }
    if (currentPreview?.lines[0]?.pv[0]) {
      const uci = currentPreview.lines[0].pv[0];
      list.push({ from: uci.slice(0, 2), to: uci.slice(2, 4), color: "#00c896" });
    } else if (moveInfo?.bestMoveUci && moveInfo.bestMoveUci !== moveInfo.uci) {
      list.push({
        from: moveInfo.bestMoveUci.slice(0, 2),
        to: moveInfo.bestMoveUci.slice(2, 4),
        color: "#00c896",
      });
    }
    return list;
  }, [retrying, showArrow, moveInfo, isErrorMove, currentPreview]);

  const radarHighlights = useMemo(
    () => (showRadar && boardFen ? computeThreatRadar(boardFen) : []),
    [showRadar, boardFen],
  );

  const previewLines = useMemo(() => {
    if (!currentPreview) return [];
    return currentPreview.lines.slice(0, 3).map((line) => {
      const san = pvToSan(boardFen, line.pv, 12);
      return {
        multipv: line.multipv,
        score: formatScore(line.score, true, turn),
        text: pvLineText(san, boardFen),
        depth: line.depth,
      };
    });
  }, [currentPreview, boardFen, turn]);

  const goToPly = (ply: number) => setCurrentPly(Math.max(0, Math.min(totalPlies, ply)));

  // =========================================================================
  // Input view
  // =========================================================================
  if (!loaded) {
    return (
      <div className="page">
        <div className="mx-auto max-w-3xl">
          <div className="card animate-fade-up overflow-hidden">
            <div className="border-b border-line px-5 pt-6 pb-5 sm:px-7">
              <div className="section-title mb-1.5">Game Analyzer</div>
              <h2 className="text-[22px] font-bold tracking-[-0.025em] text-ink sm:text-[26px]">
                Analyze any game or position
              </h2>
              <p className="mt-1.5 max-w-xl text-[13px] leading-relaxed text-muted">
                Paste a PGN, enter a FEN, or sync directly from Chess.com. Every game gets Stockfish
                19 move grading, an Eval Graph, and interactive retry.
              </p>
            </div>

            <div className="p-5 sm:p-8">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <Segmented
                  options={[
                    { value: "pgn", label: "PGN game" },
                    { value: "fen", label: "FEN / EPD" },
                    { value: "chesscom", label: "Chess.com" },
                  ]}
                  value={inputMode}
                  onChange={(v) => {
                    setInputMode(v);
                    setInputError(null);
                  }}
                />
                {inputMode !== "chesscom" && (
                  <div className="flex items-center gap-2">
                    <label className="btn-soft cursor-pointer px-3 py-2 text-xs">
                      <FileUp size={14} /> Upload .pgn
                      <input
                        id="analyze-pgn-file"
                        name="analyze-pgn-file"
                        type="file"
                        accept=".pgn,.txt,text/plain"
                        className="hidden"
                        onChange={(e) => {
                          void onFile(e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn-ghost px-3 py-2 text-xs"
                      onClick={() => {
                        setInputMode("pgn");
                        setText(EXAMPLE_PGN);
                        setInputError(null);
                        submitGameText(EXAMPLE_PGN, "pgn");
                      }}
                    >
                      <Sparkles size={14} /> Try an example
                    </button>
                  </div>
                )}
              </div>

              {inputMode === "chesscom" ? (
                <ChessComPanel
                  onSelectGame={(pgn, title) => {
                    try {
                      const parsed = loadPgn(pgn);
                      applyGame(parsed, pgn.trim(), title || gameTitle(parsed), null, null);
                      setSearch({}, { replace: true });
                    } catch {
                      toast("Could not parse that Chess.com PGN", "error");
                    }
                  }}
                />
              ) : (
                <>
                  <textarea
                    id="analyze-text-input"
                    name="analyze-text-input"
                    className="input min-h-[200px] resize-y font-mono text-[12.5px] leading-relaxed"
                    spellCheck={false}
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      if (inputError) setInputError(null);
                    }}
                    placeholder={
                      inputMode === "pgn"
                        ? '[Event "Club game"]\n[White "You"]\n[Black "Opponent"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ...'
                        : "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
                    }
                  />
                  {inputError && (
                    <div className="mt-2 rounded-lg border border-danger/25 bg-danger/10 px-3 py-2 text-xs text-danger">
                      {inputError}
                    </div>
                  )}

                  <div className="mt-4 flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
                    <span className="text-center text-[11px] text-faint sm:text-left">
                      Runs in your browser via Stockfish 19 WASM
                    </span>
                    <button
                      type="button"
                      className="btn-primary w-full sm:w-auto"
                      onClick={() => submitGameText(text, inputMode)}
                      disabled={!text.trim()}
                    >
                      <ScanSearch size={16} /> Analyze {inputMode === "pgn" ? "game" : "position"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {[
              {
                title: "Accuracy & blunders",
                text: "Win-probability based grading for every single move.",
              },
              {
                title: "Best lines",
                text: "Top 3 Stockfish continuations with a best-move arrow.",
              },
              {
                title: "Critical moments",
                text: "Jump straight to the moves that decided the game.",
              },
            ].map((f) => (
              <div key={f.title} className="card px-4 py-3.5">
                <div className="text-[13px] font-bold text-ink">{f.title}</div>
                <div className="mt-1 text-[11.5px] leading-relaxed text-muted">{f.text}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // Loaded view
  // =========================================================================
  const headerWhite = loaded.mode === "game" ? loaded.game.headers.White || "White" : "White";
  const headerBlack = loaded.mode === "game" ? loaded.game.headers.Black || "Black" : "Black";
  const topColor: "w" | "b" = orientation === "white" ? "b" : "w";
  const accW = analysis && !reviewing ? analysis.accuracy.w : null;
  const accB = analysis && !reviewing ? analysis.accuracy.b : null;
  const accByColor: Record<"w" | "b", number | null> = { w: accW, b: accB };
  const nameByColor: Record<"w" | "b", string> = { w: headerWhite, b: headerBlack };
  const progressPct = progress.total ? (progress.done / progress.total) * 100 : 0;

  const choosePlayerSide = (side: "w" | "b" | "both") => {
    setPlayerSide(side);
    setAskSidePrompt(false);
    if (side === "w") setOrientation("white");
    else if (side === "b") setOrientation("black");
    if (
      loaded?.mode === "game" &&
      analysis &&
      harvestedForRef.current !== `${savedId ?? loaded.title}:${side}`
    ) {
      harvestedForRef.current = `${savedId ?? loaded.title}:${side}`;
      void harvestForSide(
        analysis,
        loaded.game.steps,
        loaded.pgn,
        loaded.title,
        savedId,
        side,
      ).then(() => {
        toast(
          side === "both"
            ? "Harvesting key mistakes from both sides"
            : `Saved ${side === "w" ? "White" : "Black"} perspective & updated drills`,
          "success",
        );
      });
    }
  };

  const PlayerRow = ({ color }: { color: "w" | "b" }) => (
    <div className="flex items-center justify-between gap-2 py-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold",
            color === "w"
              ? "border-line-2 bg-white text-zinc-900"
              : "border-zinc-700 bg-zinc-900 text-white",
          )}
        >
          {color === "w" ? "W" : "B"}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-bold text-ink">{nameByColor[color]}</span>
            {playerSide === color && (
              <span className="chip border-primary/30 bg-primary/10 px-1.5 py-0 text-[9.5px] font-bold text-primary-2">
                You
              </span>
            )}
          </div>
          <div className="text-[10px] text-faint">{color === "w" ? "White" : "Black"}</div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {loaded.mode === "position" ? (
          turn === color && (
            <span className="chip border-primary/25 bg-primary/10 text-primary">To move</span>
          )
        ) : (
          <span
            className={cn(
              "chip tabular-nums",
              accByColor[color] !== null
                ? "border-primary/25 bg-primary/10 text-primary-2"
                : "text-faint",
            )}
          >
            {accByColor[color] !== null
              ? `${accByColor[color]!.toFixed(1)}% acc`
              : reviewing
                ? "reviewing…"
                : "—"}
          </span>
        )}
      </div>
    </div>
  );

  return (
    <div className="page">
      {/* Top toolbar — compact on mobile so the board stays above the fold */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2 sm:mb-3 sm:gap-3 sm:pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[15px] font-extrabold tracking-tight text-ink sm:text-xl">
              {loaded.mode === "game" ? loaded.title : "Position analysis"}
            </h2>
            {loaded.mode === "game" && loaded.game.result !== "*" && (
              <span className="chip border-line-2 bg-surface-2 font-mono text-ink">
                {loaded.game.result}
              </span>
            )}
            {savedId && (
              <span className="chip border-primary/25 bg-primary/10 text-primary-2">
                <Check size={12} /> Saved
              </span>
            )}
          </div>
          <p className="mt-1 truncate text-xs text-muted">
            {loaded.mode === "game"
              ? `${analysis?.opening ? `${analysis.opening.eco} · ${analysis.opening.name}` : "Game review"} · ${totalPlies} ${totalPlies === 1 ? "move" : "moves"}`
              : "Single position · Stockfish's evaluation, best move and top lines"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {loaded.mode === "game" && (
            <>
              <Segmented<"w" | "b" | "both">
                options={[
                  { value: "w", label: "You: W" },
                  { value: "b", label: "You: B" },
                  { value: "both", label: "Both" },
                ]}
                value={playerSide ?? "both"}
                onChange={choosePlayerSide}
              />
              <button
                type="button"
                className="btn-soft px-3 py-2 text-xs"
                onClick={() => {
                  void navigator.clipboard?.writeText(loaded.pgn).then(
                    () => toast("PGN copied", "success"),
                    () => toast("Clipboard unavailable", "error"),
                  );
                }}
              >
                <Copy size={14} /> <span className="hidden sm:inline">Copy PGN</span>
              </button>
              <button
                type="button"
                className="btn-soft px-3 py-2 text-xs"
                onClick={() =>
                  downloadText(
                    `${loaded.title.replace(/[^\w-]+/g, "_").slice(0, 40) || "game"}.pgn`,
                    loaded.pgn,
                    "application/x-chess-pgn",
                  )
                }
              >
                <Download size={14} /> <span className="hidden sm:inline">Download</span>
              </button>
            </>
          )}
          <button type="button" className="btn-primary px-3 py-2 text-xs" onClick={resetToInput}>
            <Plus size={15} /> New analysis
          </button>
        </div>
      </div>

      {/* Inline side prompt when neither player matches the user's main Chess.com account */}
      {loaded.mode === "game" && askSidePrompt && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/35 bg-primary/8 px-4 py-2.5">
          <span className="text-[12.5px] font-medium text-ink">
            Which side were you playing?{" "}
            <span className="text-muted">
              (So we flip the board &amp; only harvest your mistakes into Drills)
            </span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="btn-soft px-3 py-1 text-xs"
              onClick={() => choosePlayerSide("w")}
            >
              White ({headerWhite})
            </button>
            <button
              type="button"
              className="btn-soft px-3 py-1 text-xs"
              onClick={() => choosePlayerSide("b")}
            >
              Black ({headerBlack})
            </button>
            <button
              type="button"
              className="btn-ghost px-2.5 py-1 text-xs"
              onClick={() => choosePlayerSide("both")}
            >
              Random / Both
            </button>
          </div>
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_440px] xl:gap-6">
        {/* ---------- Board column ---------- */}
        <div className="mx-auto w-full max-w-[720px] xl:max-w-[min(740px,calc(100dvh-235px))]">
          <div className="mb-1">
            <PlayerRow color={topColor} />
          </div>
          <div className="flex items-stretch gap-2 sm:gap-3">
            <EvalBar
              winPctWhite={winPctWhite}
              label={evalLabel}
              whiteAhead={whiteAhead}
              flip={orientation === "black"}
            />
            <div className="min-w-0 flex-1">
              <Board
                fen={boardFen}
                orientation={orientation}
                lastMove={retrying ? null : lastMove}
                checkSquare={retrying ? kingsInCheckSquare(boardFen) : checkSquare}
                arrows={arrows}
                highlights={radarHighlights}
                fxSquare={fxSquare}
                movable={retrying && currentStep ? currentStep.color : "none"}
                onMove={retrying ? onRetryMove : undefined}
                getDests={retrying ? getRetryDests : undefined}
                coords
              />
            </div>
          </div>
          <div className="mt-1">
            <PlayerRow color={orientation === "white" ? "w" : "b"} />
          </div>

          {/* Controls */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="icon-btn"
                onClick={() => goToPly(0)}
                disabled={loaded.mode !== "game" || currentPly === 0}
                aria-label="First move"
              >
                <ChevronFirst size={17} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => goToPly(currentPly - 1)}
                disabled={loaded.mode !== "game" || currentPly === 0}
                aria-label="Previous move"
              >
                <ChevronLeft size={17} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => goToPly(currentPly + 1)}
                disabled={loaded.mode !== "game" || currentPly >= totalPlies}
                aria-label="Next move"
              >
                <ChevronRight size={17} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => goToPly(totalPlies)}
                disabled={loaded.mode !== "game" || currentPly >= totalPlies}
                aria-label="Last move"
              >
                <ChevronLast size={17} />
              </button>
              <span className="ml-1 text-[11px] font-semibold text-faint tabular-nums">
                {loaded.mode === "game" ? (
                  currentPly === 0 ? (
                    "Start position"
                  ) : (
                    <>
                      Move {Math.ceil(currentPly / 2)}
                      <span className="hidden sm:inline">
                        {" "}
                        · {currentPly}/{totalPlies}
                      </span>
                    </>
                  )
                ) : (
                  "Position"
                )}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={cn("icon-btn", showRadar && "border-warn/50 bg-warn/10 text-warn")}
                onClick={() => setShowRadar((v) => !v)}
                aria-label={showRadar ? "Hide hanging piece radar" : "Show hanging piece radar"}
                title="Hanging-piece & threat radar"
              >
                <Radar size={16} />
              </button>
              <button
                type="button"
                className={cn("icon-btn", showArrow && "border-primary/40 text-primary")}
                onClick={() => setShowArrow((v) => !v)}
                aria-label={showArrow ? "Hide best-move arrow" : "Show best-move arrow"}
                title={showArrow ? "Best-move arrow on" : "Best-move arrow off"}
              >
                {showArrow ? <Eye size={16} /> : <EyeOff size={16} />}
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

        {/* ---------- Side panel (Chess.com Game Review layout) ---------- */}
        <div className="card flex flex-col overflow-hidden xl:sticky xl:top-[4.5rem] xl:h-[calc(100dvh-6rem)]">
          {/* Interactive Coach card */}
          {loaded.mode === "game" && (
            <div className="border-b border-line bg-bg-2/50 px-3.5 py-3">
              <CoachAvatar
                mood={coachMood}
                message={coachMessage}
                spokenText={coachSpoken}
                autoSpeak
                speakKey={coachSpeakKey}
                sublabel={analysis ? `Coach · Depth ${analysis.depth}` : "Game Review Coach"}
              />
              {moveInfo &&
                (isErrorMove || moveInfo.classification === "inaccuracy") &&
                moveInfo.bestMoveUci &&
                moveInfo.bestMoveUci !== moveInfo.uci && (
                  <div className="mt-2.5 flex flex-wrap gap-2 pl-[76px] sm:pl-[84px]">
                    {!retrying ? (
                      <button
                        type="button"
                        className="btn-soft px-2.5 py-1.5 text-[11px]"
                        onClick={() => setRetryState({ status: "active" })}
                      >
                        <RotateCcw size={12} className="text-primary" /> Try again
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn-soft px-2.5 py-1.5 text-[11px]"
                        onClick={() => setRetryState(null)}
                      >
                        <Lightbulb size={12} className="text-brilliant" /> Show best move
                      </button>
                    )}
                  </div>
                )}
            </div>
          )}

          {/* Evaluation Graph */}
          {loaded.mode === "game" && analysis && (
            <div className="border-b border-line px-3 py-2.5">
              <EvalGraph
                whiteWins={analysis.whiteWins ?? []}
                moves={analysis.moves}
                currentPly={currentPly}
                onSelectPly={goToPly}
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
            <Segmented
              className="w-full"
              options={[
                { value: "moves" as PanelTab, label: "Moves" },
                { value: "lines" as PanelTab, label: "Engine" },
                { value: "report" as PanelTab, label: "Report" },
              ]}
              value={tab}
              onChange={setTab}
            />
          </div>

          {(reviewing || refining) && (
            <div className="border-b border-line px-4 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-muted">
                <span className="flex items-center gap-1.5">
                  <Spinner size={12} className="text-primary" />{" "}
                  {reviewing
                    ? "Scanning moves (fast pass)…"
                    : `Refining deep analysis (d${analysisDepth})…`}
                </span>
                <span className="tabular-nums text-faint">
                  {progress.done}/{progress.total}
                </span>
              </div>
              <ProgressBar value={progressPct} />
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === "moves" && (
              <div className="h-full min-h-[320px]">
                {analysis?.opening && (
                  <div className="mx-3 mt-3 mb-1 flex items-center gap-2 rounded-xl border border-line bg-surface-2 px-3 py-2 text-[11px] text-muted">
                    <span className="font-bold text-primary">{analysis.opening.eco}</span>
                    <span className="truncate">{analysis.opening.name}</span>
                  </div>
                )}
                {loaded.mode === "game" ? (
                  <MoveList
                    sanMoves={steps.map((s) => s.san)}
                    currentPly={currentPly}
                    onSelect={goToPly}
                    classes={analysis ? analysis.moves.map((m) => m.classification) : undefined}
                    className="max-h-[440px] xl:max-h-none"
                  />
                ) : (
                  <EmptyState
                    icon={<ScanSearch size={20} />}
                    title="No moves in position mode"
                    text="Load a PGN game to browse and grade every move, or check the Engine tab for this position's best lines."
                  />
                )}
              </div>
            )}

            {tab === "lines" && (
              <div className="flex flex-col gap-4 p-4">
                {/* Eval summary */}
                <div className="card-2 flex items-center justify-between gap-3 px-4 py-3.5">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold tracking-widest text-faint uppercase">
                      {terminal
                        ? evalText(terminal, turn)
                        : currentPreview?.lines[0]
                          ? evalText(currentPreview.lines[0].score, turn)
                          : hasEval
                            ? "Evaluation"
                            : "Thinking…"}
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span
                        className={cn(
                          "text-2xl font-extrabold tabular-nums",
                          whiteAhead ? "text-ink" : "text-ink",
                        )}
                      >
                        {evalLabel}
                      </span>
                      <span className="text-[11px] text-faint">white POV</span>
                    </div>
                  </div>
                  <div className="w-28 shrink-0">
                    <div className="mb-1 flex justify-between text-[10px] font-semibold text-faint">
                      <span>W {Math.round(winPctWhite)}%</span>
                      <span>{Math.round(100 - winPctWhite)}% B</span>
                    </div>
                    <div className="flex h-2 overflow-hidden rounded-full border border-line bg-white">
                      <div
                        className="rounded-l-full bg-zinc-900"
                        style={{ width: `${100 - winPctWhite}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Best move */}
                {currentPreview?.lines[0] ? (
                  <>
                    <div>
                      <div className="section-title mb-2">Best move</div>
                      <div className="flex items-center gap-3 rounded-xl border border-primary/25 bg-primary/8 px-3.5 py-3">
                        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-base font-extrabold text-primary">
                          ★
                        </span>
                        <div className="min-w-0">
                          <div className="text-[15px] font-extrabold text-ink">
                            {uciToSan(boardFen, currentPreview.lines[0].pv[0]) ?? "—"}
                          </div>
                          <div className="text-[11px] text-muted">
                            {formatScore(currentPreview.lines[0].score, true, turn)} · depth{" "}
                            {currentPreview.depth}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Top lines */}
                    <div>
                      <div className="section-title mb-2 flex items-center justify-between">
                        <span>Top engine lines</span>
                        {previewBusy && <Spinner size={12} className="text-primary" />}
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {previewLines.map((l, i) => (
                          <div
                            key={l.multipv}
                            className={cn("card-2 px-3 py-2.5", i === 0 && "border-primary/20")}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12px] font-bold text-muted">
                                Line {l.multipv}
                              </span>
                              <span className="chip border-line bg-bg-2 px-2 py-0.5 font-mono text-[11px] text-primary-2 tabular-nums">
                                {l.score}
                              </span>
                            </div>
                            <div className="mt-1.5 text-[12.5px] leading-relaxed font-medium text-ink/90">
                              {l.text || "—"}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : terminal ? (
                  <div className="card-2 px-4 py-3 text-xs text-muted">
                    {terminal.type === "mate" ? "Checkmate — game over." : "Draw — game over."} No
                    further engine lines from this position.
                  </div>
                ) : (
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2 px-4 py-3 text-xs text-muted">
                    {engineStatus === "ready" ? (
                      <>
                        <Spinner size={14} className="text-primary" /> Asking Stockfish for the best
                        continuation…
                      </>
                    ) : (
                      "Waiting for the engine to load…"
                    )}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="card-2 px-2 py-2">
                    <div className="text-[10px] text-faint uppercase">Depth</div>
                    <div className="text-[13px] font-bold tabular-nums text-ink">
                      {currentPreview?.depth ?? "—"}
                    </div>
                  </div>
                  <div className="card-2 px-2 py-2">
                    <div className="text-[10px] text-faint uppercase">Nodes</div>
                    <div className="text-[13px] font-bold tabular-nums text-ink">
                      {currentPreview
                        ? currentPreview.nodes >= 1e6
                          ? `${(currentPreview.nodes / 1e6).toFixed(1)}M`
                          : `${Math.round(currentPreview.nodes / 1000)}k`
                        : "—"}
                    </div>
                  </div>
                  <div className="card-2 px-2 py-2">
                    <div className="text-[10px] text-faint uppercase">Lines</div>
                    <div className="text-[13px] font-bold tabular-nums text-ink">3</div>
                  </div>
                </div>

                {loaded.mode === "game" && moveInfo && (
                  <div className="card-2 px-3.5 py-3">
                    <div className="section-title mb-1.5">This move</div>
                    <div className="flex flex-wrap items-center gap-2 text-[13px] font-bold text-ink">
                      {moveInfo.san}
                      {moveInfo.classification === "brilliant" && (
                        <span className="chip border-brilliant/40 bg-brilliant/15 px-2 py-0.5 text-[10px] text-brilliant">
                          !! Brilliant
                        </span>
                      )}
                      <span className="text-[11px] font-semibold text-muted">
                        lost {Math.round(moveInfo.loss)}% win chance ·{" "}
                        {Math.round(moveInfo.accuracy)}% accurate
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === "report" && (
              <div className="p-4">
                {analysis && !reviewing ? (
                  <ReportView
                    analysis={analysis}
                    onJump={(ply) => {
                      goToPly(ply);
                      setTab("moves");
                    }}
                  />
                ) : loaded.mode === "position" ? (
                  <EmptyState
                    icon={<ScanSearch size={20} />}
                    title="Report needs a full game"
                    text="Accuracy and blunder reports are built from a PGN. Check the Engine tab for this position, or load a game to unlock the full review."
                  />
                ) : reviewing ? (
                  <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                    <Spinner size={22} className="text-primary" />
                    <div className="text-sm font-bold text-ink">Reviewing every move…</div>
                    <p className="max-w-xs text-xs leading-relaxed text-muted">
                      Stockfish is grading {totalPlies} moves on your PC. Accuracy and the critical
                      moments appear here as soon as it finishes.
                    </p>
                    <div className="w-full max-w-xs">
                      <ProgressBar value={progressPct} />
                    </div>
                  </div>
                ) : (
                  <EmptyState
                    icon={<ScanSearch size={20} />}
                    title="Report unavailable"
                    text="Reload the game to run the review again."
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
