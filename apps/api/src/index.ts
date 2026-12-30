import type { ExecutionContext, ScheduledEvent } from "@cloudflare/workers-types";
import { runScheduledSyncD1 } from "@repo/db";
import { app } from "./app.js";
import type { Bindings } from "./types.js";

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Bindings, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduledSyncD1(env.DB));
  },
};
