import { zValidator } from "@hono/zod-validator";
import {
  deleteWeaknessScanRow,
  getWeaknessScanRow,
  listProfilesD1,
  saveWeaknessScanRow,
} from "@repo/db";
import { saveWeaknessScanSchema, weaknessQuerySchema } from "@repo/shared";
import { Hono } from "hono";
import { requireAuth } from "../middleware/auth.js";
import { apiRateLimit } from "../middleware/rate-limit.js";
import type { AppEnv } from "../types.js";

export const weakness = new Hono<AppEnv>()
  .use("*", requireAuth())
  .get("/", zValidator("query", weaknessQuerySchema), async (c) => {
    const userId = c.get("user").id;
    let username = c.req.valid("query").username?.toLowerCase() ?? "";
    if (!username) {
      const profs = (await listProfilesD1(c.env.DB, userId)).profiles;
      username = (profs.find((p) => p.isMain) ?? profs[0])?.username ?? "";
    }
    if (!username) {
      return c.json({
        username: null,
        scannedIds: [] as string[],
        report: null,
        targetCount: 100,
        updatedAt: null,
      });
    }
    const data = await getWeaknessScanRow(c.env.DB, userId, username);
    return c.json(data);
  })
  .post(
    "/",
    apiRateLimit({ scope: "weakness:write", max: 60, windowMs: 60_000, keyBy: "user-or-ip" }),
    zValidator("json", saveWeaknessScanSchema),
    async (c) => {
      const updatedAt = await saveWeaknessScanRow(c.env.DB, c.get("user").id, c.req.valid("json"));
      return c.json({ ok: true as const, updatedAt });
    },
  )
  .delete("/", zValidator("query", weaknessQuerySchema), async (c) => {
    const username = c.req.valid("query").username;
    if (username) {
      await deleteWeaknessScanRow(c.env.DB, c.get("user").id, username);
    }
    return c.json({ ok: true as const });
  });
