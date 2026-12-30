import { Chess, type Move } from "chess.js";
import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  CircleHelp,
  Crown,
  Lightbulb,
  Play,
  Radar,
  RotateCcw,
  Shuffle,
  Sparkles,
  Swords,
  Undo2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Board } from "@/components/Board";
import { MoveList } from "@/components/MoveList";
import { AccuracyRing, Modal, ProgressBar, Spinner } from "@/components/common";
import { useEngine } from "@/context/EngineContext";
import { useGames } from "@/context/GamesContext";
import { useSettings } from "@/context/SettingsContext";
import { useToast } from "@/context/ToastContext";
import { analyzeGame, stepsFromChess, type GameSummary } from "@/engine/analysis";
import {
  ELO_BANDS,
  FULL_STRENGTH_BAND,
  TIER_LABELS,
  TIER_ORDER,
  getBand,
  pickBotMove,
  type BotDecision,
  type EloBand,
} from "@/engine/bot";
import {
  computeThreatRadar,
  kingsInCheckSquare,
  legalDests,
  pvLineText,
  pvToSan,
  soundForMove,
  uciToSan,
} from "@/engine/chess-utils";
import { formatScore } from "@/engine/metrics";
import { api } from "@/lib/api";
import { playSound } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { classifyWeaknessCategory } from "@/lib/weakness";
import { ReportView } from "@/components/ReportView";

type GameOutcome = {
  kind: "win" | "loss" | "draw";
  title: string;
  reason: string;
  score: "1-0" | "0-1" | "1/2-1/2";
};

interface MoveEntry {
  san: string;
  uci: string;
  color: "w" | "b";
  from: string;
  to: string;
  botAccuracy?: number;
  botTier?: BotDecision["tier"];
  botActualTier?: BotDecision["actualTier"];
  botLoss?: number;
}

interface HintInfo {
  uci: string;
  san: string;
  text: string;
  score: string;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function applyUci(chess: Chess, uci: string): Move | null {
  try {
    return chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined,
    });
  } catch {
    return null;
  }
}

function playMoveSound(mv: Move, chessAfter: Chess) {
  playSound(soundForMove(mv, chessAfter));
}

function dateHeader(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

function computeOutcome(chess: Chess, userColor: "w" | "b"): GameOutcome {
  if (chess.isCheckmate()) {
    const winner: "w" | "b" = chess.turn() === "w" ? "b" : "w";
    const userWon = winner === userColor;
    return {
      kind: userWon ? "win" : "loss",
      title: userWon ? "You won!" : "You lost",
      reason: userWon ? "Checkmate — brilliant finish" : "Checkmate — the bot got you",
      score: winner === "w" ? "1-0" : "0-1",
    };
  }
  let reason = "Draw";
  if (chess.isStalemate()) reason = "Stalemate";
  else if (chess.isInsufficientMaterial()) reason = "Insufficient material";
  else if (chess.isThreefoldRepetition()) reason = "Threefold repetition";
  else if (chess.isDrawByFiftyMoves()) reason = "Fifty-move rule";
  return { kind: "draw", title: "Draw", reason, score: "1/2-1/2" };
}

export default function TrainPage() {
  const { engine, cache, status: engineStatus } = useEngine();
  const { analysisDepth, settings, update } = useSettings();
  const { saveGame } = useGames();
  const { toast } = useToast();
  const navigate = useNavigate();
  const navState = useRouterState({ select: (s) => s.location.state }) as
    | {
        fen?: string;
        bandId?: string;
        userColor?: "w" | "b" | "random";
        openingLine?: { name: string; eco: string; moves: string[] };
        autoStart?: boolean;
      }
    | undefined;

  // ---------- setup state ----------
  const [phase, setPhase] = useState<"setup" | "playing">("setup");
  const [bandId, setBandId] = useState<string>(
    () => getBand(navState?.bandId ?? settings.lastBandId).id,
  );
  const [colorChoice, setColorChoice] = useState<"w" | "b" | "random">(navState?.userColor ?? "w");
  const [customFen, setCustomFen] = useState<string | null>(navState?.fen ?? null);
  const [openingBook, setOpeningBook] = useState<{
    name: string;
    eco: string;
    moves: string[];
  } | null>(navState?.openingLine ?? null);
  const [inBook, setInBook] = useState(false);
  const autoStartedRef = useRef(false);

  // ---------- game state ----------
  const chessRef = useRef<Chess | null>(null);
  const [fen, setFen] = useState("");
  const [moves, setMoves] = useState<MoveEntry[]>([]);
  const [userColor, setUserColor] = useState<"w" | "b">("w");
  const [band, setBand] = useState<EloBand>(() => getBand(bandId));
  const [thinking, setThinking] = useState(false);
  const [result, setResult] = useState<GameOutcome | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [hint, setHint] = useState<HintInfo | null>(null);
  const [hintLoading, setHintLoading] = useState(false);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [lastBot, setLastBot] = useState<{
    san: string;
    tier: BotDecision["tier"];
    actualTier: BotDecision["actualTier"];
    accuracy: number;
    loss: number;
    brilliant?: boolean;
  } | null>(null);
  const [fxSquare, setFxSquare] = useState<{
    square: string;
    kind: "brilliant" | "error";
    nonce: number;
  } | null>(null);
  const [showResultModal, setShowResultModal] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [reviewProgress, setReviewProgress] = useState({ done: 0, total: 0 });
  const [reviewSummary, setReviewSummary] = useState<GameSummary | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [showRadar, setShowRadar] = useState(false);

  const userColorRef = useRef<"w" | "b">("w");
  const bandRef = useRef<EloBand>(band);
  const startFenRef = useRef<string>("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
  const openingBookRef = useRef<{ name: string; eco: string; moves: string[] } | null>(
    navState?.openingLine ?? null,
  );
  const inBookRef = useRef(false);
  const botTokenRef = useRef(0);
  const reviewTokenRef = useRef(0);

  const botColor: "w" | "b" = userColor === "w" ? "b" : "w";
  const turn: "w" | "b" = fen.split(" ")[1] === "b" ? "b" : "w";
  const isUsersTurn = !result && !thinking && turn === userColor && phase === "playing";
  const checkSquare = useMemo(() => (fen ? kingsInCheckSquare(fen) : null), [fen]);
  const lastMove = moves.length
    ? { from: moves[moves.length - 1].from, to: moves[moves.length - 1].to }
    : null;
  const botAccuracies = moves
    .filter((m) => typeof m.botAccuracy === "number")
    .map((m) => m.botAccuracy!);
  const botAccuracy = botAccuracies.length
    ? botAccuracies.reduce((a, b) => a + b, 0) / botAccuracies.length
    : null;
  const progressPct = reviewProgress.total ? (reviewProgress.done / reviewProgress.total) * 100 : 0;
  const selectedBand = getBand(bandId);

  // ---------- start / reset ----------
  const startGame = useCallback(
    (
      nextBandId: string,
      choice: "w" | "b" | "random",
      startFen?: string | null,
      book?: { name: string; eco: string; moves: string[] } | null,
    ) => {
      botTokenRef.current += 1;
      reviewTokenRef.current += 1;
      engine?.cancelCurrent();
      const nextBand = getBand(nextBandId);
      const uc: "w" | "b" = choice === "random" ? (Math.random() < 0.5 ? "w" : "b") : choice;
      let chess: Chess;
      try {
        chess = book ? new Chess() : startFen ? new Chess(startFen) : new Chess();
        if (chess.isGameOver()) chess = new Chess();
      } catch {
        chess = new Chess();
      }
      chessRef.current = chess;
      userColorRef.current = uc;
      bandRef.current = nextBand;
      startFenRef.current = chess.fen();
      openingBookRef.current = book ?? null;
      inBookRef.current = !!(book && book.moves.length > 0);

      setOpeningBook(book ?? null);
      setInBook(!!(book && book.moves.length > 0));
      setBand(nextBand);
      setBandId(nextBand.id);
      setUserColor(uc);
      setFen(chess.fen());
      setMoves([]);
      setThinking(false);
      setResult(null);
      setPendingPromotion(null);
      setHint(null);
      setHintLoading(false);
      setHintsUsed(0);
      setLastBot(null);
      setFxSquare(null);
      setReviewSummary(null);
      setSavedId(null);
      setReviewing(false);
      setShowReport(false);
      setReviewProgress({ done: 0, total: 0 });
      setPhase("playing");
      setShowResultModal(false);
      update({ lastBandId: nextBand.id });
      playSound("start", { gain: 0.7 });
    },
    [engine, update],
  );

  // Auto-launch Boss Match when routed from Opening Trainer mastery card
  useEffect(() => {
    if (!navState?.autoStart || autoStartedRef.current || engineStatus !== "ready") return;
    autoStartedRef.current = true;
    startGame(
      navState.bandId ?? bandId,
      navState.userColor ?? colorChoice,
      navState.openingLine ? null : navState.fen,
      navState.openingLine ?? null,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navState?.autoStart, engineStatus]);

  const backToSetup = useCallback(() => {
    botTokenRef.current += 1;
    reviewTokenRef.current += 1;
    engine?.cancelCurrent();
    setThinking(false);
    setPhase("setup");
    setShowResultModal(false);
    setPendingPromotion(null);
    setHint(null);
  }, [engine]);

  useEffect(() => {
    return () => {
      botTokenRef.current += 1;
      reviewTokenRef.current += 1;
    };
  }, []);

  // ---------- finalize game ----------
  const finalizeGame = useCallback(
    async (outcome: GameOutcome) => {
      const chess = chessRef.current;
      if (!chess) return;
      botTokenRef.current += 1;
      setThinking(false);
      setPendingPromotion(null);
      setHint(null);
      setResult(outcome);
      setShowResultModal(true);
      playSound("end", { gain: 0.85 });

      const uc = userColorRef.current;
      const bnd = bandRef.current;
      const botName = bnd.isFullStrength ? "Stockfish 19 (Full Strength)" : `Band Bot ${bnd.label}`;
      const title = openingBookRef.current
        ? `${openingBookRef.current.name} vs ${botName}`
        : `Training vs ${botName}`;
      const headers: Record<string, string> = {
        Event: "Live Chess Training",
        Site: "Live Chess (local)",
        Date: dateHeader(),
        Round: "-",
        White: uc === "w" ? "You" : botName,
        Black: uc === "b" ? "You" : botName,
        Result: outcome.score,
        Termination: outcome.reason,
      };
      for (const [k, v] of Object.entries(headers)) {
        try {
          chess.setHeader(k, v);
        } catch {
          /* ignore */
        }
      }
      const pgn = chess.pgn({ maxWidth: 84, newline: "\n" });
      const myReview = ++reviewTokenRef.current;

      const persist = async (summary: GameSummary | null) => {
        const saved = await saveGame({
          type: "training",
          title,
          pgn,
          result: outcome.score,
          userColor: uc,
          bandId: bnd.id,
          bandLabel: bnd.label,
          summary,
        });
        if (reviewTokenRef.current !== myReview) return null;
        if (saved) setSavedId(saved.id);
        return saved;
      };

      if (engine && engineStatus === "ready" && chess.history().length > 0) {
        setReviewing(true);
        setReviewProgress({ done: 0, total: chess.history().length + 1 });
        try {
          const allSteps = stepsFromChess(chess);
          const summary = await analyzeGame(engine, allSteps, {
            startFen: startFenRef.current,
            depth: analysisDepth,
            cache,
            onProgress: (done, total) => {
              if (reviewTokenRef.current === myReview) setReviewProgress({ done, total });
            },
            shouldCancel: () => reviewTokenRef.current !== myReview,
          });
          if (reviewTokenRef.current !== myReview) return;
          setReviewing(false);
          if (summary) setReviewSummary(summary);
          const saved = await persist(summary);
          if (summary && reviewTokenRef.current === myReview) {
            const mine = summary.moves
              .filter(
                (m) =>
                  m.color === uc &&
                  (m.classification === "blunder" || m.classification === "miss" || m.loss >= 15) &&
                  m.bestMoveUci &&
                  m.bestMoveSan &&
                  m.bestMoveUci !== m.uci,
              )
              .map((m) => {
                const st = allSteps[m.ply - 1];
                return {
                  ply: m.ply,
                  fenBefore: st?.fenBefore ?? "",
                  playedSan: m.san,
                  playedUci: m.uci,
                  bestSan: m.bestMoveSan!,
                  bestUci: m.bestMoveUci!,
                  color: m.color,
                  classification:
                    m.classification === "miss" ? ("miss" as const) : ("blunder" as const),
                  winLoss: m.loss,
                  category: classifyWeaknessCategory({
                    ply: m.ply,
                    fenBefore: st.fenBefore,
                    fenAfter: st.fenAfter,
                    playedColor: m.color,
                  }),
                };
              })
              .filter((x) => x.fenBefore);
            if (mine.length > 0) {
              void api
                .harvestDrills({
                  gameId: saved?.id ?? null,
                  source: "training",
                  title,
                  openingName: summary.opening?.name ?? null,
                  items: mine,
                })
                .catch(() => undefined);
            }
            toast("Game reviewed and saved", "success");
          }
        } catch (err) {
          console.error(err);
          if (reviewTokenRef.current === myReview) {
            setReviewing(false);
            toast("Could not review the game — saving without report", "error");
            await persist(null);
          }
        }
      } else {
        await persist(null);
      }
    },
    [engine, engineStatus, analysisDepth, cache, saveGame, toast],
  );

  // ---------- bot turn (follows opening book line first when launched from Openings) ----------
  useEffect(() => {
    if (phase !== "playing" || result || thinking) return;
    if (!engine || engineStatus !== "ready") return;
    const chess = chessRef.current;
    if (!chess || chess.isGameOver()) return;
    if (chess.turn() === userColorRef.current) return;

    const token = ++botTokenRef.current;
    setThinking(true);
    const bandForMove = bandRef.current;
    (async () => {
      try {
        const started = performance.now();
        const book = openingBookRef.current;
        const plyIdx = chess.history().length;
        if (book && inBookRef.current) {
          // Verify previous moves match the book prefix
          const hist = chess.history();
          const stillMatching = hist.every((san, i) => san === book.moves[i]);
          if (stillMatching && plyIdx < book.moves.length) {
            await sleep(450);
            if (botTokenRef.current !== token) return;
            const current = chessRef.current;
            if (current && current.turn() !== userColorRef.current && !current.isGameOver()) {
              let mv: Move | null = null;
              try {
                mv = current.move(book.moves[plyIdx]);
              } catch {
                mv = null;
              }
              if (mv) {
                playMoveSound(mv, current);
                setLastBot({
                  san: mv.san,
                  tier: "best",
                  actualTier: "best",
                  accuracy: 100,
                  loss: 0,
                  brilliant: false,
                });
                setMoves((prev) => [
                  ...prev,
                  {
                    san: mv.san,
                    uci: mv.lan ?? `${mv.from}${mv.to}${mv.promotion ?? ""}`,
                    color: mv.color,
                    from: mv.from,
                    to: mv.to,
                    botAccuracy: 100,
                    botTier: "best",
                    botActualTier: "best",
                    botLoss: 0,
                  },
                ]);
                setFen(current.fen());
                if (plyIdx + 1 >= book.moves.length) {
                  inBookRef.current = false;
                  setInBook(false);
                  toast(
                    `Opening complete — ${bandForMove.isFullStrength ? "Stockfish 19" : `Bot ${bandForMove.label}`} takes over!`,
                    "info",
                  );
                }
                if (botTokenRef.current === token) setThinking(false);
                return;
              }
            }
          }
          inBookRef.current = false;
          setInBook(false);
          toast(
            `Left book — ${bandForMove.isFullStrength ? "Stockfish 19" : `Bot ${bandForMove.label}`} takes over!`,
            "info",
          );
        }

        const decision = await pickBotMove(engine, cache, chess.fen(), bandForMove, {
          depth: settings.botDepth,
        });
        const elapsed = performance.now() - started;
        if (elapsed < 420) await sleep(420 - elapsed);
        if (botTokenRef.current !== token) return;
        const current = chessRef.current;
        if (
          decision &&
          current &&
          current.turn() !== userColorRef.current &&
          !current.isGameOver()
        ) {
          const mv = applyUci(current, decision.uci);
          if (mv) {
            if (decision.brilliant) {
              playSound("brilliant", { gain: 0.9 });
              setFxSquare({ square: mv.to, kind: "brilliant", nonce: Date.now() });
              toast(`Bot played ${mv.san} — Brilliant sacrifice!!`, "info");
            } else {
              playMoveSound(mv, current);
              setFxSquare(null);
            }
            setLastBot({
              san: mv.san,
              tier: decision.tier,
              actualTier: decision.actualTier,
              accuracy: decision.accuracy,
              loss: decision.loss,
              brilliant: decision.brilliant,
            });
            setMoves((prev) => [
              ...prev,
              {
                san: mv.san,
                uci: decision.uci,
                color: mv.color,
                from: mv.from,
                to: mv.to,
                botAccuracy: decision.accuracy,
                botTier: decision.tier,
                botActualTier: decision.actualTier,
                botLoss: decision.loss,
              },
            ]);
            setFen(current.fen());
          }
        }
        if (botTokenRef.current === token) setThinking(false);
      } catch (err) {
        console.error(err);
        if (botTokenRef.current === token) setThinking(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, fen, thinking, result, engine, engineStatus, settings.botDepth, cache]);

  // ---------- game over detection ----------
  useEffect(() => {
    if (phase !== "playing" || result) return;
    const chess = chessRef.current;
    if (!chess || !chess.isGameOver()) return;
    const outcome = computeOutcome(chess, userColorRef.current);
    void finalizeGame(outcome);
  }, [fen, phase, result, finalizeGame]);

  // ---------- user actions ----------
  const applyUserMove = useCallback((from: string, to: string, promotion?: string) => {
    const chess = chessRef.current;
    if (!chess) return;
    let mv: Move | null = null;
    try {
      mv = chess.move({ from, to, promotion });
    } catch {
      mv = null;
    }
    if (!mv) {
      playSound("illegal");
      return;
    }
    playMoveSound(mv, chess);
    setFen(chess.fen());
    setMoves((prev) => [
      ...prev,
      {
        san: mv.san,
        uci: mv.lan ?? `${from}${to}${promotion ?? ""}`,
        color: mv.color,
        from: mv.from,
        to: mv.to,
      },
    ]);
    setHint(null);
    setLastBot(null);
    setFxSquare(null);
    setPendingPromotion(null);
  }, []);

  const onUserMove = useCallback(
    (from: string, to: string) => {
      if (!isUsersTurn) return;
      const chess = chessRef.current;
      if (!chess || chess.turn() !== userColorRef.current) return;
      const legal = chess.moves({ square: from as any, verbose: true }).filter((m) => m.to === to);
      if (!legal.length) return;
      if (legal.some((m) => m.promotion)) {
        setPendingPromotion({ from, to });
        return;
      }
      applyUserMove(from, to);
    },
    [applyUserMove, isUsersTurn],
  );

  const getDests = useCallback(
    (from: string): string[] => {
      if (!isUsersTurn) return [];
      const chess = chessRef.current;
      if (!chess || chess.turn() !== userColorRef.current) return [];
      return legalDests(chess, from);
    },
    [isUsersTurn],
  );

  const hasUserMove = moves.some((m) => m.color === userColor);

  const undoMove = () => {
    if (phase !== "playing" || result || thinking) return;
    const chess = chessRef.current;
    if (!chess || !hasUserMove) return;
    botTokenRef.current += 1;
    engine?.cancelCurrent();
    while (chess.history().length > 0) {
      chess.undo();
      if (chess.turn() === userColorRef.current) break;
    }
    setMoves((prev) => prev.slice(0, chess.history().length));
    setFen(chess.fen());
    setHint(null);
    setLastBot(null);
    setFxSquare(null);
    setPendingPromotion(null);
  };

  const resign = () => {
    if (phase !== "playing" || result) return;
    if (moves.length >= 6 && !confirmResign) {
      setConfirmResign(true);
      setTimeout(() => setConfirmResign(false), 3500);
      return;
    }
    setConfirmResign(false);
    const uc = userColorRef.current;
    void finalizeGame({
      kind: "loss",
      title: "You resigned",
      reason: "Resignation",
      score: uc === "w" ? "0-1" : "1-0",
    });
  };

  const getHint = async () => {
    if (!engine || engineStatus !== "ready" || !isUsersTurn) return;
    const chess = chessRef.current;
    if (!chess) return;
    setHintLoading(true);
    const myFen = chess.fen();
    try {
      const res = await engine.evaluate(myFen, {
        depth: Math.min(18, analysisDepth + 2),
        multipv: 1,
      });
      if (chessRef.current !== chess || chessRef.current.fen() !== myFen) return;
      const line = res.lines[0];
      if (res.cancelled || !line) return;
      const uci = line.pv[0];
      setHint({
        uci,
        san: uciToSan(myFen, uci) ?? "",
        text: pvLineText(pvToSan(myFen, line.pv, 8), myFen),
        score: formatScore(line.score, true, chess.turn()),
      });
      setHintsUsed((n) => n + 1);
    } finally {
      setHintLoading(false);
    }
  };

  const rematch = () => {
    startGame(
      bandRef.current.id,
      userColorRef.current,
      startFenRef.current === "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
        ? null
        : startFenRef.current,
      openingBookRef.current,
    );
  };

  // =========================================================================
  // SETUP VIEW
  // =========================================================================
  if (phase === "setup") {
    const labelFor = (c: "w" | "b" | "random") =>
      c === "w" ? "White" : c === "b" ? "Black" : "Random";
    return (
      <div className="page">
        <div className="mx-auto max-w-5xl">
          {/* Intro */}
          <div className="mb-5 border-b border-line pb-5">
            <div className="section-title mb-1">Training</div>
            <h2 className="text-[24px] font-bold tracking-[-0.025em] text-ink sm:text-[28px]">
              Play against Stockfish 19
            </h2>
            <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted">
              Choose Full Strength to always face the #1 engine move, or pick a realistic Elo band.
              Every game is reviewed and saved automatically.
            </p>
          </div>

          {customFen && (
            <div className="card mb-4 flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="w-36 shrink-0 sm:w-44">
                <Board fen={customFen} movable="none" coords={false} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold tracking-widest text-primary uppercase">
                  Custom position
                </div>
                <div className="mt-1 text-sm font-bold text-ink">Starting from your own setup</div>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  The bot will play from this position with your chosen band. Side to move comes
                  from the FEN.
                </p>
                <button
                  type="button"
                  className="btn-ghost mt-2 px-2.5 py-1.5 text-xs"
                  onClick={() => {
                    setCustomFen(null);
                    void navigate({ to: "/train", replace: true, state: {} });
                  }}
                >
                  <X size={13} /> Use the standard starting position
                </button>
              </div>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            {/* Mode & Band picker */}
            <div className="card p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-ink">1 · Choose opponent strength</div>
                  <div className="text-[11px] text-faint">
                    Play full-strength Stockfish 19 or a realistic Elo band.
                  </div>
                </div>
                <span className="chip hidden border-line bg-surface-2 text-muted sm:inline-flex">
                  Full + {ELO_BANDS.length} bands
                </span>
              </div>

              {/* Full Strength featured card */}
              <button
                type="button"
                onClick={() => setBandId(FULL_STRENGTH_BAND.id)}
                className={cn(
                  "mb-3 flex w-full cursor-pointer items-center gap-3.5 rounded-xl border p-3.5 text-left transition-colors",
                  bandId === FULL_STRENGTH_BAND.id
                    ? "border-ink bg-ink text-bg"
                    : "border-line bg-bg-2 text-ink hover:border-line-2 hover:bg-surface-2",
                )}
              >
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border",
                    bandId === FULL_STRENGTH_BAND.id
                      ? "border-bg/20 bg-bg/10 text-bg"
                      : "border-line bg-surface text-ink",
                  )}
                >
                  <Crown size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-bold">Full Strength · Best Move</span>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        bandId === FULL_STRENGTH_BAND.id
                          ? "bg-primary text-primary-ink"
                          : "bg-brilliant/15 text-brilliant",
                      )}
                    >
                      <Sparkles size={10} /> Brilliant !!
                    </span>
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 block text-[11.5px]",
                      bandId === FULL_STRENGTH_BAND.id ? "text-bg/75" : "text-muted",
                    )}
                  >
                    Stockfish 19 always plays its #1 move — zero forced errors.
                  </span>
                </span>
                <span
                  className={cn(
                    "hidden shrink-0 font-mono text-[11px] font-bold sm:block",
                    bandId === FULL_STRENGTH_BAND.id ? "text-bg/90" : "text-primary-2",
                  )}
                >
                  100%
                </span>
              </button>

              <div className="mb-2 text-[10px] font-bold tracking-widest text-faint uppercase">
                Or choose a realistic Elo band
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                {ELO_BANDS.map((b) => {
                  const active = b.id === bandId;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBandId(b.id)}
                      className={cn(
                        "cursor-pointer rounded-lg border px-3 py-2 text-left transition-colors",
                        active
                          ? "border-ink bg-ink text-bg"
                          : "border-line bg-surface text-ink hover:border-line-2 hover:bg-surface-2",
                      )}
                    >
                      <div
                        className={cn(
                          "text-[12.5px] font-bold tabular-nums",
                          active ? "text-bg" : "text-ink",
                        )}
                      >
                        {b.label}
                      </div>
                      <div
                        className={cn(
                          "mt-0.5 truncate text-[10px]",
                          active ? "text-bg/70" : "text-faint",
                        )}
                      >
                        {b.tagline}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected band detail */}
              <div className="mt-4 rounded-2xl border border-line bg-bg-2/70 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-lg font-extrabold text-ink">
                      {selectedBand.label}{" "}
                      <span className="ml-1 text-xs font-semibold text-muted">
                        · {selectedBand.tagline}
                      </span>
                    </div>
                    <p className="mt-1 max-w-lg text-xs leading-relaxed text-muted">
                      {selectedBand.description}
                    </p>
                  </div>
                  <span className="chip border-primary/25 bg-primary/10 text-primary-2">
                    ≈ {selectedBand.expectedAccuracy}% accuracy
                  </span>
                </div>
                <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-surface-3">
                  {TIER_ORDER.map((t) => (
                    <div
                      key={t}
                      style={{
                        width: `${selectedBand.probs[t] * 100}%`,
                        background: TIER_LABELS[t].color,
                      }}
                      title={`${TIER_LABELS[t].label} ${(selectedBand.probs[t] * 100).toFixed(1)}%`}
                    />
                  ))}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5">
                  {TIER_ORDER.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: TIER_LABELS[t].color }}
                      />
                      {TIER_LABELS[t].label}{" "}
                      {(selectedBand.probs[t] * 100).toFixed(selectedBand.probs[t] < 0.01 ? 1 : 0)}%
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Right column: color + start */}
            <div className="flex flex-col gap-4">
              <div className="card p-4 sm:p-5">
                <div className="text-sm font-bold text-ink">2 · Play as</div>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {(["w", "random", "b"] as const).map((c) => {
                    const active = colorChoice === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setColorChoice(c)}
                        className={cn(
                          "flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border px-2 py-2.5 transition-colors",
                          active
                            ? "border-ink bg-ink/5 text-ink"
                            : "border-line bg-surface hover:bg-surface-2",
                        )}
                      >
                        {c === "random" ? (
                          <Shuffle size={24} className={active ? "text-primary" : "text-muted"} />
                        ) : (
                          <img
                            src={c === "w" ? "/pieces/wK.svg" : "/pieces/bK.svg"}
                            alt=""
                            className="h-8 w-8"
                          />
                        )}
                        <span
                          className={cn("text-xs font-bold", active ? "text-ink" : "text-muted")}
                        >
                          {labelFor(c)}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-faint">
                  You always see the board from your side. Take your time — there is no clock.
                </p>
              </div>

              <div className="card relative overflow-hidden p-4 sm:p-5">
                <div className="text-[10px] font-bold tracking-widest text-faint uppercase">
                  Your session
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xl font-extrabold text-ink">
                      {selectedBand.isFullStrength ? "Stockfish 19" : `Bot ${selectedBand.label}`}
                    </div>
                    <div className="text-[11px] text-muted">
                      {selectedBand.isFullStrength
                        ? "Always best move"
                        : `≈ ${selectedBand.expectedAccuracy}% acc`}{" "}
                      · You play {labelFor(colorChoice)}
                    </div>
                  </div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/15 text-primary">
                    <Swords size={24} />
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-primary mt-4 w-full py-3 text-[15px]"
                  onClick={() => startGame(bandId, colorChoice, customFen)}
                  disabled={engineStatus !== "ready"}
                >
                  {engineStatus === "ready" ? (
                    <>
                      <Play size={17} fill="currentColor" /> Start training
                    </>
                  ) : engineStatus === "loading" ? (
                    <>
                      <Spinner size={16} /> Loading Stockfish…
                    </>
                  ) : (
                    "Engine unavailable"
                  )}
                </button>
                <div className="mt-2 text-center text-[10.5px] text-faint">
                  Full strength Stockfish · NNUE · runs on this PC
                </div>
              </div>

              <div className="card hidden p-4 lg:block">
                <div className="section-title mb-2">Tips</div>
                <ul className="flex flex-col gap-2 text-[11.5px] leading-relaxed text-muted">
                  <li className="flex gap-2">
                    <Lightbulb size={14} className="mt-0.5 shrink-0 text-primary" /> Stuck? Tap Hint
                    to see Stockfish's top move for your side.
                  </li>
                  <li className="flex gap-2">
                    <Undo2 size={14} className="mt-0.5 shrink-0 text-primary" /> Takebacks are free
                    while you are learning — no score penalty.
                  </li>
                  <li className="flex gap-2">
                    <BarChart3 size={14} className="mt-0.5 shrink-0 text-primary" /> After the game,
                    every move is graded and added to History.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // PLAYING VIEW
  // =========================================================================
  const statusText = result
    ? result.title
    : thinking
      ? band.isFullStrength
        ? "Stockfish 19 is thinking…"
        : `Bot ${band.label} is thinking…`
      : isUsersTurn
        ? "Your move"
        : "Waiting…";

  const PlayerBadge = ({
    color,
    name,
    sub,
    active,
    thinkingNow,
  }: {
    color: "w" | "b";
    name: string;
    sub: string;
    active: boolean;
    thinkingNow?: boolean;
  }) => (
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
          <div className="truncate text-[13px] font-bold text-ink">{name}</div>
          <div className="truncate text-[10px] text-faint">{sub}</div>
        </div>
      </div>
      {active && !result && (
        <span className="chip border-primary/30 bg-primary/10 text-primary">
          {thinkingNow ? (
            <>
              <Spinner size={11} /> thinking
            </>
          ) : (
            <>
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" /> to play
            </>
          )}
        </span>
      )}
    </div>
  );

  const arrows = hint
    ? [{ from: hint.uci.slice(0, 2), to: hint.uci.slice(2, 4), color: "#00c896" }]
    : [];
  const sanMoves = moves.map((m) => m.san);

  const ResultModal = (
    <Modal open={showResultModal} onClose={() => setShowResultModal(false)} maxWidth="max-w-lg">
      <div className="flex flex-col items-center text-center">
        <div
          className={cn(
            "mb-3 flex h-14 w-14 items-center justify-center rounded-2xl",
            result?.kind === "win"
              ? "bg-primary/15 text-primary"
              : result?.kind === "loss"
                ? "bg-danger/15 text-danger"
                : "bg-surface-3 text-muted",
          )}
        >
          {result?.kind === "win" ? (
            <CheckCircle2 size={28} />
          ) : result?.kind === "loss" ? (
            <X size={28} />
          ) : (
            <Shuffle size={26} />
          )}
        </div>
        <h3 className="text-2xl font-extrabold tracking-tight text-ink">{result?.title}</h3>
        <p className="mt-1 text-xs text-muted">
          {result?.reason} · vs {band.isFullStrength ? "Stockfish 19" : `Band Bot ${band.label}`} ·{" "}
          {moves.length} {moves.length === 1 ? "move" : "moves"}
        </p>

        {reviewing && (
          <div className="mt-5 w-full max-w-xs">
            <div className="mb-1.5 flex items-center justify-center gap-2 text-xs font-semibold text-muted">
              <Spinner size={13} className="text-primary" /> Grading your moves…
            </div>
            <ProgressBar value={progressPct} />
          </div>
        )}

        {reviewSummary && !reviewing && (
          <div className="mt-5 flex w-full items-center justify-around gap-2 rounded-2xl border border-line bg-bg-2/70 px-4 py-3">
            <AccuracyRing
              value={userColor === "w" ? reviewSummary.accuracy.w : reviewSummary.accuracy.b}
              color={userColor === "w" ? "#f2f7f6" : "#8ba4ae"}
              size={70}
              label="You"
              sublabel="accuracy"
            />
            <div className="text-center text-[11px] leading-relaxed text-muted">
              <div>{reviewSummary.opening?.name ?? `Band ${band.label}`}</div>
              {hintsUsed > 0 && (
                <div>
                  {hintsUsed} hint{hintsUsed > 1 ? "s" : ""} used
                </div>
              )}
              <div>{moves.length} plies played</div>
            </div>
            <AccuracyRing
              value={userColor === "w" ? reviewSummary.accuracy.b : reviewSummary.accuracy.w}
              color={userColor === "w" ? "#8ba4ae" : "#f2f7f6"}
              size={70}
              label="Bot"
              sublabel={band.label}
            />
          </div>
        )}

        <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:grid-cols-3">
          <button type="button" className="btn-primary order-1 sm:order-2" onClick={rematch}>
            <RotateCcw size={15} /> Rematch
          </button>
          <button
            type="button"
            className="btn-soft order-2 sm:order-1"
            disabled={!savedId}
            onClick={() => {
              setShowResultModal(false);
              void navigate({ to: "/analyze", search: { game: savedId ?? undefined } });
            }}
          >
            {reviewing || (!savedId && moves.length > 0) ? (
              <Spinner size={14} />
            ) : (
              <BarChart3 size={15} />
            )}{" "}
            Full review
          </button>
          <button
            type="button"
            className="btn-soft order-3"
            onClick={() => {
              setShowResultModal(false);
              backToSetup();
            }}
          >
            <ArrowLeft size={15} /> Change band
          </button>
        </div>
        <button
          type="button"
          className="btn-ghost mt-1 text-xs"
          onClick={() => setShowResultModal(false)}
        >
          Close
        </button>
      </div>
    </Modal>
  );

  const PromotionModal = (
    <Modal open={!!pendingPromotion} onClose={() => setPendingPromotion(null)} maxWidth="max-w-xs">
      <div className="text-center">
        <div className="text-sm font-bold text-ink">Promote to</div>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {(["q", "r", "b", "n"] as const).map((p) => (
            <button
              key={p}
              type="button"
              className="flex cursor-pointer items-center justify-center rounded-xl border border-line bg-surface-2 p-2 transition-colors hover:border-primary/60 hover:bg-primary/10"
              onClick={() => {
                if (pendingPromotion) applyUserMove(pendingPromotion.from, pendingPromotion.to, p);
              }}
            >
              <img
                src={`/pieces/${userColor}${p.toUpperCase()}.svg`}
                alt={p}
                className="h-12 w-12"
              />
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn-ghost mt-3 w-full text-xs"
          onClick={() => setPendingPromotion(null)}
        >
          Cancel
        </button>
      </div>
    </Modal>
  );

  return (
    <div className="page">
      {ResultModal}
      {PromotionModal}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_400px] xl:gap-7">
        {/* Board column */}
        <div className="mx-auto w-full max-w-[680px] xl:max-w-[min(640px,calc(100dvh-260px))]">
          <PlayerBadge
            color={orientationTop(botColor, userColor)}
            name={band.isFullStrength ? "Stockfish 19 · Full Strength" : `Band Bot ${band.label}`}
            sub={`${botAccuracy !== null ? `${botAccuracy.toFixed(1)}% accuracy so far` : `${band.tagline} · ${band.expectedAccuracy}% expected`}`}
            active={turn === botColor}
            thinkingNow={thinking}
          />
          <div className="relative">
            <Board
              fen={fen}
              orientation={userColor === "w" ? "white" : "black"}
              lastMove={lastMove}
              checkSquare={checkSquare}
              arrows={arrows}
              highlights={showRadar && fen ? computeThreatRadar(fen) : []}
              fxSquare={fxSquare}
              movable={isUsersTurn ? userColor : "none"}
              onMove={onUserMove}
              getDests={getDests}
              coords
            />
            {hint && (
              <div className="animate-fade-up absolute inset-x-3 bottom-3 z-40 flex items-center gap-2 rounded-lg border border-line-2 bg-surface px-3 py-2 text-[12px] shadow-lg">
                <Lightbulb size={14} className="shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate text-ink/90">
                  <span className="font-bold text-primary-2">{hint.san}</span>{" "}
                  <span className="text-muted">· {hint.text}</span>
                </span>
                <button
                  type="button"
                  className="shrink-0 cursor-pointer text-faint hover:text-ink"
                  onClick={() => setHint(null)}
                  aria-label="Dismiss hint"
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
          <PlayerBadge
            color={orientationBottom(userColor)}
            name="You"
            sub={`${colorName(userColor)} · ${moves.length} plies`}
            active={turn === userColor}
          />

          {/* Action bar */}
          <div className="mt-2 grid grid-cols-5 gap-2">
            <button
              type="button"
              className="btn-soft gap-1.5 px-2 py-2 text-[12px]"
              onClick={() => void getHint()}
              disabled={!isUsersTurn || hintLoading || engineStatus !== "ready"}
            >
              {hintLoading ? (
                <Spinner size={14} />
              ) : (
                <CircleHelp size={15} className="text-primary" />
              )}
              <span className="hidden sm:inline">Hint</span>
            </button>
            <button
              type="button"
              className={cn(
                "btn-soft gap-1.5 px-2 py-2 text-[12px]",
                showRadar && "border-warn/50 bg-warn/10 text-warn",
              )}
              onClick={() => setShowRadar((v) => !v)}
              title="Hanging-piece & threat radar"
            >
              <Radar size={15} className={showRadar ? "text-warn" : "text-muted"} />
              <span className="hidden sm:inline">Radar</span>
            </button>
            <button
              type="button"
              className="btn-soft gap-1.5 px-2 py-2 text-[12px]"
              onClick={undoMove}
              disabled={thinking || !!result || !hasUserMove}
            >
              <Undo2 size={15} className="text-info" />
              <span className="hidden sm:inline">Takeback</span>
            </button>
            <button
              type="button"
              className={cn(
                "gap-1.5 px-2 py-2 text-[12px]",
                confirmResign ? "btn-danger" : "btn-soft",
              )}
              onClick={resign}
              disabled={!!result}
            >
              <X size={15} className={confirmResign ? "" : "text-danger"} />
              <span className="hidden sm:inline">{confirmResign ? "Confirm?" : "Resign"}</span>
            </button>
            <button
              type="button"
              className="btn-soft gap-1.5 px-2 py-2 text-[12px]"
              onClick={backToSetup}
            >
              <ArrowLeft size={15} className="text-muted" />
              <span className="hidden sm:inline">Bands</span>
            </button>
          </div>
        </div>

        {/* Side panel */}
        <div className="flex flex-col gap-3 xl:sticky xl:top-[4.5rem]">
          {/* Status */}
          <div className="card p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10px] font-bold tracking-widest text-faint uppercase">
                  Training session
                </div>
                <div className="mt-1 flex items-center gap-2 text-lg font-extrabold text-ink">
                  {!result && thinking && <Spinner size={16} className="text-primary" />}
                  {!result && isUsersTurn && (
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-primary" />
                  )}
                  <span className="truncate">{statusText}</span>
                </div>
                <div className="mt-1 text-[11px] text-muted">
                  {band.isFullStrength ? (
                    <>
                      <span className="font-bold text-primary-2">Full Strength</span> · Stockfish 19
                      always plays #1
                    </>
                  ) : (
                    <>
                      Band Bot <span className="font-bold text-primary-2">{band.label}</span> ·{" "}
                      {band.expectedAccuracy}% expected accuracy
                    </>
                  )}
                  {openingBook && (
                    <span className="ml-1.5 inline-flex items-center rounded-full border border-line-2 bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-ink">
                      {inBook ? `Book · ${openingBook.name}` : `Opening: ${openingBook.eco}`}
                    </span>
                  )}
                </div>
              </div>
              <div className="shrink-0 rounded-2xl border border-line bg-bg-2 px-3 py-2 text-center">
                <div className="text-[9px] font-bold tracking-wider text-faint uppercase">
                  Bot acc
                </div>
                <div className="text-sm font-extrabold text-ink tabular-nums">
                  {botAccuracy !== null ? `${botAccuracy.toFixed(0)}%` : "—"}
                </div>
              </div>
            </div>

            {lastBot && !result && (
              <div
                className={cn(
                  "mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-[11.5px]",
                  lastBot.brilliant
                    ? "border-brilliant/40 bg-brilliant/12"
                    : "border-line bg-bg-2/70",
                )}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    background: lastBot.brilliant
                      ? "#1fc8e3"
                      : TIER_LABELS[lastBot.actualTier].color,
                  }}
                />
                <span className="min-w-0 flex-1 truncate text-muted">
                  Bot played <span className="font-bold text-ink">{lastBot.san}</span>
                  {lastBot.brilliant ? (
                    <span className="ml-1.5 font-bold text-brilliant">!! Brilliant</span>
                  ) : (
                    <>
                      {" "}
                      · {TIER_LABELS[lastBot.actualTier].label.toLowerCase()}
                      {lastBot.actualTier !== "best" && lastBot.actualTier !== lastBot.tier
                        ? ` (rolled ${TIER_LABELS[lastBot.tier].label.toLowerCase()})`
                        : ""}
                    </>
                  )}{" "}
                  · {Math.round(lastBot.accuracy)}% acc
                </span>
              </div>
            )}

            {result && (
              <div className="mt-3 rounded-xl border border-line bg-bg-2/70 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[12px] font-bold text-ink">
                    {result.title} <span className="font-medium text-muted">· {result.reason}</span>
                  </div>
                  {savedId && (
                    <span className="chip border-primary/25 bg-primary/10 text-primary-2">
                      Saved
                    </span>
                  )}
                </div>
                {reviewing && (
                  <div className="mt-2">
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted">
                      <Spinner size={11} className="text-primary" /> Reviewing {reviewProgress.done}
                      /{reviewProgress.total}
                    </div>
                    <ProgressBar value={progressPct} />
                  </div>
                )}
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="btn-primary px-3 py-2 text-xs"
                    onClick={() => setShowResultModal(true)}
                  >
                    Summary
                  </button>
                  <button type="button" className="btn-soft px-3 py-2 text-xs" onClick={rematch}>
                    <RotateCcw size={14} /> Rematch
                  </button>
                </div>
                {reviewSummary && (
                  <button
                    type="button"
                    className="btn-ghost mt-1 w-full py-2 text-xs"
                    onClick={() => setShowReport((v) => !v)}
                  >
                    {showReport ? "Hide move report" : "Show move report"}
                  </button>
                )}
              </div>
            )}
          </div>

          {showReport && reviewSummary && (
            <div className="card p-4">
              <div className="mb-3 text-sm font-bold text-ink">Game report</div>
              <ReportView
                analysis={reviewSummary}
                userColor={userColor}
                opponentLabel={`Bot ${band.label}`}
                onJump={(ply) => {
                  if (savedId)
                    void navigate({ to: "/analyze", search: { game: savedId, ply: String(ply) } });
                }}
              />
            </div>
          )}

          {/* Moves */}
          <div className="card flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="text-sm font-bold text-ink">Moves</span>
              <span className="text-[11px] text-faint">{moves.length} plies</span>
            </div>
            <MoveList
              sanMoves={sanMoves}
              currentPly={moves.length}
              className="max-h-[300px] min-h-[120px]"
            />
          </div>

          <div className="hidden items-start gap-2 rounded-xl border border-line bg-bg-2/50 px-3.5 py-3 text-[11px] leading-relaxed text-faint xl:flex">
            <Lightbulb size={14} className="mt-0.5 shrink-0 text-primary/80" />
            <span>
              {band.isFullStrength ? (
                <>
                  <span className="font-semibold text-muted">Full Strength</span> plays Stockfish
                  19's #1 move every turn with zero forced errors. Study losses after the game to
                  spot the exact move that swung it.
                </>
              ) : (
                <>
                  The bot is always Stockfish at full strength — the{" "}
                  <span className="font-semibold text-muted">{band.label}</span> band only controls
                  how often it is allowed to slip. Stay accurate, take your chance when it appears,
                  and convert.
                </>
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function colorName(c: "w" | "b") {
  return c === "w" ? "White" : "Black";
}

/** Which color's player row sits above the board (given the board is oriented to the user). */
function orientationTop(bot: "w" | "b", user: "w" | "b"): "w" | "b" {
  // bottom = user, top = opponent.
  return user === "w" ? bot : bot;
}

function orientationBottom(user: "w" | "b"): "w" | "b" {
  return user;
}
