import { Chess } from "chess.js";
import openingsData from "@/data/openings.json";

export interface OpeningLine {
  key: string;
  eco: string;
  name: string;
  family: string;
  branch: string;
  sanLine: string;
  moves: string[];
  recommendedSide: "w" | "b";
}

export interface OpeningBranch {
  branch: string;
  eco: string;
  lines: OpeningLine[];
}

export interface OpeningFamily {
  family: string;
  eco: string;
  count: number;
  isStarter: boolean;
  side: "w" | "b";
  tip: string;
  lines: OpeningLine[];
  branches: OpeningBranch[];
}

const STARTER_META: Record<string, { side: "w" | "b"; tip: string }> = {
  "Italian Game": {
    side: "w",
    tip: "Control the center fast, castle early, and put pressure on the f7 square.",
  },
  "London System": {
    side: "w",
    tip: "Solid pyramid setup (d4, Bf4, e3, c3, Nf3). Hard to blunder early.",
  },
  "Scotch Game": {
    side: "w",
    tip: "Immediately challenge Black in the center with 3. d4 and open lines for your pieces.",
  },
  "Queen's Gambit Declined": {
    side: "w",
    tip: "Fight for the center with d4 + c4 while Black defends solidly.",
  },
  "Ruy Lopez": {
    side: "w",
    tip: "Classic strategic weapon: develop quickly and pressure the knight defending e5.",
  },
  "Vienna Game": {
    side: "w",
    tip: "Develop Nc3 before Nf3 to support an early f4 push or sharp central play.",
  },
  "English Opening": {
    side: "w",
    tip: "Flexible flank opening clamping down on d5 from move one.",
  },
  "King's Gambit Accepted": {
    side: "w",
    tip: "Aggressive sacrifice to open the f-file and build a huge center.",
  },
  "Caro-Kann Defense": {
    side: "b",
    tip: "Ultra-solid reply to 1. e4: prepare d5 while keeping your light-squared bishop free.",
  },
  "Scandinavian Defense": {
    side: "b",
    tip: "Strike the e4 pawn on move 1 and get simple, active piece play.",
  },
  "French Defense": {
    side: "b",
    tip: "Challenge White’s center with e6 + d5 and counterattack White’s pawn chain.",
  },
  "Sicilian Defense": {
    side: "b",
    tip: "Dynamic, asymmetric fight for the win against 1. e4 using the c5 pawn.",
  },
  "King's Indian Defense": {
    side: "b",
    tip: "Let White build a big center, then fianchetto Bg7 and strike back hard.",
  },
  "Nimzo-Indian Defense": {
    side: "b",
    tip: "Pin White’s knight on c3 to fight for the crucial e4 square.",
  },
  "Semi-Slav Defense": {
    side: "b",
    tip: "Rock-solid triangle pawn structure defending d5 against 1. d4.",
  },
  "Philidor Defense": {
    side: "b",
    tip: "Solid classical defense to 1. e4 — just stay vigilant against f7 tactics.",
  },
};

function familyOf(name: string): string {
  return name.split(":")[0].split(",")[0].trim();
}

function branchOf(name: string): string {
  const afterColon = name.includes(":") ? name.split(":").slice(1).join(":").trim() : "";
  if (!afterColon) return "Main Line";
  return afterColon.split(",")[0].trim() || "Main Line";
}

/** Deterministic tactical/positional hint for an opening move. */
export function describeOpeningMove(fenBefore: string, san: string): string {
  try {
    const ch = new Chess(fenBefore);
    const mv = ch.move(san);
    if (!mv) return "";
    if (mv.flags.includes("k") || mv.flags.includes("q"))
      return "Safeguards your king and activates the rook.";
    if (ch.isCheckmate()) return "Delivers checkmate!";
    if (ch.inCheck()) return "Gives check and forces a response.";
    if (mv.captured) return `Captures on ${mv.to} to challenge the position.`;
    if (mv.piece === "p" && ["e4", "d4", "e5", "d5"].includes(mv.to))
      return "Claims key central space right away.";
    if (mv.piece === "p" && ["c4", "c5"].includes(mv.to))
      return "Fights asymmetrically for the center.";
    if (mv.piece === "b" && (mv.to === "c4" || mv.to === "c5"))
      return "Eyes the vulnerable f7/f2 square early.";
    if (mv.piece === "b" && ["b5", "b4"].includes(mv.to))
      return "Pins or pressures the knight defending the center.";
    if (["n", "b"].includes(mv.piece) && (mv.from[1] === "1" || mv.from[1] === "8"))
      return "Develops a minor piece toward the center.";
    if (mv.piece === "p" && ["g3", "g6", "b3", "b6"].includes(mv.to))
      return "Prepares a fianchetto bishop along the long diagonal.";
    if (mv.piece === "q") return "Brings the queen out actively — watch for tempo attacks.";
    return "Improves coordination along the opening plan.";
  } catch {
    return "";
  }
}

/** Simple spaced-repetition due check based on streak and last practice timestamp. */
export function isOpeningDue(prog?: {
  streak: number;
  mastered: boolean;
  lastPracticedAt: number | null;
}): boolean {
  if (!prog || !prog.lastPracticedAt) return false;
  if (!prog.mastered && prog.streak === 0) return true;
  const intervalsDays = [0.5, 1, 3, 7, 14, 30];
  const days = intervalsDays[Math.min(prog.streak, intervalsDays.length - 1)];
  return Date.now() - prog.lastPracticedAt >= days * 86_400_000;
}

function guessSide(family: string, firstMove: string): "w" | "b" {
  const starter = STARTER_META[family];
  if (starter) return starter.side;
  const lower = family.toLowerCase();
  if (
    lower.includes("defense") ||
    lower.includes("defence") ||
    lower.includes("indian") ||
    lower.includes("countergambit")
  )
    return "b";
  if (firstMove === "e4" || firstMove === "d4" || firstMove === "c4" || firstMove === "Nf3")
    return "w";
  return "w";
}

let cachedFamilies: OpeningFamily[] | null = null;
let cachedLines: OpeningLine[] | null = null;

export function getAllOpeningLines(): OpeningLine[] {
  if (cachedLines) return cachedLines;
  cachedLines = (openingsData as Array<[string, string, string]>).map(([sanLine, eco, name]) => {
    const family = familyOf(name);
    const branch = branchOf(name);
    const moves = sanLine.trim().split(/\s+/).filter(Boolean);
    return {
      key: `${eco}:${sanLine}`,
      eco,
      name,
      family,
      branch,
      sanLine,
      moves,
      recommendedSide: guessSide(family, moves[0] ?? "e4"),
    };
  });
  return cachedLines;
}

export function getOpeningFamilies(): OpeningFamily[] {
  if (cachedFamilies) return cachedFamilies;
  const map = new Map<string, OpeningFamily>();
  for (const line of getAllOpeningLines()) {
    let entry = map.get(line.family);
    if (!entry) {
      const starter = STARTER_META[line.family];
      entry = {
        family: line.family,
        eco: line.eco,
        count: 0,
        isStarter: !!starter,
        side: starter?.side ?? line.recommendedSide,
        tip:
          starter?.tip ??
          "Study the main line first, then drill it in Quiz mode until every move feels automatic.",
        lines: [],
        branches: [],
      };
      map.set(line.family, entry);
    }
    entry.count++;
    entry.lines.push(line);
  }
  const families = [...map.values()].map((f) => {
    const sortedLines = [...f.lines].sort(
      (a, b) => a.moves.length - b.moves.length || a.name.localeCompare(b.name),
    );
    const branchMap = new Map<string, OpeningBranch>();
    for (const line of sortedLines) {
      let br = branchMap.get(line.branch);
      if (!br) {
        br = { branch: line.branch, eco: line.eco, lines: [] };
        branchMap.set(line.branch, br);
      }
      br.lines.push(line);
    }
    const branches = [...branchMap.values()].sort((a, b) => {
      if (a.branch === "Main Line") return -1;
      if (b.branch === "Main Line") return 1;
      return b.lines.length - a.lines.length || a.branch.localeCompare(b.branch);
    });
    return { ...f, lines: sortedLines, branches };
  });
  families.sort((a, b) => {
    if (a.isStarter !== b.isStarter) return a.isStarter ? -1 : 1;
    return b.count - a.count || a.family.localeCompare(b.family);
  });
  cachedFamilies = families;
  return cachedFamilies;
}

export const TOTAL_OPENINGS = (openingsData as unknown[]).length;

export interface OpeningStep {
  ply: number;
  san: string;
  uci: string;
  from: string;
  to: string;
  color: "w" | "b";
  fenBefore: string;
  fenAfter: string;
}

export function buildOpeningSteps(moves: string[]): OpeningStep[] {
  const chess = new Chess();
  const out: OpeningStep[] = [];
  for (let i = 0; i < moves.length; i++) {
    try {
      const fenBefore = chess.fen();
      const mv = chess.move(moves[i]);
      if (!mv) break;
      out.push({
        ply: i + 1,
        san: mv.san,
        uci: mv.lan ?? `${mv.from}${mv.to}${mv.promotion ?? ""}`,
        from: mv.from,
        to: mv.to,
        color: mv.color,
        fenBefore,
        fenAfter: chess.fen(),
      });
    } catch {
      break;
    }
  }
  return out;
}
