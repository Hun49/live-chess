import { describe, expect, it } from "vitest";
import type { BlunderDrillItem, WeaknessReport } from "./api";
import { buildPlayerInsights, classifyPhase, classifyWeaknessCategory } from "./weakness";
import { emptyWeaknessReport, normalizeWeaknessReport } from "./weakness-scanner";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const ENDGAME_FEN = "8/5pk1/6p1/8/3R4/6P1/5PK1/3r4 w - - 0 40";

function makeDrill(partial: Partial<BlunderDrillItem>): BlunderDrillItem {
  return {
    id: partial.id ?? "d1",
    gameId: null,
    source: "chesscom",
    title: "Alice vs Bob",
    ply: 24,
    fenBefore: START_FEN,
    playedSan: "Qh5",
    playedUci: "d1h5",
    bestSan: "Nf3",
    bestUci: "g1f3",
    color: "w",
    classification: "blunder",
    winLoss: 22,
    openingName: "Italian Game",
    category: partial.category ?? "tactics",
    attempts: 1,
    correct: 0,
    streak: 0,
    mastered: partial.mastered ?? false,
    nextDueAt: 0,
    lastPracticedAt: null,
    createdAt: 0,
  };
}

describe("weakness phase & classification", () => {
  it("classifies opening, middlegame, and endgame cleanly", () => {
    expect(classifyPhase(6, START_FEN)).toBe("opening");
    expect(classifyPhase(12, ENDGAME_FEN)).toBe("opening");
    expect(classifyPhase(32, START_FEN)).toBe("middlegame");
    expect(classifyPhase(44, ENDGAME_FEN)).toBe("endgame");
  });

  it("prioritizes blown-win conversion and time trouble tags", () => {
    expect(
      classifyWeaknessCategory({
        ply: 48,
        fenBefore: ENDGAME_FEN,
        fenAfter: ENDGAME_FEN,
        playedColor: "w",
        clockSec: 120,
        isBlownWin: true,
      }),
    ).toBe("conversion");
    expect(
      classifyWeaknessCategory({
        ply: 30,
        fenBefore: START_FEN,
        fenAfter: START_FEN,
        playedColor: "w",
        clockSec: 42,
      }),
    ).toBe("time");
  });
});

describe("buildPlayerInsights", () => {
  it("backfills legacy reports without phaseStats safely", () => {
    const legacy: WeaknessReport = {
      gamesScanned: 10,
      totalUserMoves: 240,
      avgAccuracy: 68,
      buckets: { hanging: 4, tactics: 2, opening: 1, conversion: 3, endgame: 1, time: 0 },
      endgameAccSum: 320,
      endgameGames: 5,
      accSum: 680,
    };
    const normalized = normalizeWeaknessReport(legacy);
    expect(normalized.phaseStats?.opening.moves).toBe(0);
    const insights = buildPlayerInsights(legacy, [makeDrill({ category: "hanging" })]);
    expect(insights.hasDetailedStats).toBe(false);
    expect(insights.recommendedCategory).toBe("hanging");
    expect(insights.weaknesses.some((w) => w.drillCategory === "conversion")).toBe(true);
  });

  it("derives strengths, weakest phase, and conversion rate for full reports", () => {
    const report = emptyWeaknessReport();
    report.gamesScanned = 20;
    report.avgAccuracy = 74;
    report.accSum = 1480;
    report.results = { wins: 11, draws: 2, losses: 7 };
    report.conversion = { opportunities: 10, converted: 6, blown: 4 };
    report.buckets = { hanging: 5, tactics: 8, opening: 2, conversion: 4, endgame: 3, time: 1 };
    report.phaseStats = {
      opening: { moves: 120, accSum: 10200, lossSum: 240, mistakes: 2, blunders: 0, misses: 0 },
      middlegame: { moves: 200, accSum: 13200, lossSum: 900, mistakes: 8, blunders: 5, misses: 2 },
      endgame: { moves: 80, accSum: 6000, lossSum: 280, mistakes: 2, blunders: 1, misses: 0 },
    };
    report.colorStats = {
      w: { games: 10, wins: 7, draws: 1, losses: 2, accSum: 770 },
      b: { games: 10, wins: 4, draws: 1, losses: 5, accSum: 710 },
    };
    report.topOpenings = [
      { name: "Sicilian Defense", games: 4, wins: 1, draws: 0, losses: 3, mistakes: 9 },
      { name: "Italian Game", games: 5, wins: 4, draws: 0, losses: 1, mistakes: 2 },
    ];

    const insights = buildPlayerInsights(report, [
      makeDrill({ id: "1", category: "conversion" }),
      makeDrill({ id: "2", category: "tactics", mastered: true }),
    ]);

    expect(insights.hasDetailedStats).toBe(true);
    expect(insights.strongestPhase?.phase).toBe("opening");
    expect(insights.weakestPhase?.phase).toBe("middlegame");
    expect(insights.conversionRate).toBe(60);
    expect(insights.strengths.some((s) => s.id === "strong-color")).toBe(true);
    expect(insights.recommendedCategory).toBe("conversion");
    expect(insights.troubleOpenings[0]?.name).toBe("Sicilian Defense");
  });
});
