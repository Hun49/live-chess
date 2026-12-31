import { analyzeGame, loadPgn, type GameSummary } from "@/engine/analysis";
import type { EvalCache } from "@/engine/cache";
import type { StockfishEngine } from "@/engine/engine";
import {
  api,
  type BatchGameItem,
  type OpeningStat,
  type PhaseStat,
  type WeaknessReport,
} from "./api";
import {
  classifyPhase,
  classifyWeaknessCategory,
  isEndgameFen,
  parseClockSecondsFromPgn,
} from "./weakness";

export interface ScanProgressUpdate {
  running: boolean;
  done: number;
  total: number;
  currentTitle: string;
  report: WeaknessReport;
  addedDrills: number;
}

function emptyPhaseStat(): PhaseStat {
  return { moves: 0, accSum: 0, lossSum: 0, mistakes: 0, blunders: 0, misses: 0 };
}

export function emptyWeaknessReport(): WeaknessReport {
  return {
    gamesScanned: 0,
    totalUserMoves: 0,
    avgAccuracy: 0,
    buckets: {
      hanging: 0,
      tactics: 0,
      opening: 0,
      conversion: 0,
      endgame: 0,
      time: 0,
    },
    endgameAccSum: 0,
    endgameGames: 0,
    accSum: 0,
    phaseStats: {
      opening: emptyPhaseStat(),
      middlegame: emptyPhaseStat(),
      endgame: emptyPhaseStat(),
    },
    colorStats: {
      w: { games: 0, wins: 0, draws: 0, losses: 0, accSum: 0 },
      b: { games: 0, wins: 0, draws: 0, losses: 0, accSum: 0 },
    },
    results: { wins: 0, draws: 0, losses: 0 },
    conversion: { opportunities: 0, converted: 0, blown: 0 },
    topOpenings: [],
    recentAccs: [],
    totalMistakes: 0,
    totalBlunders: 0,
    totalMisses: 0,
  };
}

/** Deep-clone and backfill optional analytics fields so legacy D1 reports resume safely. */
export function normalizeWeaknessReport(raw: WeaknessReport | null): WeaknessReport {
  const base = emptyWeaknessReport();
  if (!raw) return base;
  return {
    ...base,
    ...raw,
    buckets: { ...base.buckets, ...raw.buckets },
    phaseStats: raw.phaseStats
      ? {
          opening: { ...emptyPhaseStat(), ...raw.phaseStats.opening },
          middlegame: { ...emptyPhaseStat(), ...raw.phaseStats.middlegame },
          endgame: { ...emptyPhaseStat(), ...raw.phaseStats.endgame },
        }
      : base.phaseStats,
    colorStats: raw.colorStats
      ? {
          w: { ...base.colorStats!.w, ...raw.colorStats.w },
          b: { ...base.colorStats!.b, ...raw.colorStats.b },
        }
      : base.colorStats,
    results: raw.results ? { ...raw.results } : base.results,
    conversion: raw.conversion ? { ...raw.conversion } : base.conversion,
    topOpenings: raw.topOpenings ? raw.topOpenings.map((o) => ({ ...o })) : [],
    recentAccs: raw.recentAccs ? raw.recentAccs.map((p) => ({ ...p })) : [],
    totalMistakes: raw.totalMistakes ?? 0,
    totalBlunders: raw.totalBlunders ?? 0,
    totalMisses: raw.totalMisses ?? 0,
  };
}

function gameOutcomeForUser(result: string, userColor: "w" | "b"): "win" | "draw" | "loss" {
  if ((userColor === "w" && result === "1-0") || (userColor === "b" && result === "0-1")) {
    return "win";
  }
  if (result === "1/2-1/2") return "draw";
  return "loss";
}

function upsertOpeningStat(
  list: OpeningStat[],
  name: string,
  outcome: "win" | "draw" | "loss",
  mistakes: number,
): OpeningStat[] {
  const cleaned = name.trim().slice(0, 140);
  if (!cleaned) return list;
  const idx = list.findIndex((o) => o.name === cleaned);
  if (idx >= 0) {
    const prev = list[idx];
    list[idx] = {
      ...prev,
      games: prev.games + 1,
      wins: prev.wins + (outcome === "win" ? 1 : 0),
      draws: prev.draws + (outcome === "draw" ? 1 : 0),
      losses: prev.losses + (outcome === "loss" ? 1 : 0),
      mistakes: prev.mistakes + mistakes,
    };
  } else {
    list.push({
      name: cleaned,
      games: 1,
      wins: outcome === "win" ? 1 : 0,
      draws: outcome === "draw" ? 1 : 0,
      losses: outcome === "loss" ? 1 : 0,
      mistakes,
    });
  }
  return list.sort((a, b) => b.games - a.games || b.mistakes - a.mistakes).slice(0, 16);
}

/**
 * Resumable background scanner over up to 100 synced Chess.com games.
 * - Pass 1: fast 50k-node scan across non-book moves
 * - Selective Pass 2: depth-13 refinement ONLY on user's moves with loss >= 10%
 * - Tracks Opening / Middlegame / Endgame accuracy, White vs Black splits,
 *   Blown-Win conversion turning points, and top opening leaks.
 */
export async function runWeaknessScan(params: {
  username: string;
  games: BatchGameItem[];
  targetCount?: number;
  scannedIds: string[];
  initialReport: WeaknessReport | null;
  engine: StockfishEngine;
  extraEngines?: StockfishEngine[];
  cache?: EvalCache;
  shouldStop: () => boolean;
  onUpdate: (u: ScanProgressUpdate) => void;
}): Promise<{ scannedIds: string[]; report: WeaknessReport; addedDrills: number }> {
  const { username, games, engine, extraEngines, cache, shouldStop, onUpdate } = params;
  const targetCount = Math.max(1, Math.min(100, params.targetCount ?? games.length));
  const scannedSet = new Set(params.scannedIds);
  const report = normalizeWeaknessReport(params.initialReport);
  const phaseStats = report.phaseStats!;
  const colorStats = report.colorStats!;
  const results = report.results!;
  const conversion = report.conversion!;

  const total = games.length;
  let addedDrills = 0;

  const snapshot = (): WeaknessReport => ({
    ...report,
    buckets: { ...report.buckets },
    phaseStats: {
      opening: { ...phaseStats.opening },
      middlegame: { ...phaseStats.middlegame },
      endgame: { ...phaseStats.endgame },
    },
    colorStats: {
      w: { ...colorStats.w },
      b: { ...colorStats.b },
    },
    results: { ...results },
    conversion: { ...conversion },
    topOpenings: (report.topOpenings ?? []).map((o) => ({ ...o })),
    recentAccs: (report.recentAccs ?? []).map((p) => ({ ...p })),
  });

  for (const g of games) {
    if (shouldStop()) break;
    if (scannedSet.has(g.gameId)) continue;

    const title = `${g.white} vs ${g.black}`;
    onUpdate({
      running: true,
      done: scannedSet.size,
      total,
      currentTitle: title,
      report: snapshot(),
      addedDrills,
    });

    try {
      const parsed = loadPgn(g.pgn);
      const clocks = parseClockSecondsFromPgn(g.pgn);
      const uc = g.userColor;
      const oppName = uc === "w" ? g.black : g.white;

      // Pass 1: fast 50k-node scan
      const fast = await analyzeGame(engine, parsed.steps, {
        startFen: parsed.startFen,
        depth: 10,
        nodes: 50_000,
        cache,
        extraEngines,
        skipBookMoves: true,
        shouldCancel: shouldStop,
      });
      if (!fast || shouldStop()) break;

      // Selective Pass 2: deepen only user's notable swings (loss >= 10%)
      const refineSet = new Set<number>();
      for (const mv of fast.moves) {
        if (mv.color === uc && mv.loss >= 10) {
          refineSet.add(mv.ply - 1);
          refineSet.add(mv.ply);
        }
      }
      let summary: GameSummary = fast;
      if (refineSet.size > 0) {
        const refined = await analyzeGame(engine, parsed.steps, {
          startFen: parsed.startFen,
          depth: 13,
          cache,
          extraEngines,
          skipBookMoves: true,
          refineOnlyPositions: refineSet,
          seedSummary: fast,
          shouldCancel: shouldStop,
        });
        if (refined && !shouldStop()) summary = refined;
      }

      const outcome = gameOutcomeForUser(g.result, uc);
      const userWon = outcome === "win";
      const userAcc = Math.round(uc === "w" ? summary.accuracy.w : summary.accuracy.b);

      report.gamesScanned += 1;
      report.accSum += userAcc;
      report.avgAccuracy = Math.round(report.accSum / report.gamesScanned);

      if (outcome === "win") results.wins += 1;
      else if (outcome === "draw") results.draws += 1;
      else results.losses += 1;

      const cStat = colorStats[uc];
      cStat.games += 1;
      cStat.accSum += userAcc;
      if (outcome === "win") cStat.wins += 1;
      else if (outcome === "draw") cStat.draws += 1;
      else cStat.losses += 1;

      let maxUserWin = 0;
      let hadWinningEdge = false;
      let blownTurnPly: number | null = null;
      let blownTurnLoss = 0;
      let hadEndgame = false;
      let gameMistakeCount = 0;

      const candidates: Array<{
        mv: GameSummary["moves"][number];
        fenBefore: string;
        fenAfter: string;
        clockSec: number | null;
        afterWinningEdge: boolean;
      }> = [];

      for (const mv of summary.moves) {
        const userWinAfter = uc === "w" ? mv.winPctWhite : 100 - mv.winPctWhite;
        if (userWinAfter > maxUserWin) maxUserWin = userWinAfter;

        if (mv.color !== uc) continue;
        report.totalUserMoves += 1;
        const st = parsed.steps[mv.ply - 1];
        if (!st) continue;

        const phase = classifyPhase(mv.ply, st.fenBefore);
        if (phase === "endgame" || isEndgameFen(st.fenBefore)) hadEndgame = true;

        const pStat = phaseStats[phase];
        if (mv.classification !== "book") {
          pStat.moves += 1;
          pStat.accSum += mv.accuracy;
          pStat.lossSum += mv.loss;
        }
        if (mv.classification === "blunder") {
          pStat.blunders += 1;
          report.totalBlunders = (report.totalBlunders ?? 0) + 1;
          gameMistakeCount += 1;
        } else if (mv.classification === "miss") {
          pStat.misses += 1;
          report.totalMisses = (report.totalMisses ?? 0) + 1;
          gameMistakeCount += 1;
        } else if (mv.classification === "mistake") {
          pStat.mistakes += 1;
          report.totalMistakes = (report.totalMistakes ?? 0) + 1;
          gameMistakeCount += 1;
        }

        const wasWinning = hadWinningEdge;
        if (maxUserWin >= 80) hadWinningEdge = true;

        if (
          (mv.classification === "blunder" ||
            mv.classification === "miss" ||
            mv.classification === "mistake" ||
            mv.loss >= 15) &&
          mv.bestMoveUci &&
          mv.bestMoveSan &&
          mv.bestMoveUci !== mv.uci
        ) {
          if (wasWinning && !userWon && mv.loss >= blownTurnLoss) {
            blownTurnLoss = mv.loss;
            blownTurnPly = mv.ply;
          }
          candidates.push({
            mv,
            fenBefore: st.fenBefore,
            fenAfter: st.fenAfter,
            clockSec: clocks[mv.ply - 1] ?? null,
            afterWinningEdge: wasWinning,
          });
        }
      }

      if (maxUserWin >= 80) {
        conversion.opportunities += 1;
        if (userWon) {
          conversion.converted += 1;
        } else {
          conversion.blown += 1;
          if (blownTurnPly === null) {
            // Game threw away a winning position via smaller slips — still increment counter
            report.buckets.conversion += 1;
          }
        }
      }

      const harvestItems: Parameters<typeof api.harvestDrills>[0]["items"] = [];
      for (const c of candidates) {
        const isBlownTurn = !userWon && blownTurnPly !== null && c.mv.ply === blownTurnPly;
        const category = classifyWeaknessCategory({
          ply: c.mv.ply,
          fenBefore: c.fenBefore,
          fenAfter: c.fenAfter,
          playedColor: uc,
          clockSec: c.clockSec,
          isBlownWin: isBlownTurn,
        });
        report.buckets[category] += 1;
        const cls =
          c.mv.classification === "miss"
            ? "miss"
            : c.mv.classification === "mistake"
              ? "mistake"
              : "blunder";
        harvestItems.push({
          ply: c.mv.ply,
          fenBefore: c.fenBefore,
          playedSan: c.mv.san,
          playedUci: c.mv.uci,
          bestSan: c.mv.bestMoveSan!,
          bestUci: c.mv.bestMoveUci!,
          color: uc,
          classification: cls,
          winLoss: c.mv.loss,
          category,
        });
      }

      if (hadEndgame) {
        report.endgameGames += 1;
        report.endgameAccSum += userAcc;
      }

      if (summary.opening?.name) {
        report.topOpenings = upsertOpeningStat(
          report.topOpenings ?? [],
          summary.opening.name,
          outcome,
          gameMistakeCount,
        );
      }

      report.recentAccs = [
        ...(report.recentAccs ?? []),
        { label: `vs ${oppName}`.slice(0, 120), acc: userAcc, result: outcome },
      ].slice(-20);

      if (harvestItems.length > 0) {
        const hRes = await api
          .harvestDrills({
            source: "chesscom",
            title,
            openingName: summary.opening?.name ?? null,
            items: harvestItems.slice(0, 40),
          })
          .catch(() => ({ added: 0 }));
        addedDrills += hRes.added;
      }

      scannedSet.add(g.gameId);
      const scannedIds = [...scannedSet];
      await api
        .saveWeaknessScan({ username, targetCount, scannedIds, report: snapshot() })
        .catch(() => undefined);

      onUpdate({
        running: true,
        done: scannedIds.length,
        total,
        currentTitle: title,
        report: snapshot(),
        addedDrills,
      });
    } catch {
      scannedSet.add(g.gameId);
    }
  }

  return { scannedIds: [...scannedSet], report: snapshot(), addedDrills };
}
