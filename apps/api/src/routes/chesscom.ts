import { zValidator } from "@hono/zod-validator";
import {
  deleteProfileD1,
  getPersonalExplorerD1,
  getRecentGamesBatchD1,
  getSyncedGamePgnD1,
  listProfilesD1,
  listSyncedGamesD1,
  setMainProfileD1,
  syncProfileHeadD1,
} from "@repo/db";
import {
  chessComGameQuerySchema,
  chessComGamesQuerySchema,
  chessComSyncSchema,
  explorerQuerySchema,
  gamesBatchQuerySchema,
  usernameParamSchema,
} from "@repo/shared";
import { Hono } from "hono";
import { AppError, notFound } from "../lib/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { apiRateLimit } from "../middleware/rate-limit.js";
import type { AppEnv } from "../types.js";

export const chesscom = new Hono<AppEnv>()
  .use("*", requireAuth())
  .get("/profiles", async (c) => {
    const data = await listProfilesD1(c.env.DB, c.get("user").id);
    return c.json(data);
  })
  .post(
    "/sync",
    apiRateLimit({ scope: "chesscom:sync", max: 10, windowMs: 60_000, keyBy: "user-or-ip" }),
    zValidator("json", chessComSyncSchema),
    async (c) => {
      const userId = c.get("user").id;
      const { username } = c.req.valid("json");
      try {
        const before = await listProfilesD1(c.env.DB, userId);
        const { profile, newlySynced, isNewProfile } = await syncProfileHeadD1(
          c.env.DB,
          userId,
          username,
        );
        const games = await listSyncedGamesD1(c.env.DB, userId, profile.username, { limit: 100 });
        return c.json({
          profile,
          newlySynced,
          isNewProfile,
          needsMainPrompt: !before.hasMain && !profile.isMain,
          ...games,
        });
      } catch (err) {
        const status = err && typeof err === "object" && "status" in err ? Number(err.status) : 502;
        const msg = err instanceof Error ? err.message : "Could not sync from Chess.com";
        throw new AppError(
          status === 400 || status === 404 ? status : 502,
          status === 400 ? "BAD_REQUEST" : status === 404 ? "NOT_FOUND" : "BAD_GATEWAY",
          msg,
        );
      }
    },
  )
  .post("/profiles/:username/set-main", zValidator("param", usernameParamSchema), async (c) => {
    const { username } = c.req.valid("param");
    const profile = await setMainProfileD1(c.env.DB, c.get("user").id, username);
    if (!profile) throw notFound("Profile not found");
    return c.json({ profile });
  })
  .delete("/profiles/:username", zValidator("param", usernameParamSchema), async (c) => {
    const { username } = c.req.valid("param");
    await deleteProfileD1(c.env.DB, c.get("user").id, username);
    return c.json({ ok: true as const });
  })
  .get("/games", zValidator("query", chessComGamesQuerySchema), async (c) => {
    const q = c.req.valid("query");
    const data = await listSyncedGamesD1(c.env.DB, c.get("user").id, q.username, {
      limit: q.limit,
      offset: q.offset,
      timeClass: q.timeClass,
    });
    return c.json(data);
  })
  .get("/game", zValidator("query", chessComGameQuerySchema), async (c) => {
    const q = c.req.valid("query");
    const game = await getSyncedGamePgnD1(c.env.DB, c.get("user").id, q.username, q.gameId);
    if (!game) throw notFound("Synced game not found");
    return c.json({ game });
  })
  .get("/explorer", zValidator("query", explorerQuerySchema), async (c) => {
    const q = c.req.valid("query");
    const userId = c.get("user").id;
    let username = q.username ?? "";
    if (!username) {
      const profs = (await listProfilesD1(c.env.DB, userId)).profiles;
      username = (profs.find((p) => p.isMain) ?? profs[0])?.username ?? "";
    }
    const moves = (q.moves ?? "")
      .split(",")
      .map((m) => m.trim())
      .filter(Boolean);
    const data = await getPersonalExplorerD1(c.env.DB, userId, username, {
      side: q.side ?? "all",
      moves,
    });
    return c.json(data);
  })
  .get("/games-batch", zValidator("query", gamesBatchQuerySchema), async (c) => {
    const q = c.req.valid("query");
    const userId = c.get("user").id;
    let username = q.username ?? "";
    if (!username) {
      const profs = (await listProfilesD1(c.env.DB, userId)).profiles;
      username = (profs.find((p) => p.isMain) ?? profs[0])?.username ?? "";
    }
    const data = await getRecentGamesBatchD1(c.env.DB, userId, username, q.limit ?? 100);
    return c.json(data);
  });
