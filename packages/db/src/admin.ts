import type { D1Database } from "@cloudflare/workers-types";

export interface TelemetryEventInput {
  eventType:
    | "page_view"
    | "interaction"
    | "engine"
    | "tts"
    | "error"
    | "sync"
    | "analysis"
    | "drill"
    | "opening";
  level: "info" | "warn" | "error";
  name: string;
  route?: string | null | undefined;
  meta?: Record<string, unknown> | null | undefined;
  userAgent?: string | null | undefined;
  viewport?: string | null | undefined;
}

export async function isUserAdmin(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT role FROM admin_grants WHERE user_id = ? LIMIT 1")
    .bind(userId)
    .first<{ role: string }>();
  return !!row && (row.role === "admin" || row.role === "superadmin");
}

export async function grantAdminRole(
  db: D1Database,
  userId: string,
  role = "admin",
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO admin_grants (user_id, role, granted_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET role = excluded.role",
    )
    .bind(userId, role, Date.now())
    .run();
}

export async function insertTelemetryEvent(
  db: D1Database,
  userId: string | null,
  input: TelemetryEventInput,
): Promise<void> {
  const metaJson = input.meta ? JSON.stringify(input.meta).slice(0, 4000) : null;
  await db
    .prepare(
      `INSERT INTO telemetry_events (id, user_id, event_type, level, name, route, meta_json, user_agent, viewport, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      userId,
      input.eventType,
      input.level,
      input.name.slice(0, 120),
      input.route ? input.route.slice(0, 160) : null,
      metaJson,
      input.userAgent ? input.userAgent.slice(0, 220) : null,
      input.viewport ? input.viewport.slice(0, 32) : null,
      Date.now(),
    )
    .run();
}

export async function insertUserFeedback(
  db: D1Database,
  userId: string | null,
  input: {
    category: "bug" | "ux" | "idea" | "general";
    rating?: number | null | undefined;
    message: string;
    route?: string | null | undefined;
  },
) {
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  await db
    .prepare(
      `INSERT INTO user_feedback (id, user_id, category, rating, message, route, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
    )
    .bind(
      id,
      userId,
      input.category,
      input.rating ?? null,
      input.message.slice(0, 2000),
      input.route ? input.route.slice(0, 160) : null,
      createdAt,
    )
    .run();
  return { id, createdAt, status: "open" as const };
}

export async function getAdminOverview(db: D1Database) {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const since24h = now - dayMs;
  const since7d = now - 7 * dayMs;
  const since14d = now - 14 * dayMs;

  const [
    totalUsers,
    guestUsers,
    registeredUsers,
    active24h,
    active7d,
    linkedProfiles,
    totalGames,
    totalDrills,
    masteredDrills,
    errors24h,
    openFeedback,
    recentSeries,
    topRoutes,
  ] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS c FROM "user"').first<{ c: number }>(),
    db.prepare('SELECT COUNT(*) AS c FROM "user" WHERE isAnonymous = 1').first<{ c: number }>(),
    db
      .prepare('SELECT COUNT(*) AS c FROM "user" WHERE COALESCE(isAnonymous, 0) = 0')
      .first<{ c: number }>(),
    db
      .prepare(
        `SELECT COUNT(DISTINCT user_id) AS c FROM (
           SELECT userId AS user_id FROM "session" WHERE updatedAt >= ?
           UNION
           SELECT user_id FROM telemetry_events WHERE user_id IS NOT NULL AND created_at >= ?
         )`,
      )
      .bind(since24h, since24h)
      .first<{ c: number }>(),
    db
      .prepare(
        `SELECT COUNT(DISTINCT user_id) AS c FROM (
           SELECT userId AS user_id FROM "session" WHERE updatedAt >= ?
           UNION
           SELECT user_id FROM telemetry_events WHERE user_id IS NOT NULL AND created_at >= ?
         )`,
      )
      .bind(since7d, since7d)
      .first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM chesscom_profiles").first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM games").first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM blunder_drills").first<{ c: number }>(),
    db
      .prepare("SELECT COUNT(*) AS c FROM blunder_drills WHERE mastered = 1")
      .first<{ c: number }>(),
    db
      .prepare(
        "SELECT COUNT(*) AS c FROM telemetry_events WHERE level = 'error' AND created_at >= ?",
      )
      .bind(since24h)
      .first<{ c: number }>(),
    db
      .prepare("SELECT COUNT(*) AS c FROM user_feedback WHERE status = 'open'")
      .first<{ c: number }>(),
    db
      .prepare(
        `SELECT
           strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day,
           COUNT(*) AS events,
           SUM(CASE WHEN level = 'error' THEN 1 ELSE 0 END) AS errors
         FROM telemetry_events
         WHERE created_at >= ?
         GROUP BY day
         ORDER BY day ASC`,
      )
      .bind(since14d)
      .all<{ day: string; events: number; errors: number }>(),
    db
      .prepare(
        `SELECT route, COUNT(*) AS views
         FROM telemetry_events
         WHERE event_type = 'page_view' AND route IS NOT NULL AND created_at >= ?
         GROUP BY route
         ORDER BY views DESC
         LIMIT 8`,
      )
      .bind(since7d)
      .all<{ route: string; views: number }>(),
  ]);

  return {
    kpis: {
      totalUsers: totalUsers?.c ?? 0,
      guestUsers: guestUsers?.c ?? 0,
      registeredUsers: registeredUsers?.c ?? 0,
      active24h: active24h?.c ?? 0,
      active7d: active7d?.c ?? 0,
      linkedProfiles: linkedProfiles?.c ?? 0,
      totalGames: totalGames?.c ?? 0,
      totalDrills: totalDrills?.c ?? 0,
      masteredDrills: masteredDrills?.c ?? 0,
      errors24h: errors24h?.c ?? 0,
      openFeedback: openFeedback?.c ?? 0,
    },
    series14d: recentSeries.results ?? [],
    topRoutes: topRoutes.results ?? [],
  };
}

export async function listAdminUsers(db: D1Database, limit = 100) {
  const cap = Math.max(1, Math.min(200, limit));
  const { results } = await db
    .prepare(
      `SELECT
         u.id,
         u.name,
         u.email,
         u.isAnonymous,
         u.createdAt,
         a.role AS adminRole,
         (SELECT COUNT(*) FROM games g WHERE g.user_id = u.id) AS gameCount,
         (SELECT COUNT(*) FROM blunder_drills d WHERE d.user_id = u.id) AS drillCount,
         (SELECT COUNT(*) FROM chesscom_profiles p WHERE p.user_id = u.id) AS profileCount,
         (SELECT MAX(s.updatedAt) FROM "session" s WHERE s.userId = u.id) AS lastActiveAt
       FROM "user" u
       LEFT JOIN admin_grants a ON a.user_id = u.id
       ORDER BY u.createdAt DESC
       LIMIT ?`,
    )
    .bind(cap)
    .all<{
      id: string;
      name: string;
      email: string;
      isAnonymous: number | null;
      createdAt: string | number;
      adminRole: string | null;
      gameCount: number;
      drillCount: number;
      profileCount: number;
      lastActiveAt: string | number | null;
    }>();

  return (results ?? []).map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    isAnonymous: u.isAnonymous === 1,
    isAdmin: !!u.adminRole,
    adminRole: u.adminRole,
    gameCount: u.gameCount,
    drillCount: u.drillCount,
    profileCount: u.profileCount,
    createdAt: typeof u.createdAt === "number" ? u.createdAt : Date.parse(String(u.createdAt)) || 0,
    lastActiveAt:
      u.lastActiveAt === null
        ? null
        : typeof u.lastActiveAt === "number"
          ? u.lastActiveAt
          : Date.parse(String(u.lastActiveAt)) || null,
  }));
}

export async function deleteAdminUser(db: D1Database, userId: string): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM games WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM blunder_drills WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM opening_progress WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM chesscom_games WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM chesscom_archives WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM chesscom_profiles WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM weakness_scans WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM admin_grants WHERE user_id = ?").bind(userId),
    db.prepare('DELETE FROM "user" WHERE id = ?').bind(userId),
  ]);
}

export async function listAdminChessComAccounts(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT
         p.user_id,
         u.name AS owner_name,
         u.email AS owner_email,
         p.username,
         p.display_name,
         p.is_main,
         p.avatar_url,
         p.rating_rapid,
         p.rating_blitz,
         p.rating_bullet,
         p.last_synced_at,
         p.backfill_done,
         p.backfill_cursor,
         (SELECT COUNT(*) FROM chesscom_games g WHERE g.user_id = p.user_id AND g.username = p.username) AS game_count
       FROM chesscom_profiles p
       LEFT JOIN "user" u ON u.id = p.user_id
       ORDER BY p.is_main DESC, p.last_synced_at DESC
       LIMIT 200`,
    )
    .all<{
      user_id: string;
      owner_name: string | null;
      owner_email: string | null;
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
      game_count: number;
    }>();

  return (results ?? []).map((r) => ({
    userId: r.user_id,
    ownerName: r.owner_name ?? "Guest",
    ownerEmail: r.owner_email ?? "",
    username: r.username,
    displayName: r.display_name,
    isMain: r.is_main === 1,
    avatarUrl: r.avatar_url,
    ratings: { rapid: r.rating_rapid, blitz: r.rating_blitz, bullet: r.rating_bullet },
    lastSyncedAt: r.last_synced_at,
    backfillDone: r.backfill_done === 1,
    backfillCursor: r.backfill_cursor,
    gameCount: r.game_count,
  }));
}

export async function listAdminEvents(
  db: D1Database,
  opts: {
    level?: string | undefined;
    eventType?: string | undefined;
    limit?: number | undefined;
  } = {},
) {
  const cap = Math.max(1, Math.min(200, opts.limit ?? 100));
  const clauses: string[] = [];
  const binds: (string | number)[] = [];
  if (opts.level && ["info", "warn", "error"].includes(opts.level)) {
    clauses.push("e.level = ?");
    binds.push(opts.level);
  }
  if (opts.eventType) {
    clauses.push("e.event_type = ?");
    binds.push(opts.eventType);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const { results } = await db
    .prepare(
      `SELECT e.*, u.name AS user_name
       FROM telemetry_events e
       LEFT JOIN "user" u ON u.id = e.user_id
       ${where}
       ORDER BY e.created_at DESC
       LIMIT ?`,
    )
    .bind(...binds, cap)
    .all<{
      id: string;
      user_id: string | null;
      user_name: string | null;
      event_type: string;
      level: string;
      name: string;
      route: string | null;
      meta_json: string | null;
      user_agent: string | null;
      viewport: string | null;
      created_at: number;
    }>();

  return (results ?? []).map((e) => {
    let meta: Record<string, unknown> | null = null;
    try {
      meta = e.meta_json ? (JSON.parse(e.meta_json) as Record<string, unknown>) : null;
    } catch {
      meta = null;
    }
    return {
      id: e.id,
      userId: e.user_id,
      userName: e.user_name ?? "Anonymous",
      eventType: e.event_type,
      level: e.level,
      name: e.name,
      route: e.route,
      meta,
      userAgent: e.user_agent,
      viewport: e.viewport,
      createdAt: e.created_at,
    };
  });
}

export async function listAdminFeedback(db: D1Database, status?: string) {
  const valid = status && ["open", "reviewed", "resolved"].includes(status) ? status : null;
  const where = valid ? "WHERE f.status = ?" : "";
  const stmt = db.prepare(
    `SELECT f.*, u.name AS user_name, u.email AS user_email
     FROM user_feedback f
     LEFT JOIN "user" u ON u.id = f.user_id
     ${where}
     ORDER BY f.created_at DESC
     LIMIT 200`,
  );
  const res = valid
    ? await stmt.bind(valid).all<Record<string, unknown>>()
    : await stmt.all<Record<string, unknown>>();
  return (res.results ?? []).map((f) => ({
    id: String(f.id),
    userId: (f.user_id as string | null) ?? null,
    userName: (f.user_name as string | null) ?? "Anonymous",
    userEmail: (f.user_email as string | null) ?? "",
    category: String(f.category ?? "general"),
    rating: (f.rating as number | null) ?? null,
    message: String(f.message ?? ""),
    route: (f.route as string | null) ?? null,
    status: String(f.status ?? "open"),
    createdAt: Number(f.created_at ?? 0),
  }));
}

export async function updateFeedbackStatus(
  db: D1Database,
  id: string,
  status: "open" | "reviewed" | "resolved",
) {
  await db.prepare("UPDATE user_feedback SET status = ? WHERE id = ?").bind(status, id).run();
}
