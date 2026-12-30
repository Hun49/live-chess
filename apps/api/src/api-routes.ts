import { createAuth } from "@repo/auth";
import { Hono } from "hono";
import { admin } from "./routes/admin.js";
import { chesscom } from "./routes/chesscom.js";
import { drills } from "./routes/drills.js";
import { feedback } from "./routes/feedback.js";
import { games } from "./routes/games.js";
import { health } from "./routes/health.js";
import { openings } from "./routes/openings.js";
import { telemetry } from "./routes/telemetry.js";
import { ttsProxy } from "./routes/tts.js";
import { weakness } from "./routes/weakness.js";
import type { AppEnv } from "./types.js";

export const apiRoutes = new Hono<AppEnv>()
  .all("/auth/*", (c) => createAuth(c.env, c.req.url).handler(c.req.raw))
  .route("/health", health)
  .route("/games", games)
  .route("/chesscom", chesscom)
  .route("/openings", openings)
  .route("/drills", drills)
  .route("/weakness-scan", weakness)
  .route("/telemetry", telemetry)
  .route("/feedback", feedback)
  .route("/admin", admin)
  .route("/tts-model", ttsProxy);

export const rpcRouter = new Hono<AppEnv>().route("/api", apiRoutes);
export type AppType = typeof rpcRouter;
