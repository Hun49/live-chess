import crypto from 'node:crypto';
import { sqlite } from './db';

const USER_AGENT = 'LiveChess/1.0 (local personal chess studio)';
const HEAD_GAME_TARGET = 100;
const BACKFILL_DELAY_MS = 2000;
const AUTO_SYNC_MS = 24 * 60 * 60 * 1000;
const ARCHIVE_PREFIX = 'https://api.chess.com/pub/player/';
const USERNAME_RE = /^[a-zA-Z0-9_-]{2,32}$/;

const DRAW_RESULTS = new Set([
  'agreed',
  'repetition',
  'stalemate',
  'insufficient',
  '50move',
  'timevsinsufficient',
  'draw',
]);

export interface ChessComProfileRow {
  user_id: string;
  username: string;
  display_name: string;
  is_main: number;
  avatar_url: string | null;
  rating_rapid: number | null;
  rating_blitz: number | null;
  rating_bullet: number | null;
  last_synced_at: number | null;
  backfill_done: number;
  backfill_cursor: number;
  archives_json: string | null;
}

export interface ChessComProfileDTO {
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

const activeBackfills = new Set<string>();
const activeHeadSyncs = new Set<string>();

function keyOf(userId: string, username: string) {
  return `${userId}:${username}`;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function normalizeUsername(raw: string): string | null {
  const trimmed = raw.trim();
  if (!USERNAME_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

function currentUtcMonthPath(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `/${y}/${m}`;
}

function gameIdFromUrl(url: string): string {
  const clean = url.split('?')[0].replace(/\/+$/, '');
  const seg = clean.split('/').pop() || '';
  if (/^[a-zA-Z0-9_-]{4,40}$/.test(seg)) return seg;
  return crypto.createHash('sha256').update(url).digest('hex').slice(0, 16);
}

function deriveResult(whiteRes?: string, blackRes?: string): string {
  if (whiteRes === 'win') return '1-0';
  if (blackRes === 'win') return '0-1';
  if ((whiteRes && DRAW_RESULTS.has(whiteRes)) || (blackRes && DRAW_RESULTS.has(blackRes))) return '1/2-1/2';
  return '*';
}

async function fetchJson(url: string, retries = 1): Promise<any> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 429 && retries > 0) {
    await sleep(15_000);
    return fetchJson(url, retries - 1);
  }
  if (res.status === 404) {
    const err = new Error('Chess.com user not found');
    (err as any).status = 404;
    throw err;
  }
  if (!res.ok) {
    throw new Error(`Chess.com API error (${res.status})`);
  }
  return res.json();
}

const getProfileStmt = sqlite.prepare('SELECT * FROM chesscom_profiles WHERE user_id = ? AND username = ?');
const listProfilesStmt = sqlite.prepare('SELECT * FROM chesscom_profiles WHERE user_id = ? ORDER BY is_main DESC, last_synced_at DESC');
const countGamesStmt = sqlite.prepare('SELECT COUNT(*) AS cnt FROM chesscom_games WHERE user_id = ? AND username = ?');
const upsertProfileStmt = sqlite.prepare(`
  INSERT INTO chesscom_profiles (user_id, username, display_name, is_main, avatar_url, rating_rapid, rating_blitz, rating_bullet, last_synced_at, backfill_done, backfill_cursor, archives_json)
  VALUES (?, ?, ?, COALESCE((SELECT is_main FROM chesscom_profiles WHERE user_id = ? AND username = ?), 0), ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(user_id, username) DO UPDATE SET
    display_name = excluded.display_name,
    avatar_url = excluded.avatar_url,
    rating_rapid = excluded.rating_rapid,
    rating_blitz = excluded.rating_blitz,
    rating_bullet = excluded.rating_bullet,
    last_synced_at = excluded.last_synced_at,
    backfill_done = excluded.backfill_done,
    backfill_cursor = excluded.backfill_cursor,
    archives_json = excluded.archives_json
`);
const hasArchiveStmt = sqlite.prepare('SELECT 1 FROM chesscom_archives WHERE user_id = ? AND username = ? AND archive_url = ?');
const markArchiveStmt = sqlite.prepare(`
  INSERT OR REPLACE INTO chesscom_archives (user_id, username, archive_url, fetched_at) VALUES (?, ?, ?, ?)
`);
const upsertGameStmt = sqlite.prepare(`
  INSERT OR REPLACE INTO chesscom_games (
    user_id, username, game_id, url, end_time, time_class, time_control, rated,
    white_username, white_rating, white_result, black_username, black_rating, black_result, result, pgn
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const updateBackfillStmt = sqlite.prepare(
  'UPDATE chesscom_profiles SET backfill_cursor = ?, backfill_done = ? WHERE user_id = ? AND username = ?',
);
const setMainStmt = sqlite.prepare('UPDATE chesscom_profiles SET is_main = ? WHERE user_id = ? AND username = ?');
const clearMainStmt = sqlite.prepare('UPDATE chesscom_profiles SET is_main = 0 WHERE user_id = ?');
const deleteProfileGamesStmt = sqlite.prepare('DELETE FROM chesscom_games WHERE user_id = ? AND username = ?');
const deleteProfileArchivesStmt = sqlite.prepare('DELETE FROM chesscom_archives WHERE user_id = ? AND username = ?');
const deleteProfileStmt = sqlite.prepare('DELETE FROM chesscom_profiles WHERE user_id = ? AND username = ?');

function toDTO(row: ChessComProfileRow): ChessComProfileDTO {
  let totalArchives = 0;
  try {
    const arr = row.archives_json ? JSON.parse(row.archives_json) : [];
    totalArchives = Array.isArray(arr) ? arr.length : 0;
  } catch {
    totalArchives = 0;
  }
  const cnt = (countGamesStmt.get(row.user_id, row.username) as { cnt: number } | undefined)?.cnt ?? 0;
  const key = keyOf(row.user_id, row.username);
  return {
    username: row.username,
    displayName: row.display_name,
    isMain: row.is_main === 1,
    avatarUrl: row.avatar_url,
    ratings: { rapid: row.rating_rapid, blitz: row.rating_blitz, bullet: row.rating_bullet },
    lastSyncedAt: row.last_synced_at,
    backfillDone: row.backfill_done === 1,
    backfillCursor: row.backfill_cursor,
    totalArchives,
    gameCount: cnt,
    isSyncing: activeHeadSyncs.has(key) || activeBackfills.has(key),
  };
}

function insertArchiveGames(userId: string, username: string, games: any[]): number {
  let inserted = 0;
  const tx = sqlite.transaction((rows: any[]) => {
    for (const g of rows) {
      if (!g || typeof g.pgn !== 'string' || !g.pgn.trim()) continue;
      if (g.rules && g.rules !== 'chess') continue;
      const url = typeof g.url === 'string' ? g.url : '';
      if (!url) continue;
      const gameId = gameIdFromUrl(url);
      const endTimeMs = typeof g.end_time === 'number' ? g.end_time * 1000 : Date.now();
      const white = g.white ?? {};
      const black = g.black ?? {};
      upsertGameStmt.run(
        userId,
        username,
        gameId,
        url,
        endTimeMs,
        typeof g.time_class === 'string' ? g.time_class : null,
        typeof g.time_control === 'string' ? g.time_control : null,
        g.rated ? 1 : 0,
        typeof white.username === 'string' ? white.username : 'White',
        typeof white.rating === 'number' ? white.rating : null,
        typeof white.result === 'string' ? white.result : null,
        typeof black.username === 'string' ? black.username : 'Black',
        typeof black.rating === 'number' ? black.rating : null,
        typeof black.result === 'string' ? black.result : null,
        deriveResult(white.result, black.result),
        g.pgn,
      );
      inserted++;
    }
  });
  tx(games);
  return inserted;
}

export function listProfiles(userId: string): { profiles: ChessComProfileDTO[]; hasMain: boolean } {
  const rows = listProfilesStmt.all(userId) as ChessComProfileRow[];
  const profiles = rows.map(toDTO);
  return { profiles, hasMain: profiles.some((p) => p.isMain) };
}

export function setMainProfile(userId: string, rawUsername: string): ChessComProfileDTO | null {
  const username = normalizeUsername(rawUsername);
  if (!username) return null;
  const row = getProfileStmt.get(userId, username) as ChessComProfileRow | undefined;
  if (!row) return null;

  const tx = sqlite.transaction(() => {
    clearMainStmt.run(userId);
    setMainStmt.run(1, userId, username);
    // Migrate the Live Chess account display name to the Chess.com username
    sqlite.prepare('UPDATE user SET name = ? WHERE id = ?').run(row.display_name, userId);
  });
  tx();

  const updated = getProfileStmt.get(userId, username) as ChessComProfileRow;
  return toDTO(updated);
}

export function deleteProfile(userId: string, rawUsername: string): boolean {
  const username = normalizeUsername(rawUsername);
  if (!username) return false;
  const tx = sqlite.transaction(() => {
    deleteProfileGamesStmt.run(userId, username);
    deleteProfileArchivesStmt.run(userId, username);
    deleteProfileStmt.run(userId, username);
  });
  tx();
  return true;
}

export async function syncProfileHead(userId: string, rawUsername: string): Promise<{ profile: ChessComProfileDTO; newlySynced: number; isNewProfile: boolean }> {
  const username = normalizeUsername(rawUsername);
  if (!username) throw Object.assign(new Error('Enter a valid Chess.com username (letters, numbers, _ or -).'), { status: 400 });

  const key = keyOf(userId, username);
  if (activeHeadSyncs.has(key)) {
    const existing = getProfileStmt.get(userId, username) as ChessComProfileRow | undefined;
    if (existing) return { profile: toDTO(existing), newlySynced: 0, isNewProfile: false };
  }

  activeHeadSyncs.add(key);
  try {
    const existing = getProfileStmt.get(userId, username) as ChessComProfileRow | undefined;
    const isNewProfile = !existing;

    const player = await fetchJson(`${ARCHIVE_PREFIX}${encodeURIComponent(username)}`);
    const displayName: string = typeof player?.username === 'string' && player.username ? player.username : rawUsername.trim();
    const avatarUrl: string | null = typeof player?.avatar === 'string' ? player.avatar : null;

    let ratingRapid: number | null = null;
    let ratingBlitz: number | null = null;
    let ratingBullet: number | null = null;
    try {
      const stats = await fetchJson(`${ARCHIVE_PREFIX}${encodeURIComponent(username)}/stats`);
      ratingRapid = typeof stats?.chess_rapid?.last?.rating === 'number' ? stats.chess_rapid.last.rating : null;
      ratingBlitz = typeof stats?.chess_blitz?.last?.rating === 'number' ? stats.chess_blitz.last.rating : null;
      ratingBullet = typeof stats?.chess_bullet?.last?.rating === 'number' ? stats.chess_bullet.last.rating : null;
    } catch {
      /* stats are optional */
    }

    const archivesData = await fetchJson(`${ARCHIVE_PREFIX}${encodeURIComponent(username)}/games/archives`);
    const rawArchives: string[] = Array.isArray(archivesData?.archives)
      ? archivesData.archives.filter((u: unknown) => typeof u === 'string' && u.startsWith(ARCHIVE_PREFIX))
      : [];
    // Newest first
    const archives = [...rawArchives].reverse();
    const curMonth = currentUtcMonthPath();

    let fetchedGames = 0;
    let nextCursor = 0;
    for (let i = 0; i < archives.length; i++) {
      const url = archives[i];
      const isCurrent = url.endsWith(curMonth);
      // Skip already-cached completed past months on re-sync once we've already fetched head games
      if (!isCurrent && !isNewProfile && i > 0 && hasArchiveStmt.get(userId, username, url)) {
        nextCursor = i + 1;
        if (fetchedGames >= HEAD_GAME_TARGET) break;
        continue;
      }
      if (i > 0) await sleep(350);
      try {
        const data = await fetchJson(url);
        const list = Array.isArray(data?.games) ? data.games : [];
        fetchedGames += insertArchiveGames(userId, username, list);
        if (!isCurrent) markArchiveStmt.run(userId, username, url, Date.now());
      } catch {
        /* stop head scan early if a single archive fails */
        nextCursor = i;
        break;
      }
      nextCursor = i + 1;
      if (fetchedGames >= HEAD_GAME_TARGET) break;
    }

    // Preserve deeper backfill progress if we already walked further back before
    const effectiveCursor = existing ? Math.max(existing.backfill_cursor, nextCursor) : nextCursor;
    const backfillDone = effectiveCursor >= archives.length ? 1 : 0;

    upsertProfileStmt.run(
      userId,
      username,
      displayName,
      userId,
      username,
      avatarUrl,
      ratingRapid,
      ratingBlitz,
      ratingBullet,
      Date.now(),
      backfillDone,
      effectiveCursor,
      JSON.stringify(archives),
    );

    const updated = getProfileStmt.get(userId, username) as ChessComProfileRow;
    if (!backfillDone) {
      scheduleBackfill(userId, username);
    }
    return { profile: toDTO(updated), newlySynced: fetchedGames, isNewProfile };
  } finally {
    activeHeadSyncs.delete(key);
  }
}

export function scheduleBackfill(userId: string, username: string) {
  const key = keyOf(userId, username);
  if (activeBackfills.has(key)) return;
  activeBackfills.add(key);

  void (async () => {
    try {
      const curMonth = currentUtcMonthPath();
      while (true) {
        const row = getProfileStmt.get(userId, username) as ChessComProfileRow | undefined;
        if (!row || row.backfill_done === 1) break;
        let archives: string[] = [];
        try {
          const parsed = row.archives_json ? JSON.parse(row.archives_json) : [];
          archives = Array.isArray(parsed) ? parsed : [];
        } catch {
          archives = [];
        }
        const idx = row.backfill_cursor;
        if (idx >= archives.length) {
          updateBackfillStmt.run(archives.length, 1, userId, username);
          break;
        }
        const url = archives[idx];
        const isCurrent = url.endsWith(curMonth);
        if (!isCurrent && hasArchiveStmt.get(userId, username, url)) {
          updateBackfillStmt.run(idx + 1, idx + 1 >= archives.length ? 1 : 0, userId, username);
          continue;
        }
        await sleep(BACKFILL_DELAY_MS);
        // Re-check profile wasn't deleted during sleep
        if (!getProfileStmt.get(userId, username)) break;
        try {
          const data = await fetchJson(url);
          const list = Array.isArray(data?.games) ? data.games : [];
          insertArchiveGames(userId, username, list);
          if (!isCurrent) markArchiveStmt.run(userId, username, url, Date.now());
          updateBackfillStmt.run(idx + 1, idx + 1 >= archives.length ? 1 : 0, userId, username);
        } catch {
          // Pause backfill gently on errors/rate-limits; next sync or restart resumes from cursor
          break;
        }
      }
    } finally {
      activeBackfills.delete(key);
    }
  })();
}

export function listSyncedGames(userId: string, rawUsername: string, opts: { limit?: number; offset?: number; timeClass?: string } = {}) {
  const username = normalizeUsername(rawUsername);
  if (!username) return { games: [], total: 0 };
  const limit = Math.max(1, Math.min(200, opts.limit ?? 100));
  const offset = Math.max(0, opts.offset ?? 0);
  const tc = opts.timeClass && ['rapid', 'blitz', 'bullet', 'daily'].includes(opts.timeClass) ? opts.timeClass : null;

  const where = tc ? 'WHERE user_id = ? AND username = ? AND time_class = ?' : 'WHERE user_id = ? AND username = ?';
  const args = tc ? [userId, username, tc] : [userId, username];

  const rows = sqlite
    .prepare(
      `SELECT game_id, url, end_time, time_class, time_control, rated, white_username, white_rating, white_result, black_username, black_rating, black_result, result
       FROM chesscom_games ${where} ORDER BY end_time DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, limit, offset) as any[];
  const totalRow = sqlite.prepare(`SELECT COUNT(*) AS cnt FROM chesscom_games ${where}`).get(...args) as { cnt: number };

  return {
    total: totalRow?.cnt ?? 0,
    games: rows.map((r) => ({
      gameId: r.game_id,
      url: r.url,
      endTime: r.end_time,
      timeClass: r.time_class,
      timeControl: r.time_control,
      rated: r.rated === 1,
      white: { username: r.white_username, rating: r.white_rating, result: r.white_result },
      black: { username: r.black_username, rating: r.black_rating, result: r.black_result },
      result: r.result,
    })),
  };
}

export function getSyncedGamePgn(userId: string, rawUsername: string, gameId: string) {
  const username = normalizeUsername(rawUsername);
  if (!username) return null;
  const row = sqlite
    .prepare(
      'SELECT game_id, url, end_time, white_username, black_username, result, pgn FROM chesscom_games WHERE user_id = ? AND username = ? AND game_id = ?',
    )
    .get(userId, username, gameId) as any;
  if (!row) return null;
  return {
    gameId: row.game_id,
    url: row.url,
    endTime: row.end_time,
    white: row.white_username,
    black: row.black_username,
    result: row.result,
    pgn: row.pgn,
  };
}

export function getRecentGamesBatch(userId: string, rawUsername: string, limit = 100) {
  const username = normalizeUsername(rawUsername);
  if (!username) return { username: null, games: [] };
  const cap = Math.max(1, Math.min(100, limit));
  const rows = sqlite
    .prepare(
      `SELECT game_id, end_time, time_class, white_username, white_rating, black_username, black_rating, result, pgn
       FROM chesscom_games WHERE user_id = ? AND username = ? ORDER BY end_time DESC LIMIT ?`,
    )
    .all(userId, username, cap) as any[];
  return {
    username,
    games: rows.map((r) => ({
      gameId: r.game_id as string,
      endTime: r.end_time as number,
      timeClass: (r.time_class as string | null) ?? null,
      white: String(r.white_username ?? 'White'),
      whiteRating: (r.white_rating as number | null) ?? null,
      black: String(r.black_username ?? 'Black'),
      blackRating: (r.black_rating as number | null) ?? null,
      result: String(r.result ?? '*'),
      userColor: String(r.white_username ?? '').toLowerCase() === username ? ('w' as const) : ('b' as const),
      pgn: String(r.pgn ?? ''),
    })),
  };
}

// ---- Personal Opening Explorer & Leak Radar (cached in memory per profile sync) ----
interface ExplorerGame {
  gameId: string;
  userColor: 'w' | 'b';
  outcome: 'win' | 'draw' | 'loss';
  oppRating: number | null;
  oppName: string;
  endTime: number;
  moves: string[];
}

const explorerCache = new Map<string, { sig: string; games: ExplorerGame[] }>();

function extractSanMovesFast(pgn: string, maxPlies = 16): string[] {
  // Strip headers, {...} comments (incl. %clk), NAGs ($1), and variations (...)
  const body = pgn
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\$\d+/g, ' ');
  const tokens = body.split(/\s+/);
  const moves: string[] = [];
  for (const tok of tokens) {
    if (!tok) continue;
    if (/^\d+\.+/.test(tok)) continue;
    if (tok === '1-0' || tok === '0-1' || tok === '1/2-1/2' || tok === '*') break;
    // Accept standard SAN tokens (K/Q/R/B/N/file/O-O)
    if (/^([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?[+#]?|O-O(-O)?[+#]?)$/.test(tok)) {
      moves.push(tok);
      if (moves.length >= maxPlies) break;
    }
  }
  return moves;
}

function getExplorerGames(userId: string, username: string): ExplorerGame[] {
  const meta = sqlite
    .prepare('SELECT COUNT(*) AS cnt, MAX(end_time) AS latest FROM chesscom_games WHERE user_id = ? AND username = ?')
    .get(userId, username) as { cnt: number; latest: number | null };
  const sig = `${meta.cnt}:${meta.latest ?? 0}`;
  const key = keyOf(userId, username);
  const cached = explorerCache.get(key);
  if (cached && cached.sig === sig) return cached.games;

  const rows = sqlite
    .prepare(
      'SELECT game_id, end_time, white_username, white_rating, black_username, black_rating, result, pgn FROM chesscom_games WHERE user_id = ? AND username = ? ORDER BY end_time DESC LIMIT 400',
    )
    .all(userId, username) as any[];

  const parsed: ExplorerGame[] = [];
  for (const r of rows) {
    const isWhite = String(r.white_username ?? '').toLowerCase() === username;
    const userColor: 'w' | 'b' = isWhite ? 'w' : 'b';
    const outcome: 'win' | 'draw' | 'loss' =
      r.result === '1/2-1/2' ? 'draw' : (isWhite && r.result === '1-0') || (!isWhite && r.result === '0-1') ? 'win' : 'loss';
    if (r.result === '*') continue;
    const moves = extractSanMovesFast(r.pgn ?? '', 16);
    if (!moves.length) continue;
    parsed.push({
      gameId: r.game_id,
      userColor,
      outcome,
      oppRating: isWhite ? r.black_rating : r.white_rating,
      oppName: String((isWhite ? r.black_username : r.white_username) ?? 'Opponent'),
      endTime: r.end_time,
      moves,
    });
  }
  explorerCache.set(key, { sig, games: parsed });
  return parsed;
}

export function getPersonalOpeningExplorer(
  userId: string,
  rawUsername: string,
  opts: { side?: string; moves?: string[] } = {},
) {
  const username = normalizeUsername(rawUsername);
  if (!username) {
    return { username: null, totalGames: 0, wins: 0, draws: 0, losses: 0, avgOppRating: null, moves: [], leaks: [], sampleGames: [] };
  }
  const side = opts.side === 'w' || opts.side === 'b' ? opts.side : 'all';
  const prefix = (opts.moves ?? []).filter(Boolean).slice(0, 14);
  const all = getExplorerGames(userId, username).filter((g) => (side === 'all' ? true : g.userColor === side));

  const matching: ExplorerGame[] = [];
  const nextMap = new Map<string, { san: string; games: number; wins: number; draws: number; losses: number; oppSum: number; oppCnt: number }>();

  for (const g of all) {
    if (g.moves.length < prefix.length) continue;
    let ok = true;
    for (let i = 0; i < prefix.length; i++) {
      if (g.moves[i] !== prefix[i]) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    matching.push(g);
    const nextSan = g.moves[prefix.length];
    if (nextSan) {
      let entry = nextMap.get(nextSan);
      if (!entry) {
        entry = { san: nextSan, games: 0, wins: 0, draws: 0, losses: 0, oppSum: 0, oppCnt: 0 };
        nextMap.set(nextSan, entry);
      }
      entry.games++;
      if (g.outcome === 'win') entry.wins++;
      else if (g.outcome === 'draw') entry.draws++;
      else entry.losses++;
      if (typeof g.oppRating === 'number') {
        entry.oppSum += g.oppRating;
        entry.oppCnt++;
      }
    }
  }

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let oppSum = 0;
  let oppCnt = 0;
  for (const g of matching) {
    if (g.outcome === 'win') wins++;
    else if (g.outcome === 'draw') draws++;
    else losses++;
    if (typeof g.oppRating === 'number') {
      oppSum += g.oppRating;
      oppCnt++;
    }
  }

  const moves = [...nextMap.values()]
    .sort((a, b) => b.games - a.games)
    .slice(0, 16)
    .map((m) => ({
      san: m.san,
      games: m.games,
      wins: m.wins,
      draws: m.draws,
      losses: m.losses,
      winPct: Math.round((m.wins / m.games) * 100),
      drawPct: Math.round((m.draws / m.games) * 100),
      lossPct: Math.round((m.losses / m.games) * 100),
      avgOppRating: m.oppCnt ? Math.round(m.oppSum / m.oppCnt) : null,
    }));

  // Detect recurring opening leaks at plies 4, 6, 8 where loss rate >= 55% over >= 2 games
  const leakBuckets = new Map<string, { moves: string[]; side: 'w' | 'b'; games: number; wins: number; draws: number; losses: number; sampleGameId: string }>();
  for (const g of all) {
    for (const depth of [4, 6]) {
      if (g.moves.length < depth) continue;
      const line = g.moves.slice(0, depth);
      const lk = `${g.userColor}:${line.join(' ')}`;
      let b = leakBuckets.get(lk);
      if (!b) {
        b = { moves: line, side: g.userColor, games: 0, wins: 0, draws: 0, losses: 0, sampleGameId: g.gameId };
        leakBuckets.set(lk, b);
      }
      b.games++;
      if (g.outcome === 'win') b.wins++;
      else if (g.outcome === 'draw') b.draws++;
      else b.losses++;
      if (g.outcome === 'loss') b.sampleGameId = g.gameId;
    }
  }
  const leaks = [...leakBuckets.values()]
    .filter((b) => b.games >= 2 && b.losses / b.games >= 0.55)
    .sort((a, b) => b.losses - a.losses || b.games - a.games)
    .slice(0, 6)
    .map((b) => ({
      moves: b.moves,
      sanLine: b.moves.reduce((acc, s, i) => (i % 2 === 0 ? `${acc}${acc ? ' ' : ''}${i / 2 + 1}. ${s}` : `${acc} ${s}`), ''),
      side: b.side,
      games: b.games,
      wins: b.wins,
      draws: b.draws,
      losses: b.losses,
      lossPct: Math.round((b.losses / b.games) * 100),
      sampleGameId: b.sampleGameId,
    }));

  const sampleGames = matching.slice(0, 8).map((g) => ({
    gameId: g.gameId,
    oppName: g.oppName,
    oppRating: g.oppRating,
    userColor: g.userColor,
    outcome: g.outcome,
    endTime: g.endTime,
  }));

  return {
    username,
    scannedGames: all.length,
    totalGames: matching.length,
    wins,
    draws,
    losses,
    avgOppRating: oppCnt ? Math.round(oppSum / oppCnt) : null,
    moves,
    leaks,
    sampleGames,
  };
}

export function startChessComScheduler() {
  const runTick = async () => {
    const now = Date.now();
    const due = sqlite
      .prepare('SELECT user_id, username FROM chesscom_profiles WHERE is_main = 1 AND (last_synced_at IS NULL OR last_synced_at < ?)')
      .all(now - AUTO_SYNC_MS) as Array<{ user_id: string; username: string }>;
    for (const row of due) {
      try {
        await syncProfileHead(row.user_id, row.username);
      } catch {
        /* try again on next tick */
      }
      await sleep(1000);
    }

    const pending = sqlite
      .prepare('SELECT user_id, username FROM chesscom_profiles WHERE backfill_done = 0')
      .all() as Array<{ user_id: string; username: string }>;
    for (const row of pending) {
      scheduleBackfill(row.user_id, row.username);
    }
  };

  setTimeout(() => void runTick(), 5000);
  setInterval(() => void runTick(), 30 * 60 * 1000);
}
