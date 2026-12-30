import { zValidator } from "@hono/zod-validator";
import { listOpeningProgressRows, recordOpeningProgressRow } from "@repo/db";
import { openingProgressInputSchema } from "@repo/shared";
import { Hono } from "hono";
import { requireAuth } from "../middleware/auth.js";
import { apiRateLimit } from "../middleware/rate-limit.js";
import type { AppEnv } from "../types.js";

export const openings = new Hono<AppEnv>()
  .use("*", requireAuth())
  .get("/progress", async (c) => {
    const progress = await listOpeningProgressRows(c.env.DB, c.get("user").id);
    return c.json({ progress });
  })
  .post(
    "/progress",
    apiRateLimit({ scope: "openings:write", max: 120, windowMs: 60_000, keyBy: "user-or-ip" }),
    zValidator("json", openingProgressInputSchema),
    async (c) => {
      await recordOpeningProgressRow(c.env.DB, c.get("user").id, c.req.valid("json"));
      return c.json({ ok: true as const });
    },
  );
