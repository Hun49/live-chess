import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { getMigrations } from 'better-auth/db/migration';
import { Hono } from 'hono';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { auth } from './auth';
import {
  deleteProfile,
  getPersonalOpeningExplorer,
  getRecentGamesBatch,
  getSyncedGamePgn,
  listProfiles,
  listSyncedGames,
  setMainProfile,
  startChessComScheduler,
  syncProfileHead,
} from './chesscom';
import { AVATAR_DIR, sqlite } from './db';

const isProd = process.argv.includes('--prod') || process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT ?? 8787);

// ---- Better Auth schema migration (idempotent) ----
const { runMigrations } = await getMigrations(auth.options);
await runMigrations();

const app = new Hono();

// Cross-origin isolation → enables SharedArrayBuffer → multi-threaded Stockfish WASM
app.use('*', async (c, next) => {
  await next();
  c.header('Cross-Origin-Opener-Policy', 'same-origin');
  c.header('Cross-Origin-Embedder-Policy', 'credentialless');
  c.header('Cross-Origin-Resource-Policy', 'same-origin');
  if (c.req.path.startsWith('/assets/') || c.req.path.startsWith('/coach/') || c.req.path.startsWith('/engine/') || c.req.path.startsWith('/pieces/') || c.req.path.startsWith('/sounds/')) {
    c.header('Cache-Control', 'public, max-age=31536000, immutable');
  }
});

// ---- Better Auth handler ----
app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));

async function requireUser(c: any) {
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  return session?.user ?? null;
}

// ---- App API ----
type GameRow = {
  id: string;
  user_id: string;
  type: string;
  title: string;
  pgn: string;
  result: string | null;
  user_color: string | null;
  band_id: string | null;
  band_label: string | null;
  summary: string | null;
  created_at: number;
};

const listStmt = sqlite.prepare(
  'SELECT id, type, title, result, user_color, band_id, band_label, summary, created_at, length(pgn) AS pgn_len FROM games WHERE user_id = ? ORDER BY created_at DESC LIMIT 200',
);
const getStmt = sqlite.prepare('SELECT * FROM games WHERE id = ? AND user_id = ?');
const insertStmt = sqlite.prepare(
  'INSERT INTO games (id, user_id, type, title, pgn, result, user_color, band_id, band_label, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
);
const deleteStmt = sqlite.prepare('DELETE FROM games WHERE id = ? AND user_id = ?');
const renameStmt = sqlite.prepare('UPDATE games SET title = ? WHERE id = ? AND user_id = ?');

function serialize(row: GameRow) {
  let summary: unknown = null;
  try {
    summary = row.summary ? JSON.parse(row.summary) : null;
  } catch {
    summary = null;
  }
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    pgn: row.pgn,
    result: row.result,
    userColor: row.user_color,
    bandId: row.band_id,
    bandLabel: row.band_label,
    summary,
    createdAt: row.created_at,
  };
}

app.get('/api/health', (c) => c.json({ ok: true, engine: 'stockfish-19', time: Date.now() }));

app.get('/api/games', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const rows = listStmt.all(user.id) as Array<Omit<GameRow, 'pgn'> & { pgn_len: number }>;
  return c.json({
    games: rows.map((row) => {
      let summary: unknown = null;
      try {
        summary = row.summary ? JSON.parse(row.summary) : null;
      } catch {
        summary = null;
      }
      return {
        id: row.id,
        type: row.type,
        title: row.title,
        result: row.result,
        userColor: row.user_color,
        bandId: row.band_id,
        bandLabel: row.band_label,
        summary,
        createdAt: row.created_at,
        pgnLen: row.pgn_len,
      };
    }),
  });
});

app.post('/api/games', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid json' }, 400);
  }
  const pgn = typeof body?.pgn === 'string' ? body.pgn : '';
  if (!pgn.trim() || pgn.length > 400_000) return c.json({ error: 'invalid pgn' }, 400);
  const type = body.type === 'analysis' ? 'analysis' : 'training';
  const title = String(body.title ?? 'Untitled game').slice(0, 140);
  let summary: string | null = null;
  if (body.summary) {
    try {
      const serialized = JSON.stringify(body.summary);
      if (serialized.length <= 900_000) summary = serialized;
    } catch {
      summary = null;
    }
  }
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  insertStmt.run(
    id,
    user.id,
    type,
    title,
    pgn,
    String(body.result ?? '*').slice(0, 12),
    body.userColor === 'b' ? 'b' : body.userColor === 'w' ? 'w' : null,
    body.bandId ? String(body.bandId).slice(0, 32) : null,
    body.bandLabel ? String(body.bandLabel).slice(0, 64) : null,
    summary,
    createdAt,
  );
  const row = getStmt.get(id, user.id) as GameRow;
  return c.json({ game: serialize(row) }, 201);
});

app.get('/api/games/:id', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const row = getStmt.get(c.req.param('id'), user.id) as GameRow | undefined;
  if (!row) return c.json({ error: 'not found' }, 404);
  return c.json({ game: serialize(row) });
});

app.patch('/api/games/:id', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = (await c.req.json().catch(() => ({}))) as any;
  const title = String(body?.title ?? '').trim().slice(0, 140);
  if (!title) return c.json({ error: 'invalid title' }, 400);
  renameStmt.run(title, c.req.param('id'), user.id);
  const row = getStmt.get(c.req.param('id'), user.id) as GameRow | undefined;
  if (!row) return c.json({ error: 'not found' }, 404);
  return c.json({ game: serialize(row) });
});

app.delete('/api/games/:id', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  deleteStmt.run(c.req.param('id'), user.id);
  return c.json({ ok: true });
});

// ---- Chess.com sync API (public Published Data API) ----
app.get('/api/chesscom/profiles', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json(listProfiles(user.id));
});

app.post('/api/chesscom/sync', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = (await c.req.json().catch(() => ({}))) as any;
  const rawUsername = typeof body?.username === 'string' ? body.username : '';
  try {
    const before = listProfiles(user.id);
    const { profile, newlySynced, isNewProfile } = await syncProfileHead(user.id, rawUsername);
    const games = listSyncedGames(user.id, profile.username, { limit: 100 });
    const needsMainPrompt = !before.hasMain && !profile.isMain;
    return c.json({ profile, newlySynced, isNewProfile, needsMainPrompt, ...games });
  } catch (err: any) {
    const status = err?.status === 400 || err?.status === 404 ? err.status : 502;
    return c.json({ error: err?.message || 'Could not sync from Chess.com' }, status);
  }
});

app.post('/api/chesscom/profiles/:username/set-main', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const updated = setMainProfile(user.id, c.req.param('username'));
  if (!updated) return c.json({ error: 'profile not found' }, 404);
  return c.json({ profile: updated });
});

app.delete('/api/chesscom/profiles/:username', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  deleteProfile(user.id, c.req.param('username'));
  return c.json({ ok: true });
});

app.get('/api/chesscom/games', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const username = c.req.query('username') ?? '';
  const limit = Number.parseInt(c.req.query('limit') ?? '100', 10) || 100;
  const offset = Number.parseInt(c.req.query('offset') ?? '0', 10) || 0;
  const timeClass = c.req.query('timeClass') ?? undefined;
  return c.json(listSyncedGames(user.id, username, { limit, offset, timeClass }));
});

app.get('/api/chesscom/game', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const username = c.req.query('username') ?? '';
  const gameId = c.req.query('gameId') ?? '';
  const game = getSyncedGamePgn(user.id, username, gameId);
  if (!game) return c.json({ error: 'not found' }, 404);
  return c.json({ game });
});

app.get('/api/chesscom/explorer', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const rawUser = c.req.query('username') ?? '';
  const side = c.req.query('side') ?? 'all';
  const movesParam = c.req.query('moves') ?? '';
  const moves = movesParam ? movesParam.split(',').map((m) => m.trim()).filter(Boolean) : [];
  let username = rawUser;
  if (!username) {
    const profs = listProfiles(user.id).profiles;
    username = profs[0]?.username ?? '';
  }
  return c.json(getPersonalOpeningExplorer(user.id, username, { side, moves }));
});

// ---- Personal Blunder Gym (Woodpecker / Spaced Repetition) ----
const listDrillsStmt = sqlite.prepare(
  'SELECT * FROM blunder_drills WHERE user_id = ? ORDER BY mastered ASC, next_due_at ASC, win_loss DESC LIMIT 500',
);
const getDrillStmt = sqlite.prepare('SELECT * FROM blunder_drills WHERE id = ? AND user_id = ?');
const insertDrillStmt = sqlite.prepare(`
  INSERT OR IGNORE INTO blunder_drills
    (id, user_id, game_id, source, title, ply, fen_before, played_san, played_uci, best_san, best_uci, color, classification, win_loss, opening_name, category, attempts, correct, streak, mastered, next_due_at, last_practiced_at, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, NULL, ?)
`);
const updateDrillAttemptStmt = sqlite.prepare(`
  UPDATE blunder_drills SET
    attempts = attempts + 1,
    correct = correct + ?,
    streak = ?,
    mastered = ?,
    next_due_at = ?,
    last_practiced_at = ?
  WHERE id = ? AND user_id = ?
`);
const deleteDrillStmt = sqlite.prepare('DELETE FROM blunder_drills WHERE id = ? AND user_id = ?');

function serializeDrill(r: any) {
  return {
    id: r.id,
    gameId: r.game_id,
    source: r.source,
    title: r.title,
    ply: r.ply,
    fenBefore: r.fen_before,
    playedSan: r.played_san,
    playedUci: r.played_uci,
    bestSan: r.best_san,
    bestUci: r.best_uci,
    color: r.color as 'w' | 'b',
    classification: r.classification as 'blunder' | 'miss' | 'mistake',
    winLoss: r.win_loss,
    openingName: r.opening_name,
    category: (r.category as string | null) ?? 'tactics',
    attempts: r.attempts,
    correct: r.correct,
    streak: r.streak,
    mastered: r.mastered === 1,
    nextDueAt: r.next_due_at,
    lastPracticedAt: r.last_practiced_at,
    createdAt: r.created_at,
  };
}

app.get('/api/drills', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const rows = listDrillsStmt.all(user.id) as any[];
  const now = Date.now();
  const drills = rows.map(serializeDrill);
  const due = drills.filter((d) => !d.mastered && d.nextDueAt <= now).length;
  const mastered = drills.filter((d) => d.mastered).length;
  const totalAttempts = drills.reduce((a, d) => a + d.attempts, 0);
  const totalCorrect = drills.reduce((a, d) => a + d.correct, 0);
  return c.json({
    drills,
    stats: {
      total: drills.length,
      due,
      mastered,
      accuracy: totalAttempts ? Math.round((totalCorrect / totalAttempts) * 100) : null,
    },
  });
});

app.post('/api/drills/harvest', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = (await c.req.json().catch(() => ({}))) as any;
  const items = Array.isArray(body?.items) ? body.items.slice(0, 40) : [];
  const source = body?.source === 'training' ? 'training' : body?.source === 'chesscom' ? 'chesscom' : 'analysis';
  const title = String(body?.title ?? 'Game').slice(0, 140);
  const gameId = body?.gameId ? String(body.gameId).slice(0, 64) : null;
  const openingName = body?.openingName ? String(body.openingName).slice(0, 160) : null;
  const now = Date.now();
  let added = 0;

  for (const item of items) {
    const fenBefore = String(item?.fenBefore ?? '').trim();
    const bestUci = String(item?.bestUci ?? '').trim();
    const bestSan = String(item?.bestSan ?? '').trim();
    const playedSan = String(item?.playedSan ?? '').trim();
    const playedUci = String(item?.playedUci ?? '').trim();
    if (!fenBefore || !bestUci || !bestSan || !playedSan || bestUci.length < 4) continue;
    const normFen = fenBefore.split(/\s+/).slice(0, 4).join(' ');
    const id = crypto.createHash('sha256').update(`${user.id}|${normFen}|${bestUci.slice(0, 4)}`).digest('hex').slice(0, 20);
    const cls = item?.classification === 'miss' ? 'miss' : item?.classification === 'mistake' ? 'mistake' : 'blunder';
    const winLoss = Math.max(0, Math.min(100, Number(item?.winLoss) || 0));
    const color = item?.color === 'b' ? 'b' : 'w';
    const ply = Math.max(1, Math.round(Number(item?.ply) || 1));
    const category = ['hanging', 'tactics', 'opening', 'endgame', 'time'].includes(item?.category) ? String(item.category) : 'tactics';
    const res = insertDrillStmt.run(id, user.id, gameId, source, title, ply, fenBefore, playedSan, playedUci, bestSan, bestUci, color, cls, winLoss, openingName, category, now, now);
    if (res.changes > 0) added++;
  }
  return c.json({ added });
});

app.post('/api/drills/:id/attempt', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const id = c.req.param('id');
  const row = getDrillStmt.get(id, user.id) as any;
  if (!row) return c.json({ error: 'not found' }, 404);
  const body = (await c.req.json().catch(() => ({}))) as any;
  const correct = !!body?.correct;
  const now = Date.now();
  const nextStreak = correct ? row.streak + 1 : 0;
  const mastered = correct && nextStreak >= 3 ? 1 : row.mastered === 1 && !correct ? 0 : row.mastered;
  const dayMs = 24 * 60 * 60 * 1000;
  const nextDueAt = !correct ? now : nextStreak === 1 ? now + dayMs : nextStreak === 2 ? now + 3 * dayMs : now + 7 * dayMs;
  updateDrillAttemptStmt.run(correct ? 1 : 0, nextStreak, mastered, nextDueAt, now, id, user.id);
  const updated = getDrillStmt.get(id, user.id);
  return c.json({ drill: serializeDrill(updated) });
});

app.delete('/api/drills/:id', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  deleteDrillStmt.run(c.req.param('id'), user.id);
  return c.json({ ok: true });
});

// ---- Last 100 Games Weakness Scanner API ----
app.get('/api/chesscom/games-batch', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  let username = c.req.query('username') ?? '';
  if (!username) {
    const profs = listProfiles(user.id).profiles;
    username = (profs.find((p) => p.isMain) ?? profs[0])?.username ?? '';
  }
  const limit = Number.parseInt(c.req.query('limit') ?? '100', 10) || 100;
  return c.json(getRecentGamesBatch(user.id, username, limit));
});

const getWeaknessScanStmt = sqlite.prepare('SELECT * FROM weakness_scans WHERE user_id = ? AND username = ?');
const upsertWeaknessScanStmt = sqlite.prepare(`
  INSERT INTO weakness_scans (user_id, username, target_count, scanned_ids_json, report_json, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(user_id, username) DO UPDATE SET
    target_count = excluded.target_count,
    scanned_ids_json = excluded.scanned_ids_json,
    report_json = excluded.report_json,
    updated_at = excluded.updated_at
`);
const deleteWeaknessScanStmt = sqlite.prepare('DELETE FROM weakness_scans WHERE user_id = ? AND username = ?');

app.get('/api/weakness-scan', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  let username = (c.req.query('username') ?? '').trim().toLowerCase();
  if (!username) {
    const profs = listProfiles(user.id).profiles;
    username = (profs.find((p) => p.isMain) ?? profs[0])?.username ?? '';
  }
  if (!username) return c.json({ username: null, scannedIds: [], report: null, targetCount: 100, updatedAt: null });
  const row = getWeaknessScanStmt.get(user.id, username) as any;
  if (!row) return c.json({ username, scannedIds: [], report: null, targetCount: 100, updatedAt: null });
  let scannedIds: string[] = [];
  let report: unknown = null;
  try { scannedIds = JSON.parse(row.scanned_ids_json || '[]'); } catch { scannedIds = []; }
  try { report = JSON.parse(row.report_json || 'null'); } catch { report = null; }
  return c.json({ username, scannedIds, report, targetCount: row.target_count, updatedAt: row.updated_at });
});

app.post('/api/weakness-scan', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = (await c.req.json().catch(() => ({}))) as any;
  const username = String(body?.username ?? '').trim().toLowerCase();
  if (!username) return c.json({ error: 'missing username' }, 400);
  const targetCount = Math.max(1, Math.min(100, Number(body?.targetCount) || 100));
  const scannedIds = Array.isArray(body?.scannedIds) ? body.scannedIds.slice(0, 200).map(String) : [];
  const report = body?.report ?? null;
  const now = Date.now();
  upsertWeaknessScanStmt.run(user.id, username, targetCount, JSON.stringify(scannedIds), JSON.stringify(report), now);
  return c.json({ ok: true, updatedAt: now });
});

app.delete('/api/weakness-scan', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const username = (c.req.query('username') ?? '').trim().toLowerCase();
  if (username) deleteWeaknessScanStmt.run(user.id, username);
  return c.json({ ok: true });
});

// ---- Opening mastery API ----
const listOpeningsStmt = sqlite.prepare('SELECT * FROM opening_progress WHERE user_id = ?');
const upsertOpeningStmt = sqlite.prepare(`
  INSERT INTO opening_progress (user_id, opening_key, eco, name, attempts, correct, streak, best_streak, mastered, last_practiced_at)
  VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
  ON CONFLICT(user_id, opening_key) DO UPDATE SET
    eco = excluded.eco,
    name = excluded.name,
    attempts = opening_progress.attempts + 1,
    correct = opening_progress.correct + excluded.correct,
    streak = CASE WHEN excluded.correct = 1 THEN opening_progress.streak + 1 ELSE 0 END,
    best_streak = MAX(opening_progress.best_streak, CASE WHEN excluded.correct = 1 THEN opening_progress.streak + 1 ELSE 0 END),
    mastered = CASE WHEN excluded.mastered = 1 OR (CASE WHEN excluded.correct = 1 THEN opening_progress.streak + 1 ELSE 0 END) >= 3 THEN 1 ELSE opening_progress.mastered END,
    last_practiced_at = excluded.last_practiced_at
`);

app.get('/api/openings/progress', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const rows = listOpeningsStmt.all(user.id) as any[];
  return c.json({
    progress: rows.map((r) => ({
      openingKey: r.opening_key,
      eco: r.eco,
      name: r.name,
      attempts: r.attempts,
      correct: r.correct,
      streak: r.streak,
      bestStreak: r.best_streak,
      mastered: r.mastered === 1,
      lastPracticedAt: r.last_practiced_at,
    })),
  });
});

app.post('/api/openings/progress', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = (await c.req.json().catch(() => ({}))) as any;
  const openingKey = String(body?.openingKey ?? '').slice(0, 200);
  const name = String(body?.name ?? '').slice(0, 180);
  if (!openingKey || !name) return c.json({ error: 'invalid payload' }, 400);
  const eco = body?.eco ? String(body.eco).slice(0, 12) : null;
  const correct = body?.correct ? 1 : 0;
  const mastered = body?.mastered ? 1 : 0;
  upsertOpeningStmt.run(user.id, openingKey, eco, name, correct, correct, correct, mastered, Date.now());
  return c.json({ ok: true });
});

// ---- 2D Coach multi-angle avatar upload (front / left / right) ----
const AVATAR_ANGLES = new Set(['front', 'left', 'right']);
const ALLOWED_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

function safeUserDir(userId: string): string {
  const hash = crypto.createHash('sha256').update(userId).digest('hex').slice(0, 24);
  const dir = path.join(AVATAR_DIR, hash);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function findAvatarFile(dir: string, angle: string): { filePath: string; mime: string } | null {
  for (const [mime, ext] of Object.entries(ALLOWED_MIME)) {
    const p = path.join(dir, `${angle}.${ext}`);
    if (fs.existsSync(p)) return { filePath: p, mime };
  }
  return null;
}

app.get('/api/coach/avatars', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const dir = safeUserDir(user.id);
  const angles: Record<string, string | null> = {};
  for (const angle of AVATAR_ANGLES) {
    const found = findAvatarFile(dir, angle);
    angles[angle] = found ? `/api/coach/avatar/${angle}?t=${Math.floor(fs.statSync(found.filePath).mtimeMs)}` : null;
  }
  return c.json({ angles });
});

app.get('/api/coach/avatar/:angle', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const angle = c.req.param('angle');
  if (!AVATAR_ANGLES.has(angle)) return c.json({ error: 'invalid angle' }, 400);
  const found = findAvatarFile(safeUserDir(user.id), angle);
  if (!found) return c.json({ error: 'not found' }, 404);
  const buf = fs.readFileSync(found.filePath);
  return new Response(buf, { headers: { 'Content-Type': found.mime, 'Cache-Control': 'private, max-age=3600' } });
});

app.post('/api/coach/avatar/:angle', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const angle = c.req.param('angle');
  if (!AVATAR_ANGLES.has(angle)) return c.json({ error: 'invalid angle' }, 400);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return c.json({ error: 'missing file' }, 400);
  const ext = ALLOWED_MIME[file.type];
  if (!ext) return c.json({ error: 'Use PNG, JPEG, or WebP' }, 400);
  if (file.size > 4 * 1024 * 1024) return c.json({ error: 'Image must be under 4 MB' }, 400);
  const dir = safeUserDir(user.id);
  for (const oldExt of Object.values(ALLOWED_MIME)) {
    const oldPath = path.join(dir, `${angle}.${oldExt}`);
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(path.join(dir, `${angle}.${ext}`), bytes);
  return c.json({ url: `/api/coach/avatar/${angle}?t=${Date.now()}` });
});

app.delete('/api/coach/avatar/:angle', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const angle = c.req.param('angle');
  if (!AVATAR_ANGLES.has(angle)) return c.json({ error: 'invalid angle' }, 400);
  const dir = safeUserDir(user.id);
  for (const oldExt of Object.values(ALLOWED_MIME)) {
    const oldPath = path.join(dir, `${angle}.${oldExt}`);
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }
  return c.json({ ok: true });
});

app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));

// ---- Production static hosting ----
if (isProd) {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    console.error('dist/index.html not found — run `npm run build` first.');
    process.exit(1);
  }
  app.use('/*', serveStatic({ root: './dist' }));
  // SPA fallback
  app.get('*', (c, next) => {
    if (c.req.path.startsWith('/api/')) return next();
    return c.html(fs.readFileSync(path.join(distDir, 'index.html'), 'utf8'));
  });
}

serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  startChessComScheduler();
  console.log(`\n  ♟  Live Chess ${isProd ? 'app' : 'API'} → http://localhost:${info.port}${isProd ? '' : ' (dev UI on http://localhost:5173)'}\n`);
});
