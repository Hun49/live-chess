import { zValidator } from "@hono/zod-validator";
import { createAuth } from "@repo/auth";
import { insertTelemetryEvent } from "@repo/db";
import { telemetryEventSchema } from "@repo/shared";
import { Hono } from "hono";
import { apiRateLimit } from "../middleware/rate-limit.js";
import type { AppEnv } from "../types.js";

export const telemetry = new Hono<AppEnv>().post(
  "/event",
  apiRateLimit({ scope: "telemetry", max: 120, windowMs: 60_000, keyBy: "ip" }),
  zValidator("json", telemetryEventSchema),
  async (c) => {
    const body = c.req.valid("json");
    let userId: string | null = null;
    try {
      const auth = createAuth(c.env, c.req.url);
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      userId = session?.user.id ?? null;
    } catch {
      userId = null;
    }
    await insertTelemetryEvent(c.env.DB, userId, {
      ...body,
      userAgent: c.req.header("user-agent") ?? null,
    });
    return c.json({ ok: true as const }, 201);
  },
);
