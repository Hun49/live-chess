import { analyzeGame, loadPgn, type GameSummary } from "@/engine/analysis";
import type { EvalCache } from "@/engine/cache";
import type { StockfishEngine } from "@/engine/engine";
import { api, type BatchGameItem, type WeaknessReport } from "./api";
import { classifyWeaknessCategory, isEndgameFen, parseClockSecondsFromPgn } from "./weakness";

export interface ScanProgressUpdate {
  running: boolean;
  done: number;
  total: number;
  currentTitle: string;
  report: WeaknessReport;
  addedDrills: number;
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
  };
}

/**
 * Resumable background scanner over the user's latest 100 synced Chess.com games.
 * - Pass 1: fast 50k-node scan across non-book moves
 * - Selective Pass 2: depth-13 refinement ONLY on user's moves with loss >= 10%
 * - Checkpoints progress + report after every game so pausing or refreshing keeps everything.
 */
export async function runWeaknessScan(params: {
  username: string;
  games: BatchGameItem[];
  scannedIds: string[];
  initialReport: WeaknessReport | null;
  engine: StockfishEngine;
  extraEngines?: StockfishEngine[];
  cache?: EvalCache;
  shouldStop: () => boolean;
  onUpdate: (u: ScanProgressUpdate) => void;
}): Promise<{ scannedIds: string[]; report: WeaknessReport; addedDrills: number }> {
  const { username, games, engine, extraEngines, cache, shouldStop, onUpdate } = params;
  const scannedSet = new Set(params.scannedIds);
  const report: WeaknessReport = params.initialReport
    ? { ...params.initialReport, buckets: { ...params.initialReport.buckets } }
    : emptyWeaknessReport();

  const total = games.length;
  let addedDrills = 0;

  for (const g of games) {
    if (shouldStop()) break;
    if (scannedSet.has(g.gameId)) continue;

    const title = `${g.white} vs ${g.black}`;
    onUpdate({
      running: true,
      done: scannedSet.size,
      total,
      currentTitle: title,
      report: { ...report, buckets: { ...report.buckets } },
      addedDrills,
    });

    try {
      const parsed = loadPgn(g.pgn);
      const clocks = parseClockSecondsFromPgn(g.pgn);
      const uc = g.userColor;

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

      // Accumulate metrics strictly for user's side
      const userAcc = uc === "w" ? summary.accuracy.w : summary.accuracy.b;
      report.gamesScanned += 1;
      report.accSum += userAcc;
      report.avgAccuracy = Math.round(report.accSum / report.gamesScanned);

      const userWon = (uc === "w" && g.result === "1-0") || (uc === "b" && g.result === "0-1");
      let maxUserWin = 0;
      let hadEndgame = false;
      const harvestItems: Parameters<typeof api.harvestDrills>[0]["items"] = [];

      for (const mv of summary.moves) {
        const userWinAfter = uc === "w" ? mv.winPctWhite : 100 - mv.winPctWhite;
        if (userWinAfter > maxUserWin) maxUserWin = userWinAfter;
        if (mv.color !== uc) continue;
        report.totalUserMoves += 1;
        const st = parsed.steps[mv.ply - 1];
        if (!st) continue;
        if (isEndgameFen(st.fenBefore)) hadEndgame = true;

        if (
          (mv.classification === "blunder" || mv.classification === "miss" || mv.loss >= 15) &&
          mv.bestMoveUci &&
          mv.bestMoveSan &&
          mv.bestMoveUci !== mv.uci
        ) {
          const clockSec = clocks[mv.ply - 1] ?? null;
          const category = classifyWeaknessCategory({
            ply: mv.ply,
            fenBefore: st.fenBefore,
            fenAfter: st.fenAfter,
            playedColor: uc,
            clockSec,
          });
          report.buckets[category] += 1;
          harvestItems.push({
            ply: mv.ply,
            fenBefore: st.fenBefore,
            playedSan: mv.san,
            playedUci: mv.uci,
            bestSan: mv.bestMoveSan,
            bestUci: mv.bestMoveUci,
            color: uc,
            classification: mv.classification === "miss" ? "miss" : "blunder",
            winLoss: mv.loss,
            category,
          });
        }
      }

      if (maxUserWin >= 80 && !userWon) {
        report.buckets.conversion += 1;
      }
      if (hadEndgame) {
        report.endgameGames += 1;
        report.endgameAccSum += userAcc;
      }

      if (harvestItems.length > 0) {
        const hRes = await api
          .harvestDrills({
            source: "chesscom",
            title,
            openingName: summary.opening?.name ?? null,
            items: harvestItems,
          })
          .catch(() => ({ added: 0 }));
        addedDrills += hRes.added;
      }

      scannedSet.add(g.gameId);
      const scannedIds = [...scannedSet];
      await api
        .saveWeaknessScan({ username, targetCount: Math.max(100, total), scannedIds, report })
        .catch(() => undefined);

      onUpdate({
        running: true,
        done: scannedIds.length,
        total,
        currentTitle: title,
        report: { ...report, buckets: { ...report.buckets } },
        addedDrills,
      });
    } catch {
      // Skip malformed game PGN gracefully so the queue keeps moving
      scannedSet.add(g.gameId);
    }
  }

  return { scannedIds: [...scannedSet], report, addedDrills };
}
