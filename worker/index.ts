import { betterAuth } from 'better-auth';
import { anonymous } from 'better-auth/plugins';
import { Hono } from 'hono';
import { Kysely } from 'kysely';
import { D1Dialect } from 'kysely-d1';
import {
  deleteProfileD1,
  getPersonalExplorerD1,
  getRecentGamesBatchD1,
  getSyncedGamePgnD1,
  listProfilesD1,
  listSyncedGamesD1,
  runScheduledSyncD1,
  setMainProfileD1,
  syncProfileHeadD1,
} from './chesscom-d1';

export interface Env {
  DB: D1Database;
  ENGINE_BUCKET: R2Bucket;
  ASSETS: Fetcher;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL?: string;
  TRUSTED_ORIGINS?: string;
}

const GUEST_NAMES = [
  'Rising Rook',
  'Bold Bishop',
  'Swift Knight',
  'Quiet Queen',
  'Steady Pawn',
  'Sharp Knight',
  'Clever Bishop',
  'Brave Rook',
];

function createAuth(env: Env, requestUrl: string) {
  const origin = new URL(requestUrl).origin;
  const baseURL = env.BETTER_AUTH_URL || origin;
  const trustedOrigins = Array.from(
    new Set([
      baseURL,
      origin,
      ...(env.TRUSTED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean) ?? []),
    ]),
  );
  const db = new Kysely<any>({
    dialect: new D1Dialect({ database: env.DB }),
  });

  return betterAuth({
    database: {
      db,
      type: 'sqlite',
    },
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins,
    advanced: {
      ipAddress: {
        ipAddressHeaders: ['cf-connecting-ip'],
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
    },
    plugins: [
      anonymous({
        generateName: () => GUEST_NAMES[Math.floor(Math.random() * GUEST_NAMES.length)],
        onLinkAccount: async ({ anonymousUser, newUser }) => {
          const oldId = (anonymousUser as any).user?.id ?? (anonymousUser as any).id;
          const newId = (newUser as any).user?.id ?? (newUser as any).id;
          if (oldId && newId && oldId !== newId) {
            const tables = [
              'games',
              'chesscom_profiles',
              'chesscom_archives',
              'chesscom_games',
              'opening_progress',
              'blunder_drills',
              'weakness_scans',
            ];
            await env.DB.batch(
              tables.map((t) => env.DB.prepare(`UPDATE OR IGNORE ${t} SET user_id = ? WHERE user_id = ?`).bind(newId, oldId)),
            );
          }
        },
      }),
    ],
  });
}

async function sha256Short(input: string, len = 20): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, len);
}

function serializeGame(row: any, includePgn = true) {
  let summary: unknown = null;
  try {
    summary = row.summary ? JSON.parse(row.summary) : null;
  } catch {
    summary = null;
  }
  const base = {
    id: row.id,
    type: row.type,
    title: row.title,
    result: row.result,
    userColor: row.user_color,
    bandId: row.band_id,
    bandLabel: row.band_label,
    summary,
    createdAt: row.created_at,
  };
  return includePgn ? { ...base, pgn: row.pgn } : { ...base, pgnLen: row.pgn_len };
}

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

const app = new Hono<{ Bindings: Env }>();

// Cross-origin isolation headers for SharedArrayBuffer (multi-threaded Stockfish WASM)
app.use('*', async (c, next) => {
  await next();
  c.header('Cross-Origin-Opener-Policy', 'same-origin');
  c.header('Cross-Origin-Embedder-Policy', 'credentialless');
  c.header('Cross-Origin-Resource-Policy', 'same-origin');
});

// Stream large Stockfish 19 WASM binaries (>25 MiB) directly from R2 (same-origin, zero egress)
app.get('/engine/:file', async (c) => {
  const file = c.req.param('file');
  if (file !== 'stockfish-19.wasm' && file !== 'stockfish-19-single.wasm') {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  const obj = await c.env.ENGINE_BUCKET.get(`engine/${file}`);
  if (!obj) return c.text('Engine binary not found in R2', 404);
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('Content-Type', 'application/wasm');
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'credentialless');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  if (obj.httpEtag) headers.set('ETag', obj.httpEtag);
  return new Response(obj.body, { headers });
});

async function requireUser(c: any) {
  const auth = createAuth(c.env, c.req.url);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  return session?.user ?? null;
}

app.on(['GET', 'POST'], '/api/auth/*', (c) => {
  const auth = createAuth(c.env, c.req.url);
  return auth.handler(c.req.raw);
});

app.get('/api/health', (c) => c.json({ ok: true, runtime: 'cloudflare-workers', engine: 'stockfish-19', time: Date.now() }));

// ---- Games API ----
app.get('/api/games', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const { results } = await c.env.DB.prepare(
    'SELECT id, type, title, result, user_color, band_id, band_label, summary, created_at, length(pgn) AS pgn_len FROM games WHERE user_id = ? ORDER BY created_at DESC LIMIT 200',
  )
    .bind(user.id)
    .all();
  return c.json({ games: (results ?? []).map((r) => serializeGame(r, false)) });
});

app.post('/api/games', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = (await c.req.json().catch(() => null)) as any;
  const pgn = typeof body?.pgn === 'string' ? body.pgn : '';
  if (!pgn.trim() || pgn.length > 400_000) return c.json({ error: 'invalid pgn' }, 400);
  const type = body.type === 'analysis' ? 'analysis' : 'training';
  const title = String(body.title ?? 'Untitled game').slice(0, 140);
  let summary: string | null = null;
  if (body.summary) {
    try {
      const s = JSON.stringify(body.summary);
      if (s.length <= 900_000) summary = s;
    } catch {
      summary = null;
    }
  }
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  await c.env.DB.prepare(
    'INSERT INTO games (id, user_id, type, title, pgn, result, user_color, band_id, band_label, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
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
    )
    .run();
  const row = await c.env.DB.prepare('SELECT * FROM games WHERE id = ? AND user_id = ?').bind(id, user.id).first();
  return c.json({ game: serializeGame(row, true) }, 201);
});

app.get('/api/games/:id', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const row = await c.env.DB.prepare('SELECT * FROM games WHERE id = ? AND user_id = ?').bind(c.req.param('id'), user.id).first();
  if (!row) return c.json({ error: 'not found' }, 404);
  return c.json({ game: serializeGame(row, true) });
});

app.patch('/api/games/:id', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = (await c.req.json().catch(() => ({}))) as any;
  const title = String(body?.title ?? '').trim().slice(0, 140);
  if (!title) return c.json({ error: 'invalid title' }, 400);
  await c.env.DB.prepare('UPDATE games SET title = ? WHERE id = ? AND user_id = ?').bind(title, c.req.param('id'), user.id).run();
  const row = await c.env.DB.prepare('SELECT * FROM games WHERE id = ? AND user_id = ?').bind(c.req.param('id'), user.id).first();
  if (!row) return c.json({ error: 'not found' }, 404);
  return c.json({ game: serializeGame(row, true) });
});

app.delete('/api/games/:id', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  await c.env.DB.prepare('DELETE FROM games WHERE id = ? AND user_id = ?').bind(c.req.param('id'), user.id).run();
  return c.json({ ok: true });
});

// ---- Chess.com sync API ----
app.get('/api/chesscom/profiles', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json(await listProfilesD1(c.env.DB, user.id));
});

app.post('/api/chesscom/sync', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = (await c.req.json().catch(() => ({}))) as any;
  const rawUsername = typeof body?.username === 'string' ? body.username : '';
  try {
    const before = await listProfilesD1(c.env.DB, user.id);
    const { profile, newlySynced, isNewProfile } = await syncProfileHeadD1(c.env.DB, user.id, rawUsername);
    const games = await listSyncedGamesD1(c.env.DB, user.id, profile.username, { limit: 100 });
    return c.json({ profile, newlySynced, isNewProfile, needsMainPrompt: !before.hasMain && !profile.isMain, ...games });
  } catch (err: any) {
    const status = err?.status === 400 || err?.status === 404 ? err.status : 502;
    return c.json({ error: err?.message || 'Could not sync from Chess.com' }, status);
  }
});

app.post('/api/chesscom/profiles/:username/set-main', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const updated = await setMainProfileD1(c.env.DB, user.id, c.req.param('username'));
  if (!updated) return c.json({ error: 'profile not found' }, 404);
  return c.json({ profile: updated });
});

app.delete('/api/chesscom/profiles/:username', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  await deleteProfileD1(c.env.DB, user.id, c.req.param('username'));
  return c.json({ ok: true });
});

app.get('/api/chesscom/games', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json(
    await listSyncedGamesD1(c.env.DB, user.id, c.req.query('username') ?? '', {
      limit: Number.parseInt(c.req.query('limit') ?? '100', 10) || 100,
      offset: Number.parseInt(c.req.query('offset') ?? '0', 10) || 0,
      timeClass: c.req.query('timeClass') ?? undefined,
    }),
  );
});

app.get('/api/chesscom/game', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const game = await getSyncedGamePgnD1(c.env.DB, user.id, c.req.query('username') ?? '', c.req.query('gameId') ?? '');
  if (!game) return c.json({ error: 'not found' }, 404);
  return c.json({ game });
});

app.get('/api/chesscom/explorer', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  let username = c.req.query('username') ?? '';
  if (!username) {
    const profs = (await listProfilesD1(c.env.DB, user.id)).profiles;
    username = (profs.find((p) => p.isMain) ?? profs[0])?.username ?? '';
  }
  const moves = (c.req.query('moves') ?? '').split(',').map((m) => m.trim()).filter(Boolean);
  return c.json(await getPersonalExplorerD1(c.env.DB, user.id, username, { side: c.req.query('side') ?? 'all', moves }));
});

app.get('/api/chesscom/games-batch', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  let username = c.req.query('username') ?? '';
  if (!username) {
    const profs = (await listProfilesD1(c.env.DB, user.id)).profiles;
    username = (profs.find((p) => p.isMain) ?? profs[0])?.username ?? '';
  }
  return c.json(await getRecentGamesBatchD1(c.env.DB, user.id, username, Number.parseInt(c.req.query('limit') ?? '100', 10) || 100));
});

// ---- Opening mastery API ----
app.get('/api/openings/progress', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const { results } = await c.env.DB.prepare('SELECT * FROM opening_progress WHERE user_id = ?').bind(user.id).all<any>();
  return c.json({
    progress: (results ?? []).map((r) => ({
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
  await c.env.DB.prepare(`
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
  `)
    .bind(user.id, openingKey, eco, name, correct, correct, correct, mastered, Date.now())
    .run();
  return c.json({ ok: true });
});

// ---- Personal Blunder Gym API ----
app.get('/api/drills', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const { results } = await c.env.DB.prepare(
    'SELECT * FROM blunder_drills WHERE user_id = ? ORDER BY mastered ASC, next_due_at ASC, win_loss DESC LIMIT 500',
  )
    .bind(user.id)
    .all<any>();
  const now = Date.now();
  const drills = (results ?? []).map(serializeDrill);
  const due = drills.filter((d) => !d.mastered && d.nextDueAt <= now).length;
  const mastered = drills.filter((d) => d.mastered).length;
  const att = drills.reduce((a, d) => a + d.attempts, 0);
  const cor = drills.reduce((a, d) => a + d.correct, 0);
  return c.json({ drills, stats: { total: drills.length, due, mastered, accuracy: att ? Math.round((cor / att) * 100) : null } });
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
  const stmt = c.env.DB.prepare(`
    INSERT OR IGNORE INTO blunder_drills
      (id, user_id, game_id, source, title, ply, fen_before, played_san, played_uci, best_san, best_uci, color, classification, win_loss, opening_name, category, attempts, correct, streak, mastered, next_due_at, last_practiced_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, NULL, ?)
  `);
  const batch: D1PreparedStatement[] = [];
  for (const item of items) {
    const fenBefore = String(item?.fenBefore ?? '').trim();
    const bestUci = String(item?.bestUci ?? '').trim();
    const bestSan = String(item?.bestSan ?? '').trim();
    const playedSan = String(item?.playedSan ?? '').trim();
    const playedUci = String(item?.playedUci ?? '').trim();
    if (!fenBefore || !bestUci || !bestSan || !playedSan || bestUci.length < 4) continue;
    const normFen = fenBefore.split(/\s+/).slice(0, 4).join(' ');
    const id = await sha256Short(`${user.id}|${normFen}|${bestUci.slice(0, 4)}`, 20);
    const cls = item?.classification === 'miss' ? 'miss' : item?.classification === 'mistake' ? 'mistake' : 'blunder';
    const winLoss = Math.max(0, Math.min(100, Number(item?.winLoss) || 0));
    const color = item?.color === 'b' ? 'b' : 'w';
    const ply = Math.max(1, Math.round(Number(item?.ply) || 1));
    const category = ['hanging', 'tactics', 'opening', 'endgame', 'time'].includes(item?.category) ? String(item.category) : 'tactics';
    batch.push(stmt.bind(id, user.id, gameId, source, title, ply, fenBefore, playedSan, playedUci, bestSan, bestUci, color, cls, winLoss, openingName, category, now, now));
  }
  let added = 0;
  if (batch.length) {
    const res = await c.env.DB.batch(batch);
    added = res.reduce((a, r) => a + (r.meta?.changes ?? 0), 0);
  }
  return c.json({ added });
});

app.post('/api/drills/:id/attempt', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT * FROM blunder_drills WHERE id = ? AND user_id = ?').bind(id, user.id).first<any>();
  if (!row) return c.json({ error: 'not found' }, 404);
  const body = (await c.req.json().catch(() => ({}))) as any;
  const correct = !!body?.correct;
  const now = Date.now();
  const nextStreak = correct ? row.streak + 1 : 0;
  const mastered = correct && nextStreak >= 3 ? 1 : row.mastered === 1 && !correct ? 0 : row.mastered;
  const dayMs = 24 * 60 * 60 * 1000;
  const nextDueAt = !correct ? now : nextStreak === 1 ? now + dayMs : nextStreak === 2 ? now + 3 * dayMs : now + 7 * dayMs;
  await c.env.DB.prepare(
    'UPDATE blunder_drills SET attempts = attempts + 1, correct = correct + ?, streak = ?, mastered = ?, next_due_at = ?, last_practiced_at = ? WHERE id = ? AND user_id = ?',
  )
    .bind(correct ? 1 : 0, nextStreak, mastered, nextDueAt, now, id, user.id)
    .run();
  const updated = await c.env.DB.prepare('SELECT * FROM blunder_drills WHERE id = ? AND user_id = ?').bind(id, user.id).first<any>();
  return c.json({ drill: serializeDrill(updated) });
});

app.delete('/api/drills/:id', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  await c.env.DB.prepare('DELETE FROM blunder_drills WHERE id = ? AND user_id = ?').bind(c.req.param('id'), user.id).run();
  return c.json({ ok: true });
});

// ---- Weakness Scanner API ----
app.get('/api/weakness-scan', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  let username = (c.req.query('username') ?? '').trim().toLowerCase();
  if (!username) {
    const profs = (await listProfilesD1(c.env.DB, user.id)).profiles;
    username = (profs.find((p) => p.isMain) ?? profs[0])?.username ?? '';
  }
  if (!username) return c.json({ username: null, scannedIds: [], report: null, targetCount: 100, updatedAt: null });
  const row = await c.env.DB.prepare('SELECT * FROM weakness_scans WHERE user_id = ? AND username = ?').bind(user.id, username).first<any>();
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
  const now = Date.now();
  await c.env.DB.prepare(`
    INSERT INTO weakness_scans (user_id, username, target_count, scanned_ids_json, report_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, username) DO UPDATE SET
      target_count = excluded.target_count,
      scanned_ids_json = excluded.scanned_ids_json,
      report_json = excluded.report_json,
      updated_at = excluded.updated_at
  `)
    .bind(user.id, username, targetCount, JSON.stringify(scannedIds), JSON.stringify(body?.report ?? null), now)
    .run();
  return c.json({ ok: true, updatedAt: now });
});

app.delete('/api/weakness-scan', async (c) => {
  const user = await requireUser(c);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  const username = (c.req.query('username') ?? '').trim().toLowerCase();
  if (username) await c.env.DB.prepare('DELETE FROM weakness_scans WHERE user_id = ? AND username = ?').bind(user.id, username).run();
  return c.json({ ok: true });
});

app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));

// Everything else falls through to Static Assets (SPA fallback handled by wrangler.jsonc)
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduledSyncD1(env.DB));
  },
};
