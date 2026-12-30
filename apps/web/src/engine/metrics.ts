import { clamp } from "@/lib/utils";
import type { EngineScore } from "./types";

/** Lichess-style win probability model. */
export const WIN_K = 0.00368208;

/** 0..100 win probability for the side to move, from a centipawn score. */
export function winPercent(cp: number): number {
  const c = clamp(cp, -3000, 3000);
  return 50 + 50 * (2 / (1 + Math.exp(-WIN_K * c)) - 1);
}

/** 0..100 win probability for the side to move, from an engine score. */
export function scoreWinPercent(score: EngineScore): number {
  if (score.type === "mate") {
    // UCI reports "mate 0" when the side to move is already checkmated.
    return score.value > 0 ? 100 : 0;
  }
  return winPercent(score.value);
}

/** Per-move accuracy (0..100) for a given win-probability loss in percentage points. */
export function accuracyFromLoss(loss: number): number {
  return clamp(103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669, 0, 100);
}

export type MoveClass =
  | "brilliant"
  | "great"
  | "best"
  | "excellent"
  | "good"
  | "book"
  | "inaccuracy"
  | "mistake"
  | "miss"
  | "blunder";

/** Win%-loss thresholds (percentage points) used by the analyzer report. */
export const CLASS_THRESHOLDS = {
  excellent: 2,
  good: 5,
  inaccuracy: 10,
  mistake: 20,
};

export function classifyMove(loss: number, isEngineBest: boolean): MoveClass {
  if (isEngineBest || loss < 0.5) return "best";
  if (loss < CLASS_THRESHOLDS.excellent) return "excellent";
  if (loss < CLASS_THRESHOLDS.good) return "good";
  if (loss < CLASS_THRESHOLDS.inaccuracy) return "inaccuracy";
  if (loss < CLASS_THRESHOLDS.mistake) return "mistake";
  return "blunder";
}

export interface ClassMeta {
  label: string;
  symbol: string;
  color: string;
  bg: string;
}

export const CLASS_META: Record<MoveClass, ClassMeta> = {
  brilliant: { label: "Brilliant", symbol: "!!", color: "#1fc8e3", bg: "rgba(31,200,227,0.18)" },
  great: { label: "Great", symbol: "!", color: "#56a8f5", bg: "rgba(86,168,245,0.18)" },
  best: { label: "Best", symbol: "★", color: "#1ed6a4", bg: "rgba(30,214,164,0.14)" },
  excellent: { label: "Excellent", symbol: "✓", color: "#6fd48a", bg: "rgba(111,212,138,0.14)" },
  good: { label: "Good", symbol: "•", color: "#a8cf7c", bg: "rgba(168,207,124,0.13)" },
  book: { label: "Book", symbol: "B", color: "#c4a882", bg: "rgba(196,168,130,0.18)" },
  inaccuracy: { label: "Inaccuracy", symbol: "?!", color: "#e7c14a", bg: "rgba(231,193,74,0.15)" },
  mistake: { label: "Mistake", symbol: "?", color: "#f09a3e", bg: "rgba(240,154,62,0.16)" },
  miss: { label: "Miss", symbol: "✗", color: "#e87872", bg: "rgba(232,120,114,0.16)" },
  blunder: { label: "Blunder", symbol: "??", color: "#ff5c61", bg: "rgba(255,92,97,0.18)" },
};

export const CLASS_ORDER: MoveClass[] = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
];

/**
 * Lichess open-source game accuracy:
 * 0.5 * (volatility-weighted mean + harmonic mean) over non-book moves,
 * so sharp turning points and major blunders cannot be hidden behind easy moves.
 */
export function computeGameAccuracy(
  whiteWins: number[],
  moves: Array<{ color: "w" | "b"; accuracy: number; classification: MoveClass; ply: number }>,
): { w: number; b: number } {
  const windowSize = clamp(Math.floor(whiteWins.length / 10), 2, 8);
  const weightAt = (posIdx: number): number => {
    const end = Math.min(whiteWins.length, Math.max(windowSize, posIdx + 1));
    const start = Math.max(0, end - windowSize);
    const slice = whiteWins.slice(start, end);
    if (slice.length < 2) return 1;
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance = slice.reduce((a, x) => a + (x - mean) ** 2, 0) / slice.length;
    return clamp(Math.sqrt(variance), 0.5, 12);
  };

  const forColor = (color: "w" | "b"): number => {
    const own = moves.filter((m) => m.color === color && m.classification !== "book");
    if (!own.length) return 100;
    let weightedSum = 0;
    let weightTotal = 0;
    let invSum = 0;
    for (const m of own) {
      const w = weightAt(m.ply); // ply is 1-based; whiteWins[ply] is position after move
      weightedSum += w * m.accuracy;
      weightTotal += w;
      invSum += 1 / Math.max(m.accuracy, 1);
    }
    const volMean = weightTotal > 0 ? weightedSum / weightTotal : 0;
    const harmMean = own.length / invSum;
    return clamp(0.5 * (volMean + harmMean), 0, 100);
  };

  return { w: forColor("w"), b: forColor("b") };
}

/** Rough Chess.com-style single-game performance rating estimate from accuracy + loss. */
export function estimateGameElo(accuracy: number, avgLoss: number): number {
  const fromAcc = 200 + (clamp(accuracy, 20, 100) - 20) * 29;
  const penalty = Math.max(0, avgLoss - 2) * 32;
  const raw = clamp(fromAcc - penalty, 300, 2900);
  return Math.round(raw / 50) * 50;
}

/** Format an engine score from the side-to-move's POV as a signed number / mate. */
export function formatScore(
  score: EngineScore | null | undefined,
  fromWhite = false,
  turn: "w" | "b" = "w",
): string {
  if (!score) return "0.00";
  const sign = fromWhite ? (turn === "w" ? 1 : -1) : 1;
  if (score.type === "mate") {
    const m = score.value * sign;
    if (m === 0) return "#";
    return `${m > 0 ? "+" : "−"}M${Math.abs(m)}`;
  }
  const cp = (score.value * sign) / 100;
  return `${cp > 0 ? "+" : cp < 0 ? "−" : ""}${Math.abs(cp).toFixed(2)}`;
}

export function scoreIsWhiteBetter(score: EngineScore, turn: "w" | "b"): boolean {
  const w = turn === "w" ? score : flipScore(score);
  return w.type === "mate" ? w.value > 0 : w.value >= 0;
}

export function flipScore(score: EngineScore): EngineScore {
  return { type: score.type, value: -score.value };
}

export function evalText(score: EngineScore, turn: "w" | "b"): string {
  const white = turn === "w" ? score : flipScore(score);
  if (white.type === "mate") {
    if (white.value === 0)
      return turn === "w" ? "Black delivered checkmate" : "White delivered checkmate";
    return white.value > 0
      ? `White mates in ${Math.abs(white.value)}`
      : `Black mates in ${Math.abs(white.value)}`;
  }
  const cp = white.value;
  const abs = Math.abs(cp);
  if (abs < 20) return "White and Black are roughly equal";
  const side = cp > 0 ? "White" : "Black";
  const adv =
    abs < 70
      ? "is slightly better"
      : abs < 200
        ? "is clearly better"
        : abs < 500
          ? "is winning"
          : "is completely winning";
  return `${side} ${adv}`;
}
