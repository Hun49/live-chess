import type { AppType } from "api/rpc";
import { hc } from "hono/client";
import type { GameSummary } from "@/engine/analysis";

const baseUrl =
  import.meta.env.VITE_API_URL ||
  (typeof window !== "undefined" ? window.location.origin : "http://localhost:8787");

export const rpc = hc<AppType>(baseUrl, {
  init: { credentials: "include" },
});

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const raw: unknown = await res.json();
    if (raw && typeof raw === "object" && "error" in raw) {
      const err = (raw as { error: unknown }).error;
      if (typeof err === "string" && err.length > 0) return err;
      if (
        err &&
        typeof err === "object" &&
        "message" in err &&
        typeof (err as { message: unknown }).message === "string"
      ) {
        return (err as { message: string }).message;
      }
    }
  } catch {
    /* non-JSON response */
  }
  return `Request failed (${res.status})`;
}

async function unwrap<T>(promise: Promise<Response>): Promise<T> {
  const res = await promise;
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res));
  }
  return (await res.json()) as T;
}

export interface GameListItem {
  id: string;
  type: "training" | "analysis";
  title: string;
  result: string | null;
  userColor: "w" | "b" | null;
  bandId: string | null;
  bandLabel: string | null;
  summary: Partial<GameSummary> | null;
  createdAt: number;
  pgnLen?: number;
}

export interface SavedGame extends GameListItem {
  pgn: string;
}

export interface CreateGamePayload {
  type: "training" | "analysis";
  title: string;
  pgn: string;
  result?: string;
  userColor?: "w" | "b" | null;
  bandId?: string | null;
  bandLabel?: string | null;
  summary?: Partial<GameSummary> | null;
}

export interface ChessComProfile {
  username: string;
  displayName: string;
  isMain: boolean;
  avatarUrl: string | null;
  ratings: { rapid: number | null; blitz: number | null; bullet: number | null };
  lastSyncedAt: number | null;
  backfillDone: boolean;
  backfillCursor: number;
  totalArchives: number;
  gameCount: number;
  isSyncing: boolean;
}

export interface ChessComGameItem {
  gameId: string;
  url: string;
  endTime: number;
  timeClass: string | null;
  timeControl: string | null;
  rated: boolean;
  white: { username: string; rating: number | null; result: string | null };
  black: { username: string; rating: number | null; result: string | null };
  result: string;
}

export interface OpeningProgressItem {
  openingKey: string;
  eco: string | null;
  name: string;
  attempts: number;
  correct: number;
  streak: number;
  bestStreak: number;
  mastered: boolean;
  lastPracticedAt: number | null;
}

export type DrillCategory = "hanging" | "tactics" | "opening" | "endgame" | "conversion" | "time";

export interface BlunderDrillItem {
  id: string;
  gameId: string | null;
  source: "analysis" | "training" | "chesscom";
  title: string;
  ply: number;
  fenBefore: string;
  playedSan: string;
  playedUci: string;
  bestSan: string;
  bestUci: string;
  color: "w" | "b";
  classification: "blunder" | "miss" | "mistake";
  winLoss: number;
  openingName: string | null;
  category: DrillCategory;
  attempts: number;
  correct: number;
  streak: number;
  mastered: boolean;
  nextDueAt: number;
  lastPracticedAt: number | null;
  createdAt: number;
}

export interface PhaseStat {
  moves: number;
  accSum: number;
  lossSum: number;
  mistakes: number;
  blunders: number;
  misses: number;
}

export interface ColorStat {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  accSum: number;
}

export interface OpeningStat {
  name: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  mistakes: number;
}

export interface RecentAccPoint {
  label: string;
  acc: number;
  result: "win" | "draw" | "loss";
}

export interface WeaknessReport {
  gamesScanned: number;
  totalUserMoves: number;
  avgAccuracy: number;
  buckets: {
    hanging: number;
    tactics: number;
    opening: number;
    conversion: number;
    endgame: number;
    time: number;
  };
  endgameAccSum: number;
  endgameGames: number;
  accSum: number;
  phaseStats?: {
    opening: PhaseStat;
    middlegame: PhaseStat;
    endgame: PhaseStat;
  };
  colorStats?: {
    w: ColorStat;
    b: ColorStat;
  };
  results?: {
    wins: number;
    draws: number;
    losses: number;
  };
  conversion?: {
    opportunities: number;
    converted: number;
    blown: number;
  };
  topOpenings?: OpeningStat[];
  recentAccs?: RecentAccPoint[];
  totalMistakes?: number;
  totalBlunders?: number;
  totalMisses?: number;
}

export interface WeaknessScanState {
  username: string | null;
  targetCount: number;
  scannedIds: string[];
  report: WeaknessReport | null;
  updatedAt: number | null;
}

export interface BatchGameItem {
  gameId: string;
  endTime: number;
  timeClass: string | null;
  white: string;
  whiteRating: number | null;
  black: string;
  blackRating: number | null;
  result: string;
  userColor: "w" | "b";
  pgn: string;
}

export interface DrillsResponse {
  drills: BlunderDrillItem[];
  stats: { total: number; due: number; mastered: number; accuracy: number | null };
}

export interface HarvestDrillPayload {
  gameId?: string | null;
  source: "analysis" | "training" | "chesscom";
  title: string;
  openingName?: string | null;
  items: Array<{
    ply: number;
    fenBefore: string;
    playedSan: string;
    playedUci: string;
    bestSan: string;
    bestUci: string;
    color: "w" | "b";
    classification: "blunder" | "miss" | "mistake";
    winLoss: number;
    category?: DrillCategory;
  }>;
}

export interface PersonalExplorerResponse {
  username: string | null;
  scannedGames?: number;
  totalGames: number;
  wins: number;
  draws: number;
  losses: number;
  avgOppRating: number | null;
  moves: Array<{
    san: string;
    games: number;
    wins: number;
    draws: number;
    losses: number;
    winPct: number;
    drawPct: number;
    lossPct: number;
    avgOppRating: number | null;
  }>;
  leaks: Array<{
    moves: string[];
    sanLine: string;
    side: "w" | "b";
    games: number;
    wins: number;
    draws: number;
    losses: number;
    lossPct: number;
    sampleGameId: string;
  }>;
  sampleGames: Array<{
    gameId: string;
    oppName: string;
    oppRating: number | null;
    userColor: "w" | "b";
    outcome: "win" | "draw" | "loss";
    endTime: number;
  }>;
}

export const api = {
  async listGames(): Promise<GameListItem[]> {
    const data = await unwrap<{ games: GameListItem[] }>(rpc.api.games.$get());
    return data.games;
  },
  async getGame(id: string): Promise<SavedGame> {
    const data = await unwrap<{ game: SavedGame }>(rpc.api.games[":id"].$get({ param: { id } }));
    return data.game;
  },
  async createGame(payload: CreateGamePayload): Promise<SavedGame> {
    const data = await unwrap<{ game: SavedGame }>(
      rpc.api.games.$post({
        json: {
          ...payload,
          summary: payload.summary ? (payload.summary as Record<string, unknown>) : undefined,
        },
      }),
    );
    return data.game;
  },
  async renameGame(id: string, title: string): Promise<SavedGame> {
    const data = await unwrap<{ game: SavedGame }>(
      rpc.api.games[":id"].$patch({ param: { id }, json: { title } }),
    );
    return data.game;
  },
  async deleteGame(id: string): Promise<void> {
    await unwrap<{ ok: boolean }>(rpc.api.games[":id"].$delete({ param: { id } }));
  },
  async listChessComProfiles(): Promise<{ profiles: ChessComProfile[]; hasMain: boolean }> {
    return unwrap(rpc.api.chesscom.profiles.$get());
  },
  async syncChessCom(username: string): Promise<{
    profile: ChessComProfile;
    newlySynced: number;
    isNewProfile: boolean;
    needsMainPrompt: boolean;
    games: ChessComGameItem[];
    total: number;
  }> {
    return unwrap(rpc.api.chesscom.sync.$post({ json: { username } }));
  },
  async setMainChessComProfile(username: string): Promise<{ profile: ChessComProfile }> {
    return unwrap(
      rpc.api.chesscom.profiles[":username"]["set-main"].$post({ param: { username } }),
    );
  },
  async deleteChessComProfile(username: string): Promise<void> {
    await unwrap(rpc.api.chesscom.profiles[":username"].$delete({ param: { username } }));
  },
  async listChessComGames(
    username: string,
    opts: { limit?: number; offset?: number; timeClass?: string } = {},
  ): Promise<{ games: ChessComGameItem[]; total: number }> {
    const tc =
      opts.timeClass === "rapid" ||
      opts.timeClass === "blitz" ||
      opts.timeClass === "bullet" ||
      opts.timeClass === "daily"
        ? opts.timeClass
        : undefined;
    return unwrap(
      rpc.api.chesscom.games.$get({
        query: {
          username,
          limit: opts.limit ? String(opts.limit) : undefined,
          offset: opts.offset ? String(opts.offset) : undefined,
          timeClass: tc,
        },
      }),
    );
  },
  async getChessComGamePgn(
    username: string,
    gameId: string,
  ): Promise<{
    gameId: string;
    url: string;
    white: string;
    black: string;
    result: string;
    pgn: string;
  }> {
    const data = await unwrap<{
      game: {
        gameId: string;
        url: string;
        white: string;
        black: string;
        result: string;
        pgn: string;
      };
    }>(rpc.api.chesscom.game.$get({ query: { username, gameId } }));
    return data.game;
  },
  async getOpeningProgress(): Promise<OpeningProgressItem[]> {
    const data = await unwrap<{ progress: OpeningProgressItem[] }>(
      rpc.api.openings.progress.$get(),
    );
    return data.progress;
  },
  async recordOpeningAttempt(payload: {
    openingKey: string;
    eco?: string | null;
    name: string;
    correct: boolean;
    mastered?: boolean;
  }): Promise<void> {
    await unwrap(rpc.api.openings.progress.$post({ json: payload }));
  },
  async getPersonalExplorer(
    opts: { username?: string; side?: "all" | "w" | "b"; moves?: string[] } = {},
  ): Promise<PersonalExplorerResponse> {
    return unwrap(
      rpc.api.chesscom.explorer.$get({
        query: {
          username: opts.username,
          side: opts.side,
          moves: opts.moves?.length ? opts.moves.join(",") : undefined,
        },
      }),
    );
  },
  async listDrills(): Promise<DrillsResponse> {
    return unwrap(rpc.api.drills.$get());
  },
  async harvestDrills(payload: HarvestDrillPayload): Promise<{ added: number }> {
    return unwrap(rpc.api.drills.harvest.$post({ json: payload }));
  },
  async recordDrillAttempt(id: string, correct: boolean): Promise<{ drill: BlunderDrillItem }> {
    return unwrap(rpc.api.drills[":id"].attempt.$post({ param: { id }, json: { correct } }));
  },
  async deleteDrill(id: string): Promise<void> {
    await unwrap(rpc.api.drills[":id"].$delete({ param: { id } }));
  },
  async getGamesBatch(
    username?: string,
    limit = 100,
  ): Promise<{ username: string | null; games: BatchGameItem[] }> {
    return unwrap(
      rpc.api.chesscom["games-batch"].$get({
        query: { username, limit: String(limit) },
      }),
    );
  },
  async getWeaknessScan(username?: string): Promise<WeaknessScanState> {
    return unwrap(rpc.api["weakness-scan"].$get({ query: { username } }));
  },
  async saveWeaknessScan(payload: {
    username: string;
    targetCount: number;
    scannedIds: string[];
    report: WeaknessReport;
  }): Promise<void> {
    await unwrap(rpc.api["weakness-scan"].$post({ json: payload }));
  },
  async resetWeaknessScan(username: string): Promise<void> {
    await unwrap(rpc.api["weakness-scan"].$delete({ query: { username } }));
  },
};
