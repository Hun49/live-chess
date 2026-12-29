import type { GameSummary } from '@/engine/analysis';

export interface GameListItem {
  id: string;
  type: 'training' | 'analysis';
  title: string;
  result: string | null;
  userColor: 'w' | 'b' | null;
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
  type: 'training' | 'analysis';
  title: string;
  pgn: string;
  result?: string;
  userColor?: 'w' | 'b' | null;
  bandId?: string | null;
  bandLabel?: string | null;
  summary?: Partial<GameSummary> | null;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `Request failed (${res.status})`);
  }
  return data as T;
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

export interface CoachAvatars {
  front: string | null;
  left: string | null;
  right: string | null;
}

export type DrillCategory = 'hanging' | 'tactics' | 'opening' | 'endgame' | 'time';

export interface BlunderDrillItem {
  id: string;
  gameId: string | null;
  source: 'analysis' | 'training' | 'chesscom';
  title: string;
  ply: number;
  fenBefore: string;
  playedSan: string;
  playedUci: string;
  bestSan: string;
  bestUci: string;
  color: 'w' | 'b';
  classification: 'blunder' | 'miss' | 'mistake';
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
  userColor: 'w' | 'b';
  pgn: string;
}

export interface DrillsResponse {
  drills: BlunderDrillItem[];
  stats: { total: number; due: number; mastered: number; accuracy: number | null };
}

export interface HarvestDrillPayload {
  gameId?: string | null;
  source: 'analysis' | 'training' | 'chesscom';
  title: string;
  openingName?: string | null;
  items: Array<{
    ply: number;
    fenBefore: string;
    playedSan: string;
    playedUci: string;
    bestSan: string;
    bestUci: string;
    color: 'w' | 'b';
    classification: 'blunder' | 'miss' | 'mistake';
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
    side: 'w' | 'b';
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
    userColor: 'w' | 'b';
    outcome: 'win' | 'draw' | 'loss';
    endTime: number;
  }>;
}

export const api = {
  async listGames(): Promise<GameListItem[]> {
    const data = await request<{ games: GameListItem[] }>('/api/games');
    return data.games;
  },
  async getGame(id: string): Promise<SavedGame> {
    const data = await request<{ game: SavedGame }>(`/api/games/${encodeURIComponent(id)}`);
    return data.game;
  },
  async createGame(payload: CreateGamePayload): Promise<SavedGame> {
    const data = await request<{ game: SavedGame }>('/api/games', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return data.game;
  },
  async renameGame(id: string, title: string): Promise<SavedGame> {
    const data = await request<{ game: SavedGame }>(`/api/games/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    return data.game;
  },
  async deleteGame(id: string): Promise<void> {
    await request<{ ok: boolean }>(`/api/games/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  // Chess.com sync
  async listChessComProfiles(): Promise<{ profiles: ChessComProfile[]; hasMain: boolean }> {
    return request('/api/chesscom/profiles');
  },
  async syncChessCom(username: string): Promise<{
    profile: ChessComProfile;
    newlySynced: number;
    isNewProfile: boolean;
    needsMainPrompt: boolean;
    games: ChessComGameItem[];
    total: number;
  }> {
    return request('/api/chesscom/sync', { method: 'POST', body: JSON.stringify({ username }) });
  },
  async setMainChessComProfile(username: string): Promise<{ profile: ChessComProfile }> {
    return request(`/api/chesscom/profiles/${encodeURIComponent(username)}/set-main`, { method: 'POST' });
  },
  async deleteChessComProfile(username: string): Promise<void> {
    await request(`/api/chesscom/profiles/${encodeURIComponent(username)}`, { method: 'DELETE' });
  },
  async listChessComGames(username: string, opts: { limit?: number; offset?: number; timeClass?: string } = {}): Promise<{ games: ChessComGameItem[]; total: number }> {
    const q = new URLSearchParams({ username });
    if (opts.limit) q.set('limit', String(opts.limit));
    if (opts.offset) q.set('offset', String(opts.offset));
    if (opts.timeClass) q.set('timeClass', opts.timeClass);
    return request(`/api/chesscom/games?${q.toString()}`);
  },
  async getChessComGamePgn(username: string, gameId: string): Promise<{ gameId: string; url: string; white: string; black: string; result: string; pgn: string }> {
    const q = new URLSearchParams({ username, gameId });
    const data = await request<{ game: { gameId: string; url: string; white: string; black: string; result: string; pgn: string } }>(`/api/chesscom/game?${q.toString()}`);
    return data.game;
  },
  // Openings mastery
  async getOpeningProgress(): Promise<OpeningProgressItem[]> {
    const data = await request<{ progress: OpeningProgressItem[] }>('/api/openings/progress');
    return data.progress;
  },
  async recordOpeningAttempt(payload: { openingKey: string; eco?: string | null; name: string; correct: boolean; mastered?: boolean }): Promise<void> {
    await request('/api/openings/progress', { method: 'POST', body: JSON.stringify(payload) });
  },
  // Coach 2D avatar angles
  async getCoachAvatars(): Promise<CoachAvatars> {
    const data = await request<{ angles: CoachAvatars }>('/api/coach/avatars');
    return data.angles;
  },
  async uploadCoachAvatar(angle: 'front' | 'left' | 'right', file: File): Promise<string> {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(`/api/coach/avatar/${angle}`, { method: 'POST', credentials: 'include', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || `Upload failed (${res.status})`);
    return data.url as string;
  },
  async deleteCoachAvatar(angle: 'front' | 'left' | 'right'): Promise<void> {
    await request(`/api/coach/avatar/${angle}`, { method: 'DELETE' });
  },
  // Personal Opening Explorer
  async getPersonalExplorer(opts: { username?: string; side?: 'all' | 'w' | 'b'; moves?: string[] } = {}): Promise<PersonalExplorerResponse> {
    const q = new URLSearchParams();
    if (opts.username) q.set('username', opts.username);
    if (opts.side) q.set('side', opts.side);
    if (opts.moves?.length) q.set('moves', opts.moves.join(','));
    return request(`/api/chesscom/explorer?${q.toString()}`);
  },
  // Personal Blunder Gym
  async listDrills(): Promise<DrillsResponse> {
    return request('/api/drills');
  },
  async harvestDrills(payload: HarvestDrillPayload): Promise<{ added: number }> {
    return request('/api/drills/harvest', { method: 'POST', body: JSON.stringify(payload) });
  },
  async recordDrillAttempt(id: string, correct: boolean): Promise<{ drill: BlunderDrillItem }> {
    return request(`/api/drills/${encodeURIComponent(id)}/attempt`, { method: 'POST', body: JSON.stringify({ correct }) });
  },
  async deleteDrill(id: string): Promise<void> {
    await request(`/api/drills/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  // Last 100 Games Weakness Scanner
  async getGamesBatch(username?: string, limit = 100): Promise<{ username: string | null; games: BatchGameItem[] }> {
    const q = new URLSearchParams({ limit: String(limit) });
    if (username) q.set('username', username);
    return request(`/api/chesscom/games-batch?${q.toString()}`);
  },
  async getWeaknessScan(username?: string): Promise<WeaknessScanState> {
    const q = username ? `?username=${encodeURIComponent(username)}` : '';
    return request(`/api/weakness-scan${q}`);
  },
  async saveWeaknessScan(payload: { username: string; targetCount: number; scannedIds: string[]; report: WeaknessReport }): Promise<void> {
    await request('/api/weakness-scan', { method: 'POST', body: JSON.stringify(payload) });
  },
  async resetWeaknessScan(username: string): Promise<void> {
    await request(`/api/weakness-scan?username=${encodeURIComponent(username)}`, { method: 'DELETE' });
  },
};
