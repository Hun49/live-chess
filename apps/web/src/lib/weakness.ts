import { Chess } from "chess.js";
import { computeThreatRadar } from "@/engine/chess-utils";
import type { DrillCategory } from "./api";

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

/** Tag a harvested blunder/mistake with its primary weakness bucket for targeted drills. */
export function classifyWeaknessCategory(params: {
  ply: number;
  fenBefore: string;
  fenAfter: string;
  playedColor: "w" | "b";
  clockSec?: number | null;
}): DrillCategory {
  const { ply, fenBefore, fenAfter, playedColor, clockSec } = params;
  // Time trouble takes priority when player had < 60s left on the clock
  if (typeof clockSec === "number" && clockSec > 0 && clockSec < 60) return "time";
  // Left one of own pieces hanging after moving?
  try {
    const chAfter = new Chess(fenAfter);
    const radar = computeThreatRadar(fenAfter);
    const leftHanging = radar.some(
      (h) => h.kind === "hanging" && chAfter.get(h.square as any)?.color === playedColor,
    );
    if (leftHanging) return "hanging";
  } catch {
    /* ignore */
  }
  if (ply <= 20) return "opening";
  if (isEndgameFen(fenBefore)) return "endgame";
  return "tactics";
}
