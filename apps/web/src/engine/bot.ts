import type { EvalCache } from "./cache";
import { isBrilliantMove } from "./chess-utils";
import type { StockfishEngine } from "./engine";
import { accuracyFromLoss, scoreWinPercent } from "./metrics";
import type { EngineScore, EvalResult } from "./types";

export type BotTier = "best" | "solid" | "inaccuracy" | "mistake" | "blunder";

export const TIER_ORDER: BotTier[] = ["best", "solid", "inaccuracy", "mistake", "blunder"];

/** Win%-loss bands (percentage points) each tier aims for. */
export const TIER_RANGES: Record<BotTier, [number, number]> = {
  best: [0, 0.5],
  solid: [0.5, 5],
  inaccuracy: [5, 10],
  mistake: [10, 20],
  blunder: [20, 55],
};

/** Typical per-move accuracy of each tier (used for the band's expected-accuracy label). */
const TIER_TYPICAL_ACCURACY: Record<BotTier, number> = {
  best: 100,
  solid: 92,
  inaccuracy: 76,
  mistake: 52,
  blunder: 24,
};

export interface EloBand {
  id: string;
  label: string;
  min: number;
  max: number; // upper bound (inclusive), 9999 for the top band
  tagline: string;
  description: string;
  probs: Record<BotTier, number>;
  expectedAccuracy: number;
  isFullStrength?: boolean;
}

type BandSeed = [
  min: number,
  max: number | null,
  tagline: string,
  description: string,
  probs: [number, number, number, number, number],
];

// Calibrated to approximate real human accuracy / error frequencies per Elo range.
const SEEDS: BandSeed[] = [
  [
    400,
    500,
    "Learning the pieces",
    "Frequent tactical oversights and hanging pieces, like a true 400–500 player.",
    [0.22, 0.18, 0.18, 0.2, 0.22],
  ],
  [
    500,
    600,
    "Finding captures",
    "Spots obvious captures more often, still misses two-move threats and hangs material.",
    [0.26, 0.19, 0.18, 0.19, 0.18],
  ],
  [
    600,
    700,
    "One-move threats",
    "Knows basic openings and checks, but drops pieces under pressure.",
    [0.3, 0.2, 0.18, 0.18, 0.14],
  ],
  [
    700,
    800,
    "Rising beginner",
    "Reasonable development with regular tactical slips and missed forks.",
    [0.34, 0.22, 0.17, 0.16, 0.11],
  ],
  [
    800,
    900,
    "Club beginner",
    "Mostly sensible moves, still commits real blunders several times a game.",
    [0.39, 0.22, 0.16, 0.14, 0.09],
  ],
  [
    900,
    1000,
    "Sharpening tactics",
    "Punishes free pieces consistently; still cracks in sharp tactical positions.",
    [0.44, 0.22, 0.15, 0.12, 0.07],
  ],
  [
    1000,
    1100,
    "Breaking 1000",
    "Realistic 1000-level play: solid structure with occasional costly mistakes.",
    [0.49, 0.22, 0.14, 0.1, 0.05],
  ],
  [
    1100,
    1200,
    "Club regular",
    "Decent tactics and fewer hangs; you need a concrete plan to beat it.",
    [0.54, 0.22, 0.12, 0.08, 0.04],
  ],
  [
    1200,
    1300,
    "Solid club player",
    "Consistent opening play; punishes blunders and most mistakes.",
    [0.59, 0.21, 0.11, 0.06, 0.03],
  ],
  [
    1300,
    1400,
    "Tournament improver",
    "Strong fundamentals with occasional inaccuracies and rare blunders.",
    [0.64, 0.2, 0.09, 0.05, 0.02],
  ],
  [
    1400,
    1500,
    "Strong club",
    "Sharp and accurate; mistakes get punished quickly.",
    [0.69, 0.18, 0.08, 0.035, 0.015],
  ],
  [
    1500,
    1600,
    "Expert track",
    "Few exploitable errors; conversion takes precision.",
    [0.73, 0.17, 0.065, 0.025, 0.01],
  ],
  [
    1600,
    1800,
    "Serious competitor",
    "Strong calculation and positional sense.",
    [0.78, 0.14, 0.05, 0.02, 0.01],
  ],
  [
    1800,
    2000,
    "Master track",
    "High accuracy from opening through endgame.",
    [0.84, 0.11, 0.035, 0.01, 0.005],
  ],
  [
    2000,
    2200,
    "Near engine",
    "Brutally consistent tactical and positional play.",
    [0.89, 0.08, 0.02, 0.007, 0.003],
  ],
  [
    2200,
    null,
    "Titled level",
    "Very rare slips — nearly full-strength Stockfish.",
    [0.93, 0.05, 0.014, 0.004, 0.002],
  ],
];

export const FULL_STRENGTH_BAND: EloBand = {
  id: "full-strength",
  label: "Full Strength",
  min: 3500,
  max: 9999,
  tagline: "Always best move",
  description:
    "Stockfish 19 plays its #1 move every turn with zero intentional blunders. Great for learning from losses and mastering tough positions.",
  probs: { best: 1, solid: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
  expectedAccuracy: 100,
  isFullStrength: true,
};

function buildBand(seed: BandSeed): EloBand {
  const [min, max, tagline, description, p] = seed;
  const probs: Record<BotTier, number> = {
    best: p[0],
    solid: p[1],
    inaccuracy: p[2],
    mistake: p[3],
    blunder: p[4],
  };
  const expectedAccuracy = TIER_ORDER.reduce(
    (acc, tier) => acc + probs[tier] * TIER_TYPICAL_ACCURACY[tier],
    0,
  );
  return {
    id: `${min}-${max ?? "plus"}`,
    label: max ? `${min}–${max}` : `${min}+`,
    min,
    max: max ?? 9999,
    tagline,
    description,
    probs,
    expectedAccuracy: Math.round(expectedAccuracy),
  };
}

export const ELO_BANDS: EloBand[] = SEEDS.map(buildBand);

export const DEFAULT_BAND_ID = "full-strength";

export function getBand(id: string | null | undefined): EloBand {
  if (id === FULL_STRENGTH_BAND.id) return FULL_STRENGTH_BAND;
  return ELO_BANDS.find((b) => b.id === id) ?? FULL_STRENGTH_BAND;
}

export function tierOfLoss(loss: number): BotTier {
  if (loss < 0.5) return "best";
  if (loss < 5) return "solid";
  if (loss < 10) return "inaccuracy";
  if (loss < 20) return "mistake";
  return "blunder";
}

export const TIER_LABELS: Record<BotTier, { label: string; color: string }> = {
  best: { label: "Best", color: "#1ed6a4" },
  solid: { label: "Solid", color: "#a8cf7c" },
  inaccuracy: { label: "Inaccuracy", color: "#e7c14a" },
  mistake: { label: "Mistake", color: "#f09a3e" },
  blunder: { label: "Blunder", color: "#ff5c61" },
};

export interface BotCandidate {
  uci: string;
  pv: string[];
  score: EngineScore;
  win: number;
  loss: number;
}

export interface BotDecision {
  uci: string;
  tier: BotTier; // tier that was rolled
  actualTier: BotTier; // tier of the move that was actually played
  loss: number;
  accuracy: number;
  brilliant: boolean;
  bestUci: string | null;
  candidates: BotCandidate[];
  depth: number;
}

export function pickTier(probs: Record<BotTier, number>, rng: () => number = Math.random): BotTier {
  let r = rng();
  for (const tier of TIER_ORDER) {
    r -= probs[tier];
    if (r <= 0) return tier;
  }
  return "best";
}

/**
 * Choose a move for the band bot from a MultiPV evaluation.
 * `best` plays the engine's top move, the other tiers aim at a win%-loss window and pick the
 * closest available candidate (so positions with no blunder available fall back gracefully).
 */
export function chooseMoveFromEval(
  result: EvalResult,
  band: EloBand,
  opts: { rng?: () => number; forcedTier?: BotTier } = {},
): BotDecision | null {
  const rng = opts.rng ?? Math.random;
  const lines = [...result.lines].sort((a, b) => a.multipv - b.multipv);
  const bestWin = lines.length ? Math.max(...lines.map((l) => scoreWinPercent(l.score))) : 0;

  const seen = new Set<string>();
  const candidates: BotCandidate[] = [];
  for (const line of lines) {
    const uci = line.pv[0];
    if (!uci || seen.has(uci)) continue;
    seen.add(uci);
    const win = scoreWinPercent(line.score);
    candidates.push({ uci, pv: line.pv, score: line.score, win, loss: Math.max(0, bestWin - win) });
  }
  if (result.bestMove && !seen.has(result.bestMove)) {
    seen.add(result.bestMove);
    candidates.push({
      uci: result.bestMove,
      pv: [result.bestMove, ...(result.ponder ? [result.ponder] : [])],
      score: lines[0]?.score ?? { type: "cp", value: 0 },
      win: bestWin,
      loss: 0,
    });
  }
  if (!candidates.length) return null;

  const bestUci = result.bestMove ?? candidates[0].uci;
  const bestCand = candidates.find((c) => c.uci === bestUci) ?? candidates[0];
  bestCand.loss = 0;

  const sortedByWin = [...candidates].sort((a, b) => b.win - a.win);
  const secondBestWin = sortedByWin.length > 1 ? sortedByWin[1].win : null;

  const finish = (chosen: BotCandidate, intended: BotTier): BotDecision => {
    const isBest = chosen.uci === bestUci;
    const loss = isBest ? 0 : chosen.loss;
    const actual = isBest || loss < 0.5 ? "best" : tierOfLoss(loss);
    const brilliant = isBrilliantMove({
      fenBefore: result.fen,
      uci: chosen.uci,
      loss,
      isEngineBest: isBest,
      beforeScore: bestCand.score,
      beforeWin: bestWin,
      afterMoverWin: chosen.win,
      secondBestWin,
    });
    return {
      uci: chosen.uci,
      tier: intended,
      actualTier: actual,
      loss,
      accuracy: actual === "best" ? 100 : accuracyFromLoss(loss),
      brilliant,
      bestUci,
      candidates,
      depth: result.depth,
    };
  };

  if (band.isFullStrength && !opts.forcedTier) {
    return finish(bestCand, "best");
  }

  const tier = opts.forcedTier ?? pickTier(band.probs, rng);
  if (tier === "best" || candidates.length === 1) return finish(bestCand, tier);

  const [lo, hi] = TIER_RANGES[tier];
  const pool = candidates.filter((c) => c.uci !== bestUci);
  const tolerance = 0.25;
  const inRange = pool.filter((c) => c.loss >= lo - tolerance && c.loss <= hi + tolerance);
  if (inRange.length) {
    return finish(inRange[Math.floor(rng() * inRange.length)], tier);
  }

  // No candidate in the rolled window — take the closest alternative.
  let bestDist = Infinity;
  let closest: BotCandidate[] = [];
  for (const c of pool) {
    const dist = c.loss < lo ? lo - c.loss : c.loss > hi ? c.loss - hi : 0;
    if (dist < bestDist - 1e-9) {
      bestDist = dist;
      closest = [c];
    } else if (Math.abs(dist - bestDist) < 1e-9) {
      closest.push(c);
    }
  }
  if (!closest.length) return finish(bestCand, tier);
  return finish(closest[Math.floor(rng() * closest.length)], tier);
}

export const BOT_DEPTH = 14;
export const BOT_MULTIPV = 6;

/** Ask the engine and let the band policy choose a move. Returns null if cancelled. */
export async function pickBotMove(
  engine: StockfishEngine,
  cache: EvalCache | null,
  fen: string,
  band: EloBand,
  opts: { depth?: number; rng?: () => number; forcedTier?: BotTier } = {},
): Promise<BotDecision | null> {
  const depth = opts.depth ?? BOT_DEPTH;
  const multipv = band.isFullStrength && !opts.forcedTier ? 2 : BOT_MULTIPV;
  let result: EvalResult | null = null;
  try {
    result = (await cache?.get(fen, depth, multipv)) ?? null;
  } catch {
    result = null;
  }
  if (!result) {
    result = await engine.evaluate(fen, { depth, multipv });
    if (result.cancelled) return null;
    if (result.lines.length) await cache?.put(fen, depth, multipv, result);
  }
  return chooseMoveFromEval(result, band, opts);
}
