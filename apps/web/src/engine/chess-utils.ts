import { Chess, type Move, type Square } from "chess.js";

type OpeningEntry = [string, string, string];
let openingMap: Map<string, { eco: string; name: string }> | null = null;
let openingLoadPromise: Promise<Map<string, { eco: string; name: string }>> | null = null;

/** Lazily load the 366 KB ECO opening book only when analysis needs it. */
export async function ensureOpeningBook(): Promise<void> {
  if (openingMap) return;
  if (!openingLoadPromise) {
    openingLoadPromise = import("@/data/openings.json").then((mod) => {
      const map = new Map<string, { eco: string; name: string }>();
      for (const [line, eco, name] of mod.default as OpeningEntry[]) map.set(line, { eco, name });
      openingMap = map;
      return map;
    });
  }
  await openingLoadPromise;
}

/** Longest matching ECO opening for a SAN move list, including exact matched ply count. */
export function findOpening(
  sanMoves: string[],
  maxPlies = 24,
): { eco: string; name: string; plies: number } | null {
  if (!openingMap) return null;
  let line = "";
  let found: { eco: string; name: string; plies: number } | null = null;
  for (let i = 0; i < Math.min(sanMoves.length, maxPlies); i++) {
    line = line ? `${line} ${sanMoves[i]}` : sanMoves[i];
    const hit = openingMap.get(line);
    if (hit) found = { ...hit, plies: i + 1 };
  }
  return found;
}

/** Generate a short, honest rule-based coaching explanation for any move. */
export function explainMoveCoach(params: {
  fenBefore: string;
  san: string;
  bestMoveSan: string | null;
  classification: string;
  loss: number;
  openingName?: string | null;
}): string {
  const { fenBefore, san, bestMoveSan, classification, loss, openingName } = params;
  if (classification === "book") {
    return openingName
      ? `${san} is standard theory in the ${openingName}.`
      : `${san} follows established opening theory.`;
  }
  if (classification === "brilliant") {
    return `${san}!! A brilliant piece sacrifice that keeps you completely in control — tough for humans to spot!`;
  }
  if (classification === "great") {
    return `${san}! A critical find — this was the key move to hold or swing the position.`;
  }
  let motif = "";
  try {
    const ch = new Chess(fenBefore);
    const mv = ch.move(san);
    if (mv) {
      if (ch.isCheckmate()) return `${san}# Checkmate! Game over.`;
      if (mv.flags.includes("k") || mv.flags.includes("q"))
        motif = " gets your king safe and activates the rook";
      else if (ch.inCheck()) motif = " delivers check and keeps the initiative";
      else if (mv.captured) motif = ` wins material (${mv.captured.toUpperCase()})`;
      else if (["e4", "d4", "e5", "d5"].includes(mv.to))
        motif = " stakes a strong claim in the center";
      else if (["n", "b"].includes(mv.piece) && (mv.from[1] === "1" || mv.from[1] === "8"))
        motif = " develops a piece toward the action";
    }
  } catch {
    /* ignore */
  }
  if (classification === "best")
    return `${san} is the engine's #1 choice${motif ? ` — it${motif}.` : "."}`;
  if (classification === "excellent")
    return `${san} is nearly as good as the top move${motif ? ` and${motif}.` : "."}`;
  if (classification === "good")
    return `${san} is a solid practical move${bestMoveSan && bestMoveSan !== san ? ` (${bestMoveSan} was slightly sharper).` : "."}`;
  if (classification === "inaccuracy") {
    return `${san} gives up ~${Math.round(loss)}% win chance.${bestMoveSan && bestMoveSan !== san ? ` Stronger was ${bestMoveSan}.` : ""}`;
  }
  if (classification === "miss") {
    return `Missed chance! You had a stronger reply${bestMoveSan ? ` with ${bestMoveSan}` : ""} after your opponent's slip.`;
  }
  if (classification === "mistake") {
    return `${san} is a mistake (lost ~${Math.round(loss)}% win chance).${bestMoveSan && bestMoveSan !== san ? ` Better was ${bestMoveSan}.` : ""}`;
  }
  return `${san} is a blunder (dropped ~${Math.round(loss)}% win chance).${bestMoveSan && bestMoveSan !== san ? ` Try ${bestMoveSan} instead — hit "Try again"!` : ""}`;
}

export function parseUci(uci: string): { from: string; to: string; promotion?: string } {
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci.length > 4 ? uci[4] : undefined,
  };
}

/** Convert a UCI principal variation to SAN, starting from `fen`. Stops at the first illegal move. */
export function pvToSan(fen: string, pv: string[], maxPlies = 16): string[] {
  const out: string[] = [];
  try {
    const chess = new Chess(fen);
    for (let i = 0; i < Math.min(pv.length, maxPlies); i++) {
      const move = chess.move(parseUci(pv[i]));
      if (!move) break;
      out.push(move.san);
    }
  } catch {
    /* invalid fen */
  }
  return out;
}

export function uciToSan(fen: string, uci: string | null | undefined): string | null {
  if (!uci) return null;
  try {
    const chess = new Chess(fen);
    const move = chess.move(parseUci(uci));
    return move ? move.san : null;
  } catch {
    return null;
  }
}

/** "14... Nc6 15. d4" style text for a SAN sequence starting from a FEN. */
export function pvLineText(sanList: string[], fenStart: string): string {
  const parts = fenStart.split(" ");
  let turn: "w" | "b" = parts[1] === "b" ? "b" : "w";
  let moveNo = Number.parseInt(parts[5] ?? "1", 10) || 1;
  const out: string[] = [];
  for (let i = 0; i < sanList.length; i++) {
    if (turn === "w") out.push(`${moveNo}.`);
    else if (i === 0) out.push(`${moveNo}...`);
    out.push(sanList[i]);
    if (turn === "w") turn = "b";
    else {
      turn = "w";
      moveNo++;
    }
  }
  return out.join(" ");
}

export function pieceAt(fen: string, square: string): { type: string; color: "w" | "b" } | null {
  try {
    const chess = new Chess(fen);
    const p = chess.get(square as any);
    return p ? { type: p.type, color: p.color } : null;
  } catch {
    return null;
  }
}

export function materialDiff(fen: string): number {
  try {
    const chess = new Chess(fen);
    const values: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    let diff = 0;
    for (const row of chess.board()) {
      for (const sq of row) {
        if (!sq) continue;
        diff += (sq.color === "w" ? 1 : -1) * (values[sq.type] ?? 0);
      }
    }
    return diff;
  } catch {
    return 0;
  }
}

export type SoundName =
  | "move"
  | "capture"
  | "castle"
  | "check"
  | "promote"
  | "end"
  | "illegal"
  | "start"
  | "brilliant";

export function soundForMove(move: Move, chessAfter: Chess): SoundName {
  if (chessAfter.isCheckmate()) return "move";
  if (move.promotion) return "promote";
  if (move.san.includes("#") || chessAfter.inCheck()) return "check";
  if (move.flags.includes("k") || move.flags.includes("q")) return "castle";
  if (move.captured) return "capture";
  return "move";
}

export function isPromotionMove(chess: Chess, from: string, to: string): boolean {
  return chess
    .moves({ square: from as any, verbose: true })
    .some((m) => m.to === to && !!m.promotion);
}

/** Legal destination squares grouped for board hints. */
export function legalDests(chess: Chess, square: string): string[] {
  try {
    return [...new Set(chess.moves({ square: square as any, verbose: true }).map((m) => m.to))];
  } catch {
    return [];
  }
}

export function kingsInCheckSquare(fen: string): string | null {
  try {
    const chess = new Chess(fen);
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    for (const row of chess.board()) {
      for (const sq of row) {
        if (sq && sq.type === "k" && sq.color === turn) return sq.square;
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

const PIECE_VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/**
 * Checks whether `uci` played from `fenBefore` offers a genuine non-pawn piece
 * sacrifice (direct or left hanging for a net material gain by the opponent).
 */
export function isPieceSacrifice(fenBefore: string, uci: string): boolean {
  try {
    const before = new Chess(fenBefore);
    const move = before.move(parseUci(uci));
    if (!move) return false;
    if (move.flags.includes("k") || move.flags.includes("q")) return false;
    if (before.isCheckmate() || before.isStalemate() || before.isDraw()) return false;

    const capturedVal = move.captured ? (PIECE_VALUES[move.captured] ?? 0) : 0;
    const oppMoves = before.moves({ verbose: true }).filter((m) => !!m.captured);
    if (!oppMoves.length) return false;

    for (const om of oppMoves) {
      const victimVal = PIECE_VALUES[om.captured!] ?? 0;
      if (victimVal < 3) continue; // only non-pawn pieces count as sacrifices
      const attackerVal = PIECE_VALUES[om.piece] ?? 0;
      const isDirect = om.to === move.to;

      // Estimate lowest-cost recapture available to the mover after `om`
      let canRecapture = false;
      let minRecapLoss = 0;
      try {
        const reply = new Chess(before.fen());
        const played = reply.move({ from: om.from, to: om.to, promotion: om.promotion });
        if (played) {
          const recaps = reply
            .moves({ verbose: true })
            .filter((rm) => rm.to === om.to && !!rm.captured);
          if (recaps.length > 0) {
            canRecapture = true;
            minRecapLoss = attackerVal;
          }
        }
      } catch {
        canRecapture = false;
      }

      const netOppGain = victimVal - (canRecapture ? minRecapLoss : 0);
      if (isDirect && move.piece !== "p" && netOppGain >= 2 && netOppGain - capturedVal >= 1) {
        return true;
      }
      if (!isDirect && netOppGain >= 3 && netOppGain - capturedVal >= 2) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Chess.com-style Brilliant (`!!`) check: a non-pawn piece sacrifice that is
 * the engine's top move (or within ~1 win% loss), keeps at least equal/winning
 * play, and isn't played when already hopelessly crushing (+7 or higher, mates exempt).
 */
export function isBrilliantMove(params: {
  fenBefore: string;
  uci: string;
  loss: number;
  isEngineBest: boolean;
  beforeScore: { type: "cp" | "mate"; value: number };
  beforeWin: number;
  afterMoverWin: number;
  secondBestWin?: number | null;
}): boolean {
  const {
    fenBefore,
    uci,
    loss,
    isEngineBest,
    beforeScore,
    beforeWin,
    afterMoverWin,
    secondBestWin,
  } = params;
  if (!isEngineBest && loss > 1.0) return false;
  if (afterMoverWin < 48) return false;
  if (beforeScore.type === "cp" && beforeScore.value > 700) return false;
  if (
    typeof secondBestWin === "number" &&
    bestVsSecondTooClose(beforeWin, secondBestWin, beforeScore)
  ) {
    return false;
  }
  return isPieceSacrifice(fenBefore, uci);
}

function bestVsSecondTooClose(
  bestWin: number,
  secondBestWin: number,
  beforeScore: { type: "cp" | "mate"; value: number },
): boolean {
  if (beforeScore.type === "mate" && beforeScore.value > 0) return false;
  return bestWin - secondBestWin < 3.5;
}

export interface ThreatHighlight {
  square: string;
  kind: "hanging" | "threat";
}

/**
 * Deterministic sub-1000 blunder radar:
 * - `hanging`: non-king piece attacked by opponent with 0 defenders (free capture)
 * - `threat`: non-king piece attacked by a strictly lower-value piece (losing trade)
 */
export function computeThreatRadar(fen: string): ThreatHighlight[] {
  const out: ThreatHighlight[] = [];
  try {
    const ch = new Chess(fen);
    for (const row of ch.board()) {
      for (const piece of row) {
        if (!piece || piece.type === "k") continue;
        const sq = piece.square as Square;
        const opp: "w" | "b" = piece.color === "w" ? "b" : "w";
        const attackers = ch.attackers(sq, opp);
        if (!attackers.length) continue;
        const defenders = ch.attackers(sq, piece.color);
        if (!defenders.length) {
          out.push({ square: sq, kind: "hanging" });
          continue;
        }
        const myVal = PIECE_VALUES[piece.type] ?? 0;
        const minAtkVal = Math.min(
          ...attackers.map((a) => PIECE_VALUES[ch.get(a)?.type ?? "q"] ?? 9),
        );
        if (minAtkVal < myVal) {
          out.push({ square: sq, kind: "threat" });
        }
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}
