import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";
import { MAX_SUMMARY_LENGTH, USER_SCOPED_TABLES } from "@repo/shared";

interface RawGameRow {
  id: string;
  type: string;
  title: string;
  pgn?: string;
  pgn_len?: number;
  result: string | null;
  user_color: string | null;
  band_id: string | null;
  band_label: string | null;
  summary: string | null;
  created_at: number;
}

interface RawDrillRow {
  id: string;
  game_id: string | null;
  source: string;
  title: string;
  ply: number;
  fen_before: string;
  played_san: string;
  played_uci: string;
  best_san: string;
  best_uci: string;
  color: string;
  classification: string;
  win_loss: number;
  opening_name: string | null;
  category: string | null;
  attempts: number;
  correct: number;
  streak: number;
  mastered: number;
  next_due_at: number;
  last_practiced_at: number | null;
  created_at: number;
}

interface RawOpeningRow {
  opening_key: string;
  eco: string | null;
  name: string;
  attempts: number;
  correct: number;
  streak: number;
  best_streak: number;
  mastered: number;
  last_practiced_at: number | null;
}

interface RawWeaknessRow {
  username: string;
  target_count: number;
  scanned_ids_json: string;
  report_json: string;
  updated_at: number;
}

async function sha256Short(input: string, len = 20): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, len);
}

export function serializeGame(row: RawGameRow, includePgn = true) {
  let summary: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = row.summary ? JSON.parse(row.summary) : null;
    summary =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
  } catch {
    summary = null;
  }
  const base = {
    id: row.id,
    type: row.type === "analysis" ? ("analysis" as const) : ("training" as const),
    title: row.title,
    result: row.result,
    userColor:
      row.user_color === "b" ? ("b" as const) : row.user_color === "w" ? ("w" as const) : null,
    bandId: row.band_id,
    bandLabel: row.band_label,
    summary,
    createdAt: row.created_at,
  };
  return includePgn ? { ...base, pgn: row.pgn ?? "" } : { ...base, pgnLen: row.pgn_len ?? 0 };
}

export function serializeDrill(r: RawDrillRow) {
  const source =
    r.source === "training"
      ? ("training" as const)
      : r.source === "chesscom"
        ? ("chesscom" as const)
        : ("analysis" as const);
  const cls =
    r.classification === "miss"
      ? ("miss" as const)
      : r.classification === "mistake"
        ? ("mistake" as const)
        : ("blunder" as const);
  const cat =
    r.category === "hanging" ||
    r.category === "opening" ||
    r.category === "endgame" ||
    r.category === "conversion" ||
    r.category === "time"
      ? r.category
      : ("tactics" as const);
  return {
    id: r.id,
    gameId: r.game_id,
    source,
    title: r.title,
    ply: r.ply,
    fenBefore: r.fen_before,
    playedSan: r.played_san,
    playedUci: r.played_uci,
    bestSan: r.best_san,
    bestUci: r.best_uci,
    color: r.color === "b" ? ("b" as const) : ("w" as const),
    classification: cls,
    winLoss: r.win_loss,
    openingName: r.opening_name,
    category: cat,
    attempts: r.attempts,
    correct: r.correct,
    streak: r.streak,
    mastered: r.mastered === 1,
    nextDueAt: r.next_due_at,
    lastPracticedAt: r.last_practiced_at,
    createdAt: r.created_at,
  };
}

export async function pingDb(db: D1Database): Promise<boolean> {
  const row = await db.prepare("SELECT 1 AS ok").first<{ ok: number }>();
  return row?.ok === 1;
}

export async function migrateUserOwnedData(
  db: D1Database,
  oldUserId: string,
  newUserId: string,
): Promise<void> {
  if (!oldUserId || !newUserId || oldUserId === newUserId) return;
  await db.batch(
    USER_SCOPED_TABLES.map((table) =>
      db
        .prepare(`UPDATE OR IGNORE ${table} SET user_id = ? WHERE user_id = ?`)
        .bind(newUserId, oldUserId),
    ),
  );
}

export async function consumeApiRateLimit(
  db: D1Database,
  key: string,
  max: number,
  windowMs: number,
): Promise<{ allowed: boolean; count: number; retryAfterSec: number }> {
  const now = Date.now();
  const nextReset = now + windowMs;
  const row = await db
    .prepare(
      `INSERT INTO api_rate_limit (key, count, reset_at)
       VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN api_rate_limit.reset_at <= ? THEN 1 ELSE api_rate_limit.count + 1 END,
         reset_at = CASE WHEN api_rate_limit.reset_at <= ? THEN ? ELSE api_rate_limit.reset_at END
       RETURNING count, reset_at`,
    )
    .bind(key, nextReset, now, now, nextReset)
    .first<{ count: number; reset_at: number }>();

  const count = row?.count ?? 1;
  const resetAt = row?.reset_at ?? nextReset;
  const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
  return { allowed: count <= max, count, retryAfterSec };
}

export async function listGamesByUser(db: D1Database, userId: string) {
  const { results } = await db
    .prepare(
      "SELECT id, type, title, result, user_color, band_id, band_label, summary, created_at, length(pgn) AS pgn_len FROM games WHERE user_id = ? ORDER BY created_at DESC LIMIT 200",
    )
    .bind(userId)
    .all<RawGameRow>();
  return (results ?? []).map((r) => serializeGame(r, false));
}

export async function getGameRow(db: D1Database, userId: string, id: string) {
  const row = await db
    .prepare("SELECT * FROM games WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .first<RawGameRow>();
  return row ? serializeGame(row, true) : null;
}

export async function createGameRow(
  db: D1Database,
  userId: string,
  input: {
    type: "training" | "analysis";
    title: string;
    pgn: string;
    result?: string | undefined;
    userColor?: "w" | "b" | null | undefined;
    bandId?: string | null | undefined;
    bandLabel?: string | null | undefined;
    summary?: Record<string, unknown> | null | undefined;
  },
) {
  let summaryJson: string | null = null;
  if (input.summary) {
    const serialized = JSON.stringify(input.summary);
    if (serialized.length <= MAX_SUMMARY_LENGTH) summaryJson = serialized;
  }
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  await db
    .prepare(
      "INSERT INTO games (id, user_id, type, title, pgn, result, user_color, band_id, band_label, summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      id,
      userId,
      input.type,
      input.title,
      input.pgn,
      input.result ?? "*",
      input.userColor ?? null,
      input.bandId ?? null,
      input.bandLabel ?? null,
      summaryJson,
      createdAt,
    )
    .run();
  return getGameRow(db, userId, id);
}

export async function renameGameRow(db: D1Database, userId: string, id: string, title: string) {
  await db
    .prepare("UPDATE games SET title = ? WHERE id = ? AND user_id = ?")
    .bind(title, id, userId)
    .run();
  return getGameRow(db, userId, id);
}

export async function deleteGameRow(db: D1Database, userId: string, id: string) {
  await db.prepare("DELETE FROM games WHERE id = ? AND user_id = ?").bind(id, userId).run();
}

export async function listOpeningProgressRows(db: D1Database, userId: string) {
  const { results } = await db
    .prepare("SELECT * FROM opening_progress WHERE user_id = ?")
    .bind(userId)
    .all<RawOpeningRow>();
  return (results ?? []).map((r) => ({
    openingKey: r.opening_key,
    eco: r.eco,
    name: r.name,
    attempts: r.attempts,
    correct: r.correct,
    streak: r.streak,
    bestStreak: r.best_streak,
    mastered: r.mastered === 1,
    lastPracticedAt: r.last_practiced_at,
  }));
}

export async function recordOpeningProgressRow(
  db: D1Database,
  userId: string,
  input: {
    openingKey: string;
    eco?: string | null | undefined;
    name: string;
    correct: boolean;
    mastered?: boolean | undefined;
  },
) {
  const correct = input.correct ? 1 : 0;
  const mastered = input.mastered ? 1 : 0;
  await db
    .prepare(
      `INSERT INTO opening_progress (user_id, opening_key, eco, name, attempts, correct, streak, best_streak, mastered, last_practiced_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, opening_key) DO UPDATE SET
         eco = excluded.eco,
         name = excluded.name,
         attempts = opening_progress.attempts + 1,
         correct = opening_progress.correct + excluded.correct,
         streak = CASE WHEN excluded.correct = 1 THEN opening_progress.streak + 1 ELSE 0 END,
         best_streak = MAX(opening_progress.best_streak, CASE WHEN excluded.correct = 1 THEN opening_progress.streak + 1 ELSE 0 END),
         mastered = CASE WHEN excluded.mastered = 1 OR (CASE WHEN excluded.correct = 1 THEN opening_progress.streak + 1 ELSE 0 END) >= 3 THEN 1 ELSE opening_progress.mastered END,
         last_practiced_at = excluded.last_practiced_at`,
    )
    .bind(
      userId,
      input.openingKey,
      input.eco ?? null,
      input.name,
      correct,
      correct,
      correct,
      mastered,
      Date.now(),
    )
    .run();
}

export async function listDrillRows(db: D1Database, userId: string) {
  const { results } = await db
    .prepare(
      "SELECT * FROM blunder_drills WHERE user_id = ? ORDER BY mastered ASC, next_due_at ASC, win_loss DESC LIMIT 500",
    )
    .bind(userId)
    .all<RawDrillRow>();
  const now = Date.now();
  const drills = (results ?? []).map(serializeDrill);
  const due = drills.filter((d) => !d.mastered && d.nextDueAt <= now).length;
  const mastered = drills.filter((d) => d.mastered).length;
  const att = drills.reduce((a, d) => a + d.attempts, 0);
  const cor = drills.reduce((a, d) => a + d.correct, 0);
  return {
    drills,
    stats: {
      total: drills.length,
      due,
      mastered,
      accuracy: att ? Math.round((cor / att) * 100) : null,
    },
  };
}

export async function getDrillRow(db: D1Database, userId: string, id: string) {
  return db
    .prepare("SELECT * FROM blunder_drills WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .first<RawDrillRow>();
}

export async function harvestDrillRows(
  db: D1Database,
  userId: string,
  payload: {
    gameId?: string | null | undefined;
    source: "analysis" | "training" | "chesscom";
    title: string;
    openingName?: string | null | undefined;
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
      category?: "hanging" | "tactics" | "opening" | "endgame" | "conversion" | "time" | undefined;
    }>;
  },
) {
  const now = Date.now();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO blunder_drills
       (id, user_id, game_id, source, title, ply, fen_before, played_san, played_uci, best_san, best_uci, color, classification, win_loss, opening_name, category, attempts, correct, streak, mastered, next_due_at, last_practiced_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, NULL, ?)`,
  );
  const batch: D1PreparedStatement[] = [];
  for (const item of payload.items) {
    const normFen = item.fenBefore.split(/\s+/).slice(0, 4).join(" ");
    const id = await sha256Short(`${userId}|${normFen}|${item.bestUci.slice(0, 4)}`, 20);
    batch.push(
      stmt.bind(
        id,
        userId,
        payload.gameId ?? null,
        payload.source,
        payload.title,
        item.ply,
        item.fenBefore,
        item.playedSan,
        item.playedUci,
        item.bestSan,
        item.bestUci,
        item.color,
        item.classification,
        item.winLoss,
        payload.openingName ?? null,
        item.category ?? "tactics",
        now,
        now,
      ),
    );
  }
  if (!batch.length) return 0;
  const res = await db.batch(batch);
  return res.reduce((acc, r) => acc + (r.meta?.changes ?? 0), 0);
}

export async function recordDrillAttemptRow(
  db: D1Database,
  userId: string,
  id: string,
  correct: boolean,
) {
  const row = await getDrillRow(db, userId, id);
  if (!row) return null;
  const now = Date.now();
  const nextStreak = correct ? row.streak + 1 : 0;
  const mastered =
    correct && nextStreak >= 3 ? 1 : row.mastered === 1 && !correct ? 0 : row.mastered;
  const dayMs = 24 * 60 * 60 * 1000;
  const nextDueAt = !correct
    ? now
    : nextStreak === 1
      ? now + dayMs
      : nextStreak === 2
        ? now + 3 * dayMs
        : now + 7 * dayMs;
  await db
    .prepare(
      "UPDATE blunder_drills SET attempts = attempts + 1, correct = correct + ?, streak = ?, mastered = ?, next_due_at = ?, last_practiced_at = ? WHERE id = ? AND user_id = ?",
    )
    .bind(correct ? 1 : 0, nextStreak, mastered, nextDueAt, now, id, userId)
    .run();
  const updated = await getDrillRow(db, userId, id);
  return updated ? serializeDrill(updated) : null;
}

export async function deleteDrillRow(db: D1Database, userId: string, id: string) {
  await db
    .prepare("DELETE FROM blunder_drills WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .run();
}

export async function getWeaknessScanRow(db: D1Database, userId: string, username: string) {
  const row = await db
    .prepare("SELECT * FROM weakness_scans WHERE user_id = ? AND username = ?")
    .bind(userId, username)
    .first<RawWeaknessRow>();
  if (!row) {
    return {
      username,
      scannedIds: [] as string[],
      report: null,
      targetCount: 100,
      updatedAt: null,
    };
  }
  let scannedIds: string[] = [];
  let report: unknown = null;
  try {
    scannedIds = JSON.parse(row.scanned_ids_json || "[]") as string[];
  } catch {
    scannedIds = [];
  }
  try {
    report = JSON.parse(row.report_json || "null");
  } catch {
    report = null;
  }
  return {
    username,
    scannedIds,
    report,
    targetCount: row.target_count,
    updatedAt: row.updated_at,
  };
}

export async function saveWeaknessScanRow(
  db: D1Database,
  userId: string,
  input: {
    username: string;
    targetCount: number;
    scannedIds: string[];
    report: unknown;
  },
) {
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO weakness_scans (user_id, username, target_count, scanned_ids_json, report_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, username) DO UPDATE SET
         target_count = excluded.target_count,
         scanned_ids_json = excluded.scanned_ids_json,
         report_json = excluded.report_json,
         updated_at = excluded.updated_at`,
    )
    .bind(
      userId,
      input.username.toLowerCase(),
      input.targetCount,
      JSON.stringify(input.scannedIds),
      JSON.stringify(input.report ?? null),
      now,
    )
    .run();
  return now;
}

export async function deleteWeaknessScanRow(db: D1Database, userId: string, username: string) {
  await db
    .prepare("DELETE FROM weakness_scans WHERE user_id = ? AND username = ?")
    .bind(userId, username.toLowerCase())
    .run();
}
