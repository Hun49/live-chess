const USER_AGENT = 'LiveChess/1.0 (https://github.com/Hun49/live-chess)';
const HEAD_GAME_TARGET = 100;
const AUTO_SYNC_MS = 24 * 60 * 60 * 1000;
const ARCHIVE_PREFIX = 'https://api.chess.com/pub/player/';
const USERNAME_RE = /^[a-zA-Z0-9_-]{2,32}$/;

const DRAW_RESULTS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient', 'draw']);

export function normalizeUsername(raw: string): string | null {
  const trimmed = raw.trim();
  if (!USERNAME_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

function currentUtcMonthPath(): string {
  const now = new Date();
  return `/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

async function sha256Hex(str: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function gameIdFromUrl(url: string): Promise<string> {
  const clean = url.split('?')[0].replace(/\/+$/, '');
  const seg = clean.split('/').pop() || '';
  if (/^[a-zA-Z0-9_-]{4,40}$/.test(seg)) return seg;
  return (await sha256Hex(url)).slice(0, 16);
}

function deriveResult(whiteRes?: string, blackRes?: string): string {
  if (whiteRes === 'win') return '1-0';
  if (blackRes === 'win') return '0-1';
  if ((whiteRes && DRAW_RESULTS.has(whiteRes)) || (blackRes && DRAW_RESULTS.has(blackRes))) return '1/2-1/2';
  return '*';
}

async function fetchJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
  if (res.status === 404) throw Object.assign(new Error('Chess.com user not found'), { status: 404 });
  if (!res.ok) throw new Error(`Chess.com API error (${res.status})`);
  return res.json();
}

function extractSanMovesFast(pgn: string, maxPlies = 16): string[] {
  const body = pgn.replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\$\d+/g, ' ');
  const moves: string[] = [];
  for (const tok of body.split(/\s+/)) {
    if (!tok || /^\d+\.+/.test(tok)) continue;
    if (tok === '1-0' || tok === '0-1' || tok === '1/2-1/2' || tok === '*') break;
    if (/^([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?[+#]?|O-O(-O)?[+#]?)$/.test(tok)) {
      moves.push(tok);
      if (moves.length >= maxPlies) break;
    }
  }
  return moves;
}

async function insertArchiveGames(db: D1Database, userId: string, username: string, games: any[]): Promise<number> {
  const stmts: D1PreparedStatement[] = [];
  const upsert = db.prepare(`
    INSERT OR REPLACE INTO chesscom_games (
      user_id, username, game_id, url, end_time, time_class, time_control, rated,
      white_username, white_rating, white_result, black_username, black_rating, black_result, result, pgn
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const g of games) {
    if (!g || typeof g.pgn !== 'string' || !g.pgn.trim()) continue;
    if (g.rules && g.rules !== 'chess') continue;
    const url = typeof g.url === 'string' ? g.url : '';
    if (!url) continue;
    const gameId = await gameIdFromUrl(url);
    const white = g.white ?? {};
    const black = g.black ?? {};
    stmts.push(
      upsert.bind(
        userId,
        username,
        gameId,
        url,
        typeof g.end_time === 'number' ? g.end_time * 1000 : Date.now(),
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
      ),
    );
  }
  // D1 batch limit safe chunking (50 rows per batch)
  for (let i = 0; i < stmts.length; i += 50) {
    await db.batch(stmts.slice(i, i + 50));
  }
  return stmts.length;
}

async function toDTO(db: D1Database, row: any) {
  let totalArchives = 0;
  try {
    const arr = row.archives_json ? JSON.parse(row.archives_json) : [];
    totalArchives = Array.isArray(arr) ? arr.length : 0;
  } catch {
    totalArchives = 0;
  }
  const cnt = await db
    .prepare('SELECT COUNT(*) AS cnt FROM chesscom_games WHERE user_id = ? AND username = ?')
    .bind(row.user_id, row.username)
    .first<{ cnt: number }>();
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
    gameCount: cnt?.cnt ?? 0,
    isSyncing: false,
  };
}

export async function listProfilesD1(db: D1Database, userId: string) {
  const { results } = await db
    .prepare('SELECT * FROM chesscom_profiles WHERE user_id = ? ORDER BY is_main DESC, last_synced_at DESC')
    .bind(userId)
    .all();
  const profiles = await Promise.all((results ?? []).map((r) => toDTO(db, r)));
  return { profiles, hasMain: profiles.some((p) => p.isMain) };
}

export async function setMainProfileD1(db: D1Database, userId: string, rawUsername: string) {
  const username = normalizeUsername(rawUsername);
  if (!username) return null;
  const row = await db
    .prepare('SELECT * FROM chesscom_profiles WHERE user_id = ? AND username = ?')
    .bind(userId, username)
    .first<any>();
  if (!row) return null;
  await db.batch([
    db.prepare('UPDATE chesscom_profiles SET is_main = 0 WHERE user_id = ?').bind(userId),
    db.prepare('UPDATE chesscom_profiles SET is_main = 1 WHERE user_id = ? AND username = ?').bind(userId, username),
    db.prepare('UPDATE "user" SET name = ? WHERE id = ?').bind(row.display_name, userId),
  ]);
  const updated = await db
    .prepare('SELECT * FROM chesscom_profiles WHERE user_id = ? AND username = ?')
    .bind(userId, username)
    .first<any>();
  return toDTO(db, updated);
}

export async function deleteProfileD1(db: D1Database, userId: string, rawUsername: string) {
  const username = normalizeUsername(rawUsername);
  if (!username) return false;
  await db.batch([
    db.prepare('DELETE FROM chesscom_games WHERE user_id = ? AND username = ?').bind(userId, username),
    db.prepare('DELETE FROM chesscom_archives WHERE user_id = ? AND username = ?').bind(userId, username),
    db.prepare('DELETE FROM chesscom_profiles WHERE user_id = ? AND username = ?').bind(userId, username),
  ]);
  return true;
}

export async function syncProfileHeadD1(db: D1Database, userId: string, rawUsername: string) {
  const username = normalizeUsername(rawUsername);
  if (!username) throw Object.assign(new Error('Enter a valid Chess.com username.'), { status: 400 });

  const existing = await db
    .prepare('SELECT * FROM chesscom_profiles WHERE user_id = ? AND username = ?')
    .bind(userId, username)
    .first<any>();
  const isNewProfile = !existing;

  const player = await fetchJson(`${ARCHIVE_PREFIX}${encodeURIComponent(username)}`);
  const stats = await fetchJson(`${ARCHIVE_PREFIX}${encodeURIComponent(username)}/stats`).catch(() => ({}));
  const archData = await fetchJson(`${ARCHIVE_PREFIX}${encodeURIComponent(username)}/games/archives`);
  const archives: string[] = Array.isArray(archData?.archives) ? [...archData.archives].reverse() : [];
  const curMonth = currentUtcMonthPath();

  let cursor = 0;
  let newlySynced = 0;
  // Pull up to 2 recent months on initial sync to stay fast inside Worker subrequest limits
  const maxMonths = Math.min(archives.length, 3);
  while (cursor < maxMonths && newlySynced < HEAD_GAME_TARGET) {
    const url = archives[cursor];
    const isCurrent = url.endsWith(curMonth);
    if (!isCurrent) {
      const seen = await db
        .prepare('SELECT 1 FROM chesscom_archives WHERE user_id = ? AND username = ? AND archive_url = ?')
        .bind(userId, username, url)
        .first();
      if (seen) {
        cursor++;
        continue;
      }
    }
    const monthData = await fetchJson(url).catch(() => ({ games: [] }));
    const games = Array.isArray(monthData?.games) ? monthData.games : [];
    newlySynced += await insertArchiveGames(db, userId, username, games);
    await db
      .prepare('INSERT OR REPLACE INTO chesscom_archives (user_id, username, archive_url, fetched_at) VALUES (?, ?, ?, ?)')
      .bind(userId, username, url, Date.now())
      .run();
    cursor++;
  }

  const nextCursor = Math.max(existing?.backfill_cursor ?? 0, cursor);
  const backfillDone = nextCursor >= archives.length ? 1 : 0;
  await db
    .prepare(`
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
    `)
    .bind(
      userId,
      username,
      typeof player?.username === 'string' ? player.username : rawUsername.trim(),
      userId,
      username,
      typeof player?.avatar === 'string' ? player.avatar : null,
      typeof stats?.chess_rapid?.last?.rating === 'number' ? stats.chess_rapid.last.rating : null,
      typeof stats?.chess_blitz?.last?.rating === 'number' ? stats.chess_blitz.last.rating : null,
      typeof stats?.chess_bullet?.last?.rating === 'number' ? stats.chess_bullet.last.rating : null,
      Date.now(),
      backfillDone,
      nextCursor,
      JSON.stringify(archives),
    )
    .run();

  const updated = await db
    .prepare('SELECT * FROM chesscom_profiles WHERE user_id = ? AND username = ?')
    .bind(userId, username)
    .first<any>();
  return { profile: await toDTO(db, updated), newlySynced, isNewProfile };
}

export async function listSyncedGamesD1(
  db: D1Database,
  userId: string,
  rawUsername: string,
  opts: { limit?: number; offset?: number; timeClass?: string } = {},
) {
  const username = normalizeUsername(rawUsername);
  if (!username) return { games: [], total: 0 };
  const limit = Math.max(1, Math.min(200, opts.limit ?? 100));
  const offset = Math.max(0, opts.offset ?? 0);
  const tc = opts.timeClass && ['rapid', 'blitz', 'bullet', 'daily'].includes(opts.timeClass) ? opts.timeClass : null;
  const where = tc ? 'WHERE user_id = ? AND username = ? AND time_class = ?' : 'WHERE user_id = ? AND username = ?';
  const args = tc ? [userId, username, tc] : [userId, username];
  const { results } = await db
    .prepare(
      `SELECT game_id, url, end_time, time_class, time_control, rated, white_username, white_rating, white_result, black_username, black_rating, black_result, result
       FROM chesscom_games ${where} ORDER BY end_time DESC LIMIT ? OFFSET ?`,
    )
    .bind(...args, limit, offset)
    .all<any>();
  const totalRow = await db.prepare(`SELECT COUNT(*) AS cnt FROM chesscom_games ${where}`).bind(...args).first<{ cnt: number }>();
  return {
    total: totalRow?.cnt ?? 0,
    games: (results ?? []).map((r) => ({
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

export async function getSyncedGamePgnD1(db: D1Database, userId: string, rawUsername: string, gameId: string) {
  const username = normalizeUsername(rawUsername);
  if (!username) return null;
  const row = await db
    .prepare('SELECT game_id, url, end_time, white_username, black_username, result, pgn FROM chesscom_games WHERE user_id = ? AND username = ? AND game_id = ?')
    .bind(userId, username, gameId)
    .first<any>();
  if (!row) return null;
  return { gameId: row.game_id, url: row.url, endTime: row.end_time, white: row.white_username, black: row.black_username, result: row.result, pgn: row.pgn };
}

export async function getRecentGamesBatchD1(db: D1Database, userId: string, rawUsername: string, limit = 100) {
  const username = normalizeUsername(rawUsername);
  if (!username) return { username: null, games: [] };
  const cap = Math.max(1, Math.min(100, limit));
  const { results } = await db
    .prepare(
      `SELECT game_id, end_time, time_class, white_username, white_rating, black_username, black_rating, result, pgn
       FROM chesscom_games WHERE user_id = ? AND username = ? ORDER BY end_time DESC LIMIT ?`,
    )
    .bind(userId, username, cap)
    .all<any>();
  return {
    username,
    games: (results ?? []).map((r) => ({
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

export async function getPersonalExplorerD1(db: D1Database, userId: string, rawUsername: string, opts: { side?: string; moves?: string[] } = {}) {
  const username = normalizeUsername(rawUsername);
  if (!username) return { username: null, totalGames: 0, wins: 0, draws: 0, losses: 0, avgOppRating: null, moves: [], leaks: [], sampleGames: [] };
  const side = opts.side === 'w' || opts.side === 'b' ? opts.side : 'all';
  const prefix = (opts.moves ?? []).filter(Boolean).slice(0, 14);
  const { results } = await db
    .prepare(
      'SELECT game_id, end_time, white_username, white_rating, black_username, black_rating, result, pgn FROM chesscom_games WHERE user_id = ? AND username = ? ORDER BY end_time DESC LIMIT 300',
    )
    .bind(userId, username)
    .all<any>();

  const all: Array<{ gameId: string; userColor: 'w' | 'b'; outcome: 'win' | 'draw' | 'loss'; oppRating: number | null; oppName: string; endTime: number; moves: string[] }> = [];
  for (const r of results ?? []) {
    if (r.result === '*') continue;
    const isWhite = String(r.white_username ?? '').toLowerCase() === username;
    const userColor: 'w' | 'b' = isWhite ? 'w' : 'b';
    if (side !== 'all' && userColor !== side) continue;
    const moves = extractSanMovesFast(r.pgn ?? '', 16);
    if (!moves.length) continue;
    const outcome = r.result === '1/2-1/2' ? 'draw' : (isWhite && r.result === '1-0') || (!isWhite && r.result === '0-1') ? 'win' : 'loss';
    all.push({
      gameId: r.game_id,
      userColor,
      outcome,
      oppRating: isWhite ? r.black_rating : r.white_rating,
      oppName: String((isWhite ? r.black_username : r.white_username) ?? 'Opponent'),
      endTime: r.end_time,
      moves,
    });
  }

  const matching: typeof all = [];
  const nextMap = new Map<string, { san: string; games: number; wins: number; draws: number; losses: number; oppSum: number; oppCnt: number }>();
  for (const g of all) {
    if (g.moves.length < prefix.length || prefix.some((p, i) => g.moves[i] !== p)) continue;
    matching.push(g);
    const nextSan = g.moves[prefix.length];
    if (!nextSan) continue;
    let entry = nextMap.get(nextSan);
    if (!entry) {
      entry = { san: nextSan, games: 0, wins: 0, draws: 0, losses: 0, oppSum: 0, oppCnt: 0 };
      nextMap.set(nextSan, entry);
    }
    entry.games++;
    if (g.outcome === 'win') entry.wins++;
    else if (g.outcome === 'draw') entry.draws++;
    else entry.losses++;
    if (typeof g.oppRating === 'number') { entry.oppSum += g.oppRating; entry.oppCnt++; }
  }

  let wins = 0, draws = 0, losses = 0, oppSum = 0, oppCnt = 0;
  for (const g of matching) {
    if (g.outcome === 'win') wins++;
    else if (g.outcome === 'draw') draws++;
    else losses++;
    if (typeof g.oppRating === 'number') { oppSum += g.oppRating; oppCnt++; }
  }

  const leakBuckets = new Map<string, { moves: string[]; side: 'w' | 'b'; games: number; wins: number; draws: number; losses: number; sampleGameId: string }>();
  for (const g of all) {
    for (const depth of [4, 6]) {
      if (g.moves.length < depth) continue;
      const line = g.moves.slice(0, depth);
      const lk = `${g.userColor}:${line.join(' ')}`;
      let b = leakBuckets.get(lk);
      if (!b) { b = { moves: line, side: g.userColor, games: 0, wins: 0, draws: 0, losses: 0, sampleGameId: g.gameId }; leakBuckets.set(lk, b); }
      b.games++;
      if (g.outcome === 'win') b.wins++;
      else if (g.outcome === 'draw') b.draws++;
      else { b.losses++; b.sampleGameId = g.gameId; }
    }
  }

  return {
    username,
    scannedGames: all.length,
    totalGames: matching.length,
    wins,
    draws,
    losses,
    avgOppRating: oppCnt ? Math.round(oppSum / oppCnt) : null,
    moves: [...nextMap.values()]
      .sort((a, b) => b.games - a.games)
      .slice(0, 16)
      .map((m) => ({
        san: m.san, games: m.games, wins: m.wins, draws: m.draws, losses: m.losses,
        winPct: Math.round((m.wins / m.games) * 100),
        drawPct: Math.round((m.draws / m.games) * 100),
        lossPct: Math.round((m.losses / m.games) * 100),
        avgOppRating: m.oppCnt ? Math.round(m.oppSum / m.oppCnt) : null,
      })),
    leaks: [...leakBuckets.values()]
      .filter((b) => b.games >= 2 && b.losses / b.games >= 0.55)
      .sort((a, b) => b.losses - a.losses || b.games - a.games)
      .slice(0, 6)
      .map((b) => ({
        moves: b.moves,
        sanLine: b.moves.reduce((acc, s, i) => (i % 2 === 0 ? `${acc}${acc ? ' ' : ''}${i / 2 + 1}. ${s}` : `${acc} ${s}`), ''),
        side: b.side, games: b.games, wins: b.wins, draws: b.draws, losses: b.losses,
        lossPct: Math.round((b.losses / b.games) * 100), sampleGameId: b.sampleGameId,
      })),
    sampleGames: matching.slice(0, 8).map((g) => ({
      gameId: g.gameId, oppName: g.oppName, oppRating: g.oppRating, userColor: g.userColor, outcome: g.outcome, endTime: g.endTime,
    })),
  };
}

/** Cron tick: run 24h main-account head sync + backfill 1 pending archive month per profile. */
export async function runScheduledSyncD1(db: D1Database): Promise<void> {
  const now = Date.now();
  const { results: due } = await db
    .prepare('SELECT user_id, username FROM chesscom_profiles WHERE is_main = 1 AND (last_synced_at IS NULL OR last_synced_at < ?) LIMIT 3')
    .bind(now - AUTO_SYNC_MS)
    .all<{ user_id: string; username: string }>();
  for (const row of due ?? []) {
    await syncProfileHeadD1(db, row.user_id, row.username).catch(() => undefined);
  }

  const { results: pending } = await db
    .prepare('SELECT user_id, username, backfill_cursor, archives_json FROM chesscom_profiles WHERE backfill_done = 0 LIMIT 2')
    .all<{ user_id: string; username: string; backfill_cursor: number; archives_json: string | null }>();
  for (const row of pending ?? []) {
    try {
      const archives: string[] = row.archives_json ? JSON.parse(row.archives_json) : [];
      const cur = row.backfill_cursor;
      if (cur >= archives.length) {
        await db.prepare('UPDATE chesscom_profiles SET backfill_done = 1 WHERE user_id = ? AND username = ?').bind(row.user_id, row.username).run();
        continue;
      }
      const url = archives[cur];
      const monthData = await fetchJson(url).catch(() => ({ games: [] }));
      const games = Array.isArray(monthData?.games) ? monthData.games : [];
      await insertArchiveGames(db, row.user_id, row.username, games);
      await db
        .prepare('INSERT OR REPLACE INTO chesscom_archives (user_id, username, archive_url, fetched_at) VALUES (?, ?, ?, ?)')
        .bind(row.user_id, row.username, url, Date.now())
        .run();
      const nextCur = cur + 1;
      await db
        .prepare('UPDATE chesscom_profiles SET backfill_cursor = ?, backfill_done = ? WHERE user_id = ? AND username = ?')
        .bind(nextCur, nextCur >= archives.length ? 1 : 0, row.user_id, row.username)
        .run();
    } catch {
      /* retry on next cron tick */
    }
  }
}
