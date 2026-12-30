import { Chess } from "chess.js";
import type { EvalCache } from "./cache";
import { ensureOpeningBook, findOpening, isBrilliantMove, pvToSan, uciToSan } from "./chess-utils";
import type { StockfishEngine } from "./engine";
import {
  accuracyFromLoss,
  classifyMove,
  computeGameAccuracy,
  estimateGameElo,
  scoreWinPercent,
  type MoveClass,
} from "./metrics";
import type { EngineScore, EvalResult } from "./types";

export interface Step {
  ply: number;
  moveNumber: number;
  color: "w" | "b";
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: string;
  fenBefore: string;
  fenAfter: string;
}

export interface ParsedGame {
  steps: Step[];
  startFen: string;
  headers: Record<string, string>;
  result: string;
  sanMoves: string[];
}

export function stepsFromChess(chess: Chess): Step[] {
  return chess.history({ verbose: true }).map((m, i) => ({
    ply: i + 1,
    moveNumber: Math.floor(i / 2) + 1,
    color: m.color,
    san: m.san,
    uci: m.lan ?? `${m.from}${m.to}${m.promotion ?? ""}`,
    from: m.from,
    to: m.to,
    promotion: m.promotion,
    fenBefore: m.before,
    fenAfter: m.after,
  }));
}

export function loadPgn(pgn: string): ParsedGame {
  const raw = pgn.replace(/\r\n/g, "\n").trim();
  if (!raw) throw new Error("Paste a PGN first.");
  const attempts = [raw];
  const firstGame = raw.split(/\n{2,}(?=\[(?:Event|Site|White|Black|Date|Result)\s)/)[0]?.trim();
  if (firstGame && firstGame !== raw) attempts.push(firstGame);

  let chess: Chess | null = null;
  for (const text of attempts) {
    try {
      const c = new Chess();
      c.loadPgn(text);
      if (c.history().length > 0) {
        chess = c;
        break;
      }
    } catch {
      /* try next */
    }
  }
  if (!chess) {
    throw new Error("Could not read that PGN. Make sure it contains one game with legal moves.");
  }
  const steps = stepsFromChess(chess);
  const rawHeaders = chess.header() as Record<string, unknown>;
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (v !== null && v !== undefined && v !== "?") headers[k] = String(v);
  }
  return {
    steps,
    startFen: steps[0]?.fenBefore ?? chess.fen(),
    headers,
    result: headers.Result && headers.Result !== "*" ? headers.Result : "*",
    sanMoves: steps.map((s) => s.san),
  };
}

/** Score for a finished position (checkmate / draw), otherwise null. */
export function terminalScore(fen: string): EngineScore | null {
  try {
    const c = new Chess(fen);
    if (c.isCheckmate()) return { type: "mate", value: 0 };
    if (c.isStalemate() || c.isInsufficientMaterial() || c.isDraw())
      return { type: "cp", value: 0 };
  } catch {
    /* ignore */
  }
  return null;
}

export function buildFen(fields: {
  board: string;
  turn: "w" | "b";
  castling: string;
  enPassant?: string;
  halfmove?: number;
  fullmove?: number;
}): string {
  return `${fields.board} ${fields.turn} ${fields.castling || "-"} ${fields.enPassant || "-"} ${fields.halfmove ?? 0} ${fields.fullmove ?? 1}`;
}

// ---------------------------------------------------------------------------
// Analysis report
// ---------------------------------------------------------------------------

export interface MoveReport {
  ply: number;
  moveNumber: number;
  color: "w" | "b";
  san: string;
  uci: string;
  from: string;
  to: string;
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  loss: number;
  accuracy: number;
  classification: MoveClass;
  scoreAfter: EngineScore;
  winPctWhite: number;
  pvSan: string[];
}

export interface PlayerReport {
  accuracy: number;
  avgLoss: number;
  estimatedElo?: number;
  counts: Record<MoveClass, number>;
}

export interface GameSummary {
  version: 2 | 1;
  depth: number;
  opening: { eco: string; name: string; plies?: number } | null;
  accuracy: { w: number; b: number };
  players: { w: PlayerReport; b: PlayerReport };
  moves: MoveReport[];
  whiteWins?: number[]; // White win% curve [pos0..posN] for Eval Graph
  keyMoments: number[];
  analyzedAt: number;
}

export function emptyCounts(): Record<MoveClass, number> {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

interface AnalyzedPosition {
  score: EngineScore;
  bestMove: string | null;
  pv: string[];
  forced?: boolean;
}

export interface AnalyzeGameOptions {
  startFen: string;
  depth: number;
  /** Optional node budget for fast Pass 1 scan (skips depth cache writes). */
  nodes?: number;
  cache?: EvalCache;
  /** Optional extra Stockfish workers for parallel position evaluation. */
  extraEngines?: StockfishEngine[];
  /** Skip deep search on opening book moves (faster + cleaner Book grading). */
  skipBookMoves?: boolean;
  /** Adaptive Pass 2: only re-search these position indices, reusing `seedSummary` elsewhere. */
  refineOnlyPositions?: Set<number>;
  /** Seed position evals from a previous Pass 1 summary when refining adaptively. */
  seedSummary?: GameSummary;
  onProgress?: (done: number, total: number, cached: boolean) => void;
  shouldCancel?: () => boolean;
}

function onlyLegalMove(fen: string): string | null {
  try {
    const ch = new Chess(fen);
    const legal = ch.moves({ verbose: true });
    if (legal.length === 1) {
      const m = legal[0];
      return m.lan ?? `${m.from}${m.to}${m.promotion ?? ""}`;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export async function analyzeGame(
  engine: StockfishEngine,
  steps: Step[],
  opts: AnalyzeGameOptions,
): Promise<GameSummary | null> {
  const { depth, nodes, cache, skipBookMoves = true, refineOnlyPositions, seedSummary } = opts;
  await ensureOpeningBook();
  const opening = findOpening(steps.map((s) => s.san));
  const bookPlies = skipBookMoves && opening ? opening.plies : 0;
  const positions = [opts.startFen, ...steps.map((s) => s.fenAfter)];
  const evals: AnalyzedPosition[] = Array.from({ length: positions.length });
  const total = positions.length;
  let done = 0;

  // Recover seed evals when performing adaptive turning-point Pass 2 refinement.
  const canReuseSeed = (idx: number): AnalyzedPosition | null => {
    if (!seedSummary || !refineOnlyPositions || refineOnlyPositions.has(idx)) return null;
    if (idx === 0) {
      const m0 = seedSummary.moves[0];
      if (!m0) return null;
      const wpWhite = seedSummary.whiteWins?.[0] ?? 50;
      const side: "w" | "b" = positions[0].split(" ")[1] === "b" ? "b" : "w";
      const winMover = side === "w" ? wpWhite : 100 - wpWhite;
      const cpApprox = Math.round(
        Math.log(
          Math.max(0.01, Math.min(0.99, winMover / 100)) /
            (1 - Math.max(0.01, Math.min(0.99, winMover / 100))),
        ) / 0.00368208,
      );
      return {
        score: { type: "cp", value: cpApprox },
        bestMove: m0.bestMoveUci,
        pv: m0.bestMoveUci ? [m0.bestMoveUci] : [],
      };
    }
    const prev = seedSummary.moves[idx - 1];
    const next = seedSummary.moves[idx];
    if (!prev) return null;
    return {
      score: prev.scoreAfter,
      bestMove: next?.bestMoveUci ?? null,
      pv: next?.bestMoveUci ? [next.bestMoveUci] : [],
    };
  };

  // Determine which positions actually need Stockfish evaluation.
  // Book moves (plies 0..bookPlies-1) are kept as theory unless we need the exit position (bookPlies).
  const toEval: number[] = [];
  for (let i = 0; i < total; i++) {
    const fen = positions[i];
    const terminal = terminalScore(fen);
    if (terminal) {
      evals[i] = { score: terminal, bestMove: null, pv: [] };
      done++;
      opts.onProgress?.(done, total, false);
      continue;
    }
    if (skipBookMoves && i < bookPlies) {
      evals[i] = {
        score: { type: "cp", value: 25 },
        bestMove: steps[i]?.uci ?? null,
        pv: steps[i] ? [steps[i].uci] : [],
      };
      done++;
      opts.onProgress?.(done, total, true);
      continue;
    }
    const reused = canReuseSeed(i);
    if (reused) {
      evals[i] = reused;
      done++;
      opts.onProgress?.(done, total, true);
      continue;
    }
    toEval.push(i);
  }

  // First check IndexedDB cache in parallel so hits never spin up a search worker.
  const uncached: number[] = [];
  await Promise.all(
    toEval.map(async (idx) => {
      const fen = positions[idx];
      let hit: EvalResult | null = null;
      if (!nodes) {
        try {
          hit = (await cache?.get(fen, depth, 1)) ?? null;
        } catch {
          hit = null;
        }
      }
      if (hit && hit.lines.length) {
        const line = hit.lines[0];
        evals[idx] = {
          score: line.score,
          bestMove: hit.bestMove ?? line.pv[0] ?? null,
          pv: line.pv,
        };
        done++;
        opts.onProgress?.(done, total, true);
      } else {
        uncached.push(idx);
      }
    }),
  );

  // Evaluate remaining positions across the worker pool.
  const pool = [engine, ...(opts.extraEngines ?? [])];
  if (uncached.length > 0) {
    let cursor = 0;
    const workerLoop = async (worker: StockfishEngine) => {
      while (true) {
        if (opts.shouldCancel?.()) return;
        const posSlot = cursor++;
        if (posSlot >= uncached.length) return;
        const idx = uncached[posSlot];
        const fen = positions[idx];
        const forcedUci = onlyLegalMove(fen);
        const result = await worker.evaluate(
          fen,
          nodes && !forcedUci
            ? { nodes, multipv: 1 }
            : { depth: forcedUci ? Math.min(depth, 10) : depth, multipv: 1 },
        );
        if (result.cancelled || opts.shouldCancel?.()) return;
        if (!forcedUci && !nodes && result.lines.length) {
          void cache?.put(fen, depth, 1, result);
        }
        const line = result.lines[0];
        evals[idx] = line
          ? {
              score: line.score,
              bestMove: result.bestMove ?? line.pv[0] ?? forcedUci,
              pv: line.pv,
              forced: !!forcedUci,
            }
          : {
              score: { type: "cp", value: 0 },
              bestMove: forcedUci,
              pv: forcedUci ? [forcedUci] : [],
              forced: !!forcedUci,
            };
        done++;
        opts.onProgress?.(done, total, false);
      }
    };
    const activeWorkers = uncached.length >= 4 ? pool : [engine];
    await Promise.all(activeWorkers.map((w) => workerLoop(w)));
  }

  if (opts.shouldCancel?.()) return null;

  // Build White win% curve for Eval Graph + volatility-weighted accuracy.
  const whiteWins: number[] = evals.map((ev, idx) => {
    const fen = positions[idx];
    const side: "w" | "b" = fen.split(" ")[1] === "b" ? "b" : "w";
    const wp = scoreWinPercent(ev.score);
    return side === "w" ? wp : 100 - wp;
  });

  const moves: MoveReport[] = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const before = evals[i];
    const after = evals[i + 1];
    const prevMove = i > 0 ? moves[i - 1] : null;
    const isBook = i < bookPlies;

    const bestWin = scoreWinPercent(before.score); // mover's POV before moving
    const afterOppWin = scoreWinPercent(after.score); // opponent's POV after the move
    const afterMoverWin = 100 - afterOppWin;
    const loss = isBook ? 0 : Math.max(0, bestWin - afterMoverWin);
    const isBest = isBook || (!!before.bestMove && before.bestMove === step.uci);

    let classification: MoveClass;
    if (isBook) {
      classification = "book";
    } else if (
      isBrilliantMove({
        fenBefore: step.fenBefore,
        uci: step.uci,
        loss,
        isEngineBest: isBest,
        beforeScore: before.score,
        beforeWin: bestWin,
        afterMoverWin,
      })
    ) {
      classification = "brilliant";
    } else if (
      prevMove &&
      (prevMove.classification === "mistake" || prevMove.classification === "blunder") &&
      loss >= 10 &&
      loss < 25
    ) {
      classification = "miss";
    } else if (
      prevMove &&
      (prevMove.classification === "mistake" || prevMove.classification === "blunder") &&
      !before.forced &&
      (isBest || loss < 0.8) &&
      afterMoverWin >= 45
    ) {
      classification = "great";
    } else {
      classification = classifyMove(loss, isBest);
    }

    const accuracy = isBook || isBest || loss < 0.5 ? 100 : accuracyFromLoss(loss);
    const nextColor: "w" | "b" = step.color === "w" ? "b" : "w";
    const winPctWhite = nextColor === "w" ? afterOppWin : 100 - afterOppWin;

    moves.push({
      ply: step.ply,
      moveNumber: step.moveNumber,
      color: step.color,
      san: step.san,
      uci: step.uci,
      from: step.from,
      to: step.to,
      bestMoveUci: isBook ? step.uci : before.bestMove,
      bestMoveSan: isBook ? step.san : uciToSan(step.fenBefore, before.bestMove),
      loss,
      accuracy,
      classification,
      scoreAfter: after.score,
      winPctWhite,
      pvSan: isBook ? [] : before.bestMove ? pvToSan(step.fenBefore, before.pv, 8) : [],
    });
  }

  const acc = computeGameAccuracy(whiteWins, moves);

  const buildPlayer = (color: "w" | "b"): PlayerReport => {
    const own = moves.filter((m) => m.color === color);
    const nonBook = own.filter((m) => m.classification !== "book");
    const counts = emptyCounts();
    for (const m of own) counts[m.classification]++;
    const avgLoss = nonBook.length ? nonBook.reduce((a, m) => a + m.loss, 0) / nonBook.length : 0;
    const accuracy = acc[color];
    return {
      accuracy,
      avgLoss,
      estimatedElo: estimateGameElo(accuracy, avgLoss),
      counts,
    };
  };

  const wReport = buildPlayer("w");
  const bReport = buildPlayer("b");

  const keyMoments = moves
    .filter(
      (m) =>
        m.classification === "brilliant" ||
        m.classification === "mistake" ||
        m.classification === "miss" ||
        m.classification === "blunder",
    )
    .sort((a, b) => {
      if (a.classification === "brilliant" && b.classification !== "brilliant") return -1;
      if (b.classification === "brilliant" && a.classification !== "brilliant") return 1;
      return b.loss - a.loss;
    })
    .slice(0, 6)
    .sort((a, b) => a.ply - b.ply)
    .map((m) => m.ply);

  return {
    version: 2,
    depth,
    opening,
    accuracy: { w: wReport.accuracy, b: bReport.accuracy },
    players: { w: wReport, b: bReport },
    moves,
    whiteWins,
    keyMoments,
    analyzedAt: Date.now(),
  };
}
