import { Chess } from "chess.js";
import type { MoveClass } from "./metrics";
import { isEndgameFen } from "@/lib/weakness";

/** Pick a deterministic-per-move variation so speech feels natural, not repetitive. */
function pick<T>(seed: number, items: T[]): T {
  return items[Math.abs(seed) % items.length];
}

function movePhaseHint(fenBefore: string, san: string, ply: number): string {
  try {
    const ch = new Chess(fenBefore);
    const mv = ch.move(san);
    if (!mv) return "";
    if (ch.isCheckmate()) return "Checkmate!";
    if (mv.flags.includes("k") || mv.flags.includes("q"))
      return "Getting your king safe and bringing the rook in.";
    if (isEndgameFen(fenBefore)) {
      if (mv.piece === "k") return "Activating the king is huge in the endgame.";
      if (mv.piece === "p") return "Pushing that pawn puts real pressure on.";
      if (ch.inCheck()) return "Nice active check in the endgame.";
    }
    if (ply <= 14) {
      if (["e4", "d4", "e5", "d5"].includes(mv.to)) return "Fighting for the center early.";
      if (["n", "b"].includes(mv.piece) && (mv.from[1] === "1" || mv.from[1] === "8"))
        return "Smart piece development.";
    }
  } catch {
    /* ignore */
  }
  return "";
}

/**
 * Chess.com-style selective spoken script for Analyze.
 * Returns `null` on quiet/routine moves so the coach chimes in only at key moments
 * instead of blindly narrating every step.
 */
export function buildAnalysisSpokenLine(params: {
  ply: number;
  fenBefore: string;
  san: string;
  bestMoveSan: string | null;
  classification: MoveClass;
  isUserMove: boolean;
  retryStatus?: "active" | "solved" | "wrong" | null;
  lastRetryPlayed?: string;
}): string | null {
  const {
    ply,
    fenBefore,
    san,
    bestMoveSan,
    classification,
    isUserMove,
    retryStatus,
    lastRetryPlayed,
  } = params;

  if (retryStatus === "solved") {
    return pick(ply, [
      `Boom! ${san === bestMoveSan ? san : (bestMoveSan ?? "That move")} is spot on.`,
      `Nailed it! ${bestMoveSan ?? "That"} was the exact winning idea.`,
      `Great eye! ${bestMoveSan ?? "That move"} fixes it completely.`,
    ]);
  }
  if (retryStatus === "wrong") {
    return pick(ply + (lastRetryPlayed?.length ?? 0), [
      `Not quite. Look for a check, capture, or a way to defend your pieces.`,
      `Close, not ${lastRetryPlayed ?? "that one"}. Pause and scan for threats.`,
    ]);
  }
  if (retryStatus === "active") {
    return "Give it another shot — what looks stronger here?";
  }

  // Always call out checkmate!
  if (san.includes("#")) {
    const cleanSan = san.replace("#", "");
    return pick(ply, [
      `${cleanSan}! Checkmate! What a finish.`,
      `And ${cleanSan}, checkmate! Game over.`,
    ]);
  }

  const subject = isUserMove ? "you" : "they";
  const phase = movePhaseHint(fenBefore, san, ply);

  switch (classification) {
    case "brilliant":
      return pick(ply, [
        `Whoa — brilliant move! ${san} is a gutsy sacrifice, and it's completely sound!`,
        `Oh, what a shot! ${san} sacrifices material and keeps full control.`,
      ]);
    case "great":
      return pick(ply, [
        `Great find! ${san} is the key move right here.`,
        `Sharp play! ${san} keeps all the pressure on.`,
      ]);
    case "blunder":
      if (isEndgameFen(fenBefore)) {
        return `Ouch, ${san} drops the endgame.${bestMoveSan ? ` ${bestMoveSan} holds things together — want to try again?` : ""}`;
      }
      return pick(ply, [
        `Ouch, ${san} is a big slip.${bestMoveSan ? ` ${bestMoveSan} was much better — hit try again to lock it in.` : ""}`,
        `Careful — ${san} gives away a ton here.${bestMoveSan ? ` Look at ${bestMoveSan} instead.` : ""}`,
      ]);
    case "miss":
      return pick(ply, [
        `So close! You had a real chance right there${bestMoveSan ? ` with ${bestMoveSan}` : ""}.`,
        `Missed shot! ${bestMoveSan ? `${bestMoveSan} punished that mistake.` : "There was a sharper reply."}`,
      ]);
    case "mistake":
      if (!isUserMove) return null; // don't spam opponent minor mistakes when viewing your own game
      return pick(ply, [
        `${san} slips a bit.${bestMoveSan ? ` ${bestMoveSan} looks much cleaner.` : ""} ${phase}`.trim(),
        `Careful after ${san}.${bestMoveSan ? ` ${bestMoveSan} kept things solid.` : ""}`,
      ]);
    case "inaccuracy":
      // Stay quiet on minor inaccuracies like a real coach (text stays visible on screen)
      return null;
    case "best":
      // Only chime in occasionally on meaningful best moves (checks/castling/endgame breakthroughs)
      if (san.includes("+") || san === "O-O" || san === "O-O-O") {
        return isUserMove ? `Nice move, ${san}. ${phase}`.trim() : null;
      }
      return null;
    case "book":
    case "good":
    case "excellent":
      return null;
    default:
      void subject;
      return null;
  }
}

/** Natural coach voice lines for Openings Learn / Quiz mode (quiet on catalog / start). */
export function buildOpeningSpokenLine(params: {
  mode: "learn" | "quiz";
  event: "step" | "wrong" | "hint" | "complete" | "mastered";
  san?: string;
  branch?: string;
  explanation?: string;
  seed?: number;
}): string | null {
  const { mode, event, san, branch, explanation, seed = 0 } = params;
  if (event === "mastered") {
    return pick(seed, [
      `Line mastered! Ready to test it in a Boss Match?`,
      `Three in a row, clean! Let's try the Boss Match next.`,
    ]);
  }
  if (event === "complete") {
    return mode === "learn"
      ? `Nice, that's the ${branch ?? "main line"}. Try Quiz mode to lock it in!`
      : `Line complete! Run it clean again to master it.`;
  }
  if (event === "wrong") {
    return pick(seed, [
      `Not quite${san ? ` — ${san} isn't the line here` : ""}. Try again!`,
      `Almost! Stick to the plan and try a different move.`,
    ]);
  }
  if (event === "hint") {
    return san ? `Here's a nudge — look at ${san}.` : `Check the highlighted square.`;
  }
  if (event === "step" && mode === "learn" && san) {
    return explanation ? `${san}. ${explanation}` : `${san}.`;
  }
  return null;
}

/** Natural coach voice lines for Blunder Gym / Starter Pack (silent while reading prompt). */
export function buildDrillSpokenLine(params: {
  status: "solving" | "wrong" | "solved" | "revealed";
  bestSan?: string;
  theme?: string;
  seed?: number;
  sprintDone?: boolean;
}): string | null {
  const { status, bestSan, theme, seed = 0, sprintDone } = params;
  if (sprintDone) {
    return "Woodpecker cycle complete! Each pass makes those patterns instant.";
  }
  if (status === "solved") {
    if (bestSan?.includes("#")) {
      const cleanSan = bestSan.replace("#", "");
      return pick(seed, [
        `Boom! ${cleanSan}, checkmate!`,
        `Yes! ${cleanSan} mates right on the spot!`,
      ]);
    }
    return pick(seed, [
      `Nice find! ${bestSan ?? "That move"} nails it${theme ? ` — classic ${theme}` : ""}.`,
      `Clean tactic! ${bestSan ?? "That"} is the exact move.`,
    ]);
  }
  if (status === "wrong") {
    return pick(seed, [
      `Not quite. Check forcing moves first — checks, captures, and threats.`,
      `Nope, try again! Look for an undefended piece or check.`,
    ]);
  }
  if (status === "revealed") {
    return bestSan ? `The move here is ${bestSan}.` : null;
  }
  return null;
}
