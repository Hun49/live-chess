import { pingDb } from "@repo/db";
import { Hono } from "hono";
import type { AppEnv } from "../types.js";

export const health = new Hono<AppEnv>().get("/", async (c) => {
  let db = false;
  try {
    db = await pingDb(c.env.DB);
  } catch {
    db = false;
  }
  return c.json(
    {
      ok: true as const,
      runtime: "cloudflare-workers",
      engine: "stockfish-19",
      db,
      time: Date.now(),
    },
    db ? 200 : 503,
  );
});
