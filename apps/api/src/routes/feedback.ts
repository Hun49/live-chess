import { zValidator } from "@hono/zod-validator";
import { createAuth } from "@repo/auth";
import { insertUserFeedback } from "@repo/db";
import { feedbackInputSchema } from "@repo/shared";
import { Hono } from "hono";
import { apiRateLimit } from "../middleware/rate-limit.js";
import type { AppEnv } from "../types.js";

export const feedback = new Hono<AppEnv>().post(
  "/",
  apiRateLimit({ scope: "feedback", max: 10, windowMs: 60_000, keyBy: "ip" }),
  zValidator("json", feedbackInputSchema),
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
    const created = await insertUserFeedback(c.env.DB, userId, body);
    return c.json({ feedback: created }, 201);
  },
);
