import { Chess, type Square } from "chess.js";
import { computeThreatRadar } from "@/engine/chess-utils";
import type { BlunderDrillItem, DrillCategory, PhaseStat, WeaknessReport } from "./api";

export type GamePhase = "opening" | "middlegame" | "endgame";

export interface DrillCategoryMeta {
  key: DrillCategory;
  label: string;
  shortLabel: string;
  hint: string;
  tone: string;
  barClass: string;
}

export const DRILL_CATEGORY_ORDER: DrillCategory[] = [
  "hanging",
  "tactics",
  "opening",
  "conversion",
  "endgame",
  "time",
];

export const DRILL_CATEGORY_META: Record<DrillCategory, DrillCategoryMeta> = {
  hanging: {
    key: "hanging",
    label: "Hanging pieces",
    shortLabel: "Hanging",
    hint: "Spots where a piece was left undefended or dropped to a simple capture.",
    tone: "text-danger",
    barClass: "bg-danger",
  },
  tactics: {
    key: "tactics",
    label: "Middlegame tactics",
    shortLabel: "Tactics",
    hint: "Missed forks, pins, skewers, checks, and sharp tactical shots.",
    tone: "text-warn",
    barClass: "bg-warn",
  },
  opening: {
    key: "opening",
    label: "Opening leaks",
    shortLabel: "Opening",
    hint: "Early inaccuracies and blunders in the first 10 moves.",
    tone: "text-info",
    barClass: "bg-info",
  },
  conversion: {
    key: "conversion",
    label: "Blown wins",
    shortLabel: "Conversion",
    hint: "Turning points where a winning position (+3 / 80%+) slipped away.",
    tone: "text-brilliant",
    barClass: "bg-brilliant",
  },
  endgame: {
    key: "endgame",
    label: "Endgame slips",
    shortLabel: "Endgame",
    hint: "King activity, pawn races, and queenless or low-piece mistakes.",
    tone: "text-primary-2",
    barClass: "bg-primary",
  },
  time: {
    key: "time",
    label: "Time trouble",
    shortLabel: "Time",
    hint: "Mistakes made with under 60 seconds remaining on the clock.",
    tone: "text-muted",
    barClass: "bg-muted",
  },
};

/** Extract remaining clock seconds per ply from Chess.com `{[%clk H:MM:SS.d]}` PGN comments. */
export function parseClockSecondsFromPgn(pgn: string): Array<number | null> {
  const out: Array<number | null> = [];
  const clkRe = /\{\s*\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]\s*\}/g;
  let m: RegExpExecArray | null;
  while ((m = clkRe.exec(pgn)) !== null) {
    out.push(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
  }
  return out;
}

/** Count pieces (excluding kings) and whether queens remain on the board. */
export function isEndgameFen(fen: string): boolean {
  try {
    const ch = new Chess(fen);
    let nonKings = 0;
    let queens = 0;
    for (const row of ch.board()) {
      for (const p of row) {
        if (!p || p.type === "k") continue;
        nonKings++;
        if (p.type === "q") queens++;
      }
    }
    return queens === 0 || nonKings <= 10;
  } catch {
    return false;
  }
}

/** Classify a move's game phase so phase accuracy mirrors how players think. */
export function classifyPhase(ply: number, fenBefore: string): GamePhase {
  if (ply <= 16) return "opening";
  if (isEndgameFen(fenBefore)) return "endgame";
  if (ply <= 20) return "opening";
  return "middlegame";
}

/** Tag a harvested blunder/mistake with its primary weakness bucket for targeted drills. */
export function classifyWeaknessCategory(params: {
  ply: number;
  fenBefore: string;
  fenAfter: string;
  playedColor: "w" | "b";
  clockSec?: number | null;
  isBlownWin?: boolean;
}): DrillCategory {
  const { ply, fenBefore, fenAfter, playedColor, clockSec, isBlownWin } = params;
  if (isBlownWin) return "conversion";
  if (typeof clockSec === "number" && clockSec > 0 && clockSec < 60) return "time";
  try {
    const chAfter = new Chess(fenAfter);
    const radar = computeThreatRadar(fenAfter);
    const leftHanging = radar.some(
      (h) => h.kind === "hanging" && chAfter.get(h.square as Square)?.color === playedColor,
    );
    if (leftHanging) return "hanging";
  } catch {
    /* ignore */
  }
  const phase = classifyPhase(ply, fenBefore);
  if (phase === "opening") return "opening";
  if (phase === "endgame") return "endgame";
  return "tactics";
}

export interface PhaseInsight {
  phase: GamePhase;
  label: string;
  moves: number;
  accuracy: number | null;
  avgLoss: number | null;
  mistakes: number;
  blunders: number;
  misses: number;
  errorRate: number | null;
  drillCategory: DrillCategory;
  status: "strong" | "solid" | "needs_work" | "weak" | "empty";
}

export interface InsightCallout {
  id: string;
  title: string;
  metric: string;
  detail: string;
  drillCategory?: DrillCategory;
  actionLabel?: string;
}

export interface DrillCategorySummary {
  meta: DrillCategoryMeta;
  total: number;
  due: number;
  mastered: number;
  masteredPct: number;
  bucketHits: number;
}

export interface ColorInsight {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winPct: number | null;
  accuracy: number | null;
}

export interface PlayerInsights {
  hasDetailedStats: boolean;
  gamesScanned: number;
  winPct: number | null;
  results: { wins: number; draws: number; losses: number } | null;
  phaseBreakdown: PhaseInsight[];
  strongestPhase: PhaseInsight | null;
  weakestPhase: PhaseInsight | null;
  conversionRate: number | null;
  conversion: { opportunities: number; converted: number; blown: number } | null;
  colorSplit: { w: ColorInsight; b: ColorInsight } | null;
  strengths: InsightCallout[];
  weaknesses: InsightCallout[];
  categorySummaries: DrillCategorySummary[];
  recommendedCategory: DrillCategory | null;
  recommendedText: string;
  troubleOpenings: Array<{
    name: string;
    games: number;
    wins: number;
    draws: number;
    losses: number;
    lossPct: number;
    mistakes: number;
  }>;
}

function buildPhaseInsight(
  phase: GamePhase,
  label: string,
  drillCategory: DrillCategory,
  stat?: PhaseStat,
): PhaseInsight {
  if (!stat || stat.moves === 0) {
    return {
      phase,
      label,
      moves: 0,
      accuracy: null,
      avgLoss: null,
      mistakes: 0,
      blunders: 0,
      misses: 0,
      errorRate: null,
      drillCategory,
      status: "empty",
    };
  }
  const accuracy = Math.round(stat.accSum / stat.moves);
  const avgLoss = Number((stat.lossSum / stat.moves).toFixed(1));
  const majorErrors = stat.mistakes + stat.blunders + stat.misses;
  const errorRate = Number(((majorErrors / stat.moves) * 10).toFixed(1));
  const blunderRate = stat.blunders / stat.moves;
  const status: PhaseInsight["status"] =
    blunderRate >= 0.08
      ? "weak"
      : blunderRate >= 0.04
        ? "needs_work"
        : accuracy >= 88
          ? "strong"
          : accuracy >= 78
            ? "solid"
            : accuracy >= 65
              ? "needs_work"
              : "weak";
  return {
    phase,
    label,
    moves: stat.moves,
    accuracy,
    avgLoss,
    mistakes: stat.mistakes,
    blunders: stat.blunders,
    misses: stat.misses,
    errorRate,
    drillCategory,
    status,
  };
}

/** Derive strengths, weaknesses, conversion health, and targeted drill plan from a scan + drills. */
export function buildPlayerInsights(
  report: WeaknessReport | null,
  drills: BlunderDrillItem[],
): PlayerInsights {
  const now = Date.now();
  const bucketCounts = report?.buckets ?? {
    hanging: 0,
    tactics: 0,
    opening: 0,
    conversion: 0,
    endgame: 0,
    time: 0,
  };

  const categorySummaries: DrillCategorySummary[] = DRILL_CATEGORY_ORDER.map((key) => {
    const items = drills.filter((d) => (d.category ?? "tactics") === key);
    const mastered = items.filter((d) => d.mastered).length;
    const due = items.filter((d) => !d.mastered && d.nextDueAt <= now).length;
    return {
      meta: DRILL_CATEGORY_META[key],
      total: items.length,
      due,
      mastered,
      masteredPct: items.length ? Math.round((mastered / items.length) * 100) : 0,
      bucketHits: bucketCounts[key],
    };
  });

  if (!report || report.gamesScanned === 0) {
    const topDrillCat = [...categorySummaries].sort((a, b) => b.total - a.total)[0];
    return {
      hasDetailedStats: false,
      gamesScanned: 0,
      winPct: null,
      results: null,
      phaseBreakdown: [
        buildPhaseInsight("opening", "Opening", "opening"),
        buildPhaseInsight("middlegame", "Middlegame", "tactics"),
        buildPhaseInsight("endgame", "Endgame", "endgame"),
      ],
      strongestPhase: null,
      weakestPhase: null,
      conversionRate: null,
      conversion: null,
      colorSplit: null,
      strengths: [],
      weaknesses: [],
      categorySummaries,
      recommendedCategory: topDrillCat && topDrillCat.total > 0 ? topDrillCat.meta.key : null,
      recommendedText:
        topDrillCat && topDrillCat.total > 0
          ? `Start with ${topDrillCat.meta.label} (${topDrillCat.total} saved drills) or scan your games for full insights.`
          : "Run a scan over your recent 0–100 games to reveal strengths, leaks, and targeted drills.",
      troubleOpenings: [],
    };
  }

  const hasDetailedStats = Boolean(report.phaseStats);
  const phaseBreakdown: PhaseInsight[] = [
    buildPhaseInsight("opening", "Opening", "opening", report.phaseStats?.opening),
    buildPhaseInsight("middlegame", "Middlegame", "tactics", report.phaseStats?.middlegame),
    buildPhaseInsight("endgame", "Endgame", "endgame", report.phaseStats?.endgame),
  ];

  // Fallback endgame accuracy for legacy scan rows without phaseStats
  const legacyEndgameAcc =
    !hasDetailedStats && report.endgameGames > 0
      ? Math.round(report.endgameAccSum / report.endgameGames)
      : null;

  const populatedPhases = phaseBreakdown.filter((p) => p.moves >= 10 && p.accuracy !== null);
  const sortedPhases = [...populatedPhases].sort((a, b) => (b.accuracy ?? 0) - (a.accuracy ?? 0));
  const strongestPhase = sortedPhases[0] ?? null;
  const weakestPhase = sortedPhases.length >= 2 ? sortedPhases[sortedPhases.length - 1] : null;

  const results = report.results ?? null;
  const totalRes = results ? results.wins + results.draws + results.losses : 0;
  const winPct = totalRes > 0 && results ? Math.round((results.wins / totalRes) * 100) : null;

  const conversion = report.conversion ?? null;
  const conversionRate =
    conversion && conversion.opportunities > 0
      ? Math.round((conversion.converted / conversion.opportunities) * 100)
      : null;

  const colorSplit: { w: ColorInsight; b: ColorInsight } | null = report.colorStats
    ? {
        w: {
          ...report.colorStats.w,
          winPct:
            report.colorStats.w.games > 0
              ? Math.round((report.colorStats.w.wins / report.colorStats.w.games) * 100)
              : null,
          accuracy:
            report.colorStats.w.games > 0
              ? Math.round(report.colorStats.w.accSum / report.colorStats.w.games)
              : null,
        },
        b: {
          ...report.colorStats.b,
          winPct:
            report.colorStats.b.games > 0
              ? Math.round((report.colorStats.b.wins / report.colorStats.b.games) * 100)
              : null,
          accuracy:
            report.colorStats.b.games > 0
              ? Math.round(report.colorStats.b.accSum / report.colorStats.b.games)
              : null,
        },
      }
    : null;

  const troubleOpenings = (report.topOpenings ?? [])
    .filter((o) => o.games >= 2)
    .map((o) => ({
      ...o,
      lossPct: Math.round((o.losses / o.games) * 100),
    }))
    .sort((a, b) => b.lossPct - a.lossPct || b.mistakes - a.mistakes)
    .slice(0, 5);

  // Build concise, data-backed Strengths
  const strengths: InsightCallout[] = [];
  if (strongestPhase && strongestPhase.accuracy !== null) {
    strengths.push({
      id: "best-phase",
      title: `Strongest in the ${strongestPhase.label.toLowerCase()}`,
      metric: `${strongestPhase.accuracy}%`,
      detail: `${strongestPhase.moves} moves tracked with ${strongestPhase.avgLoss ?? 0}% avg eval drop.`,
    });
  }
  if (
    conversion &&
    conversion.opportunities >= 2 &&
    conversionRate !== null &&
    conversionRate >= 70
  ) {
    strengths.push({
      id: "conversion-good",
      title: "Reliable win conversion",
      metric: `${conversionRate}%`,
      detail: `Closed out ${conversion.converted} of ${conversion.opportunities} winning (+3) positions.`,
    });
  }
  if (
    colorSplit &&
    colorSplit.w.games >= 3 &&
    colorSplit.b.games >= 3 &&
    colorSplit.w.winPct !== null &&
    colorSplit.b.winPct !== null &&
    Math.abs(colorSplit.w.winPct - colorSplit.b.winPct) >= 10
  ) {
    const best = colorSplit.w.winPct > colorSplit.b.winPct ? "White" : "Black";
    const bestPct = Math.max(colorSplit.w.winPct, colorSplit.b.winPct);
    const otherPct = Math.min(colorSplit.w.winPct, colorSplit.b.winPct);
    strengths.push({
      id: "strong-color",
      title: `Sharper with ${best}`,
      metric: `${bestPct}% wins`,
      detail: `Scoring ${bestPct - otherPct}% higher win rate than with the opposite color.`,
    });
  }
  if (report.avgAccuracy >= 72 && strengths.length < 3) {
    strengths.push({
      id: "overall-acc",
      title: "Consistent overall play",
      metric: `${report.avgAccuracy}%`,
      detail: `Average accuracy across ${report.gamesScanned} scanned games.`,
    });
  }
  if (bucketCounts.hanging === 0 && report.gamesScanned >= 5 && strengths.length < 3) {
    strengths.push({
      id: "safe-pieces",
      title: "Solid piece safety",
      metric: "0 hangs",
      detail: "No undefended pieces dropped in the scanned sample.",
    });
  } else if (
    legacyEndgameAcc !== null &&
    legacyEndgameAcc >= report.avgAccuracy &&
    strengths.length < 3
  ) {
    strengths.push({
      id: "legacy-endgame",
      title: "Resilient endgames",
      metric: `${legacyEndgameAcc}%`,
      detail: `Avg accuracy across ${report.endgameGames} games reaching an endgame.`,
    });
  }

  // Build ranked actionable Weaknesses
  const weaknesses: InsightCallout[] = [];
  const rankedBuckets = [...DRILL_CATEGORY_ORDER]
    .map((key) => ({ key, count: bucketCounts[key] }))
    .filter((b) => b.count > 0)
    .sort((a, b) => b.count - a.count);

  if (conversion && conversion.blown >= 1 && conversionRate !== null && conversionRate < 70) {
    weaknesses.push({
      id: "blown-wins",
      title: "Closing out winning positions",
      metric: `${conversion.blown} blown`,
      detail: `Converted ${conversion.converted}/${conversion.opportunities} games after reaching +3 (80%+ win chance).`,
      drillCategory: "conversion",
      actionLabel: "Drill blown wins",
    });
  }

  for (const b of rankedBuckets) {
    if (weaknesses.length >= 4) break;
    if (b.key === "conversion" && weaknesses.some((w) => w.drillCategory === "conversion")) {
      continue;
    }
    const meta = DRILL_CATEGORY_META[b.key];
    const perGame = (b.count / Math.max(1, report.gamesScanned)).toFixed(1);
    weaknesses.push({
      id: `bucket-${b.key}`,
      title: meta.label,
      metric: `${b.count} ${b.count === 1 ? "hit" : "hits"}`,
      detail: `${perGame} per game. ${meta.hint}`,
      drillCategory: b.key,
      actionLabel: `Drill ${meta.shortLabel.toLowerCase()}`,
    });
  }

  if (
    weakestPhase &&
    weakestPhase.accuracy !== null &&
    weaknesses.every((w) => w.drillCategory !== weakestPhase.drillCategory) &&
    weaknesses.length < 4
  ) {
    weaknesses.push({
      id: "weak-phase",
      title: `${weakestPhase.label} accuracy lags`,
      metric: `${weakestPhase.accuracy}%`,
      detail: `${weakestPhase.blunders} blunders & ${weakestPhase.mistakes} mistakes across ${weakestPhase.moves} moves.`,
      drillCategory: weakestPhase.drillCategory,
      actionLabel: `Practice ${weakestPhase.label.toLowerCase()}`,
    });
  }

  const drillCountByCat = new Map(categorySummaries.map((c) => [c.meta.key, c.total]));
  const actionableWeakness = weaknesses.find(
    (w) => w.drillCategory && (drillCountByCat.get(w.drillCategory) ?? 0) > 0,
  );
  const topWeakness =
    (conversion && conversion.blown >= 1 && conversionRate !== null && conversionRate < 70
      ? "conversion"
      : (actionableWeakness?.drillCategory ??
        weaknesses[0]?.drillCategory ??
        rankedBuckets[0]?.key)) ?? null;
  const recommendedText = topWeakness
    ? `Priority focus: ${DRILL_CATEGORY_META[topWeakness].label}. Replay those past mistakes until you hit 3/3 streak.`
    : "Great scan — keep solving your due drills or scan more games to surface patterns.";

  return {
    hasDetailedStats,
    gamesScanned: report.gamesScanned,
    winPct,
    results,
    phaseBreakdown,
    strongestPhase,
    weakestPhase,
    conversionRate,
    conversion,
    colorSplit,
    strengths: strengths.slice(0, 3),
    weaknesses: weaknesses.slice(0, 4),
    categorySummaries,
    recommendedCategory: topWeakness,
    recommendedText,
    troubleOpenings,
  };
}
