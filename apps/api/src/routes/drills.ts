import { zValidator } from "@hono/zod-validator";
import { deleteDrillRow, harvestDrillRows, listDrillRows, recordDrillAttemptRow } from "@repo/db";
import { drillAttemptSchema, harvestDrillsSchema, idParamSchema } from "@repo/shared";
import { Hono } from "hono";
import { notFound } from "../lib/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { apiRateLimit } from "../middleware/rate-limit.js";
import type { AppEnv } from "../types.js";

export const drills = new Hono<AppEnv>()
  .use("*", requireAuth())
  .get("/", async (c) => {
    const data = await listDrillRows(c.env.DB, c.get("user").id);
    return c.json(data);
  })
  .post(
    "/harvest",
    apiRateLimit({ scope: "drills:harvest", max: 30, windowMs: 60_000, keyBy: "user-or-ip" }),
    zValidator("json", harvestDrillsSchema),
    async (c) => {
      const added = await harvestDrillRows(c.env.DB, c.get("user").id, c.req.valid("json"));
      return c.json({ added });
    },
  )
  .post(
    "/:id/attempt",
    apiRateLimit({ scope: "drills:attempt", max: 120, windowMs: 60_000, keyBy: "user-or-ip" }),
    zValidator("param", idParamSchema),
    zValidator("json", drillAttemptSchema),
    async (c) => {
      const { id } = c.req.valid("param");
      const { correct } = c.req.valid("json");
      const drill = await recordDrillAttemptRow(c.env.DB, c.get("user").id, id, correct);
      if (!drill) throw notFound("Drill not found");
      return c.json({ drill });
    },
  )
  .delete("/:id", zValidator("param", idParamSchema), async (c) => {
    const { id } = c.req.valid("param");
    await deleteDrillRow(c.env.DB, c.get("user").id, id);
    return c.json({ ok: true as const });
  });
