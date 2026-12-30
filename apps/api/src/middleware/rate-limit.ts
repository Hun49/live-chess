import { consumeApiRateLimit } from "@repo/db";
import { createMiddleware } from "hono/factory";
import { log } from "../lib/logger.js";
import type { AppEnv } from "../types.js";

export function apiRateLimit(opts: {
  scope: string;
  max: number;
  windowMs: number;
  keyBy?: "ip" | "user-or-ip";
}) {
  return createMiddleware<AppEnv>(async (c, next) => {
    // Allow internal unit tests that explicitly opt into bypassing only when never set in prod
    const ip =
      c.req.header("cf-connecting-ip") ??
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
      "local";
    const user = c.get("user") as { id?: string } | undefined;
    const subject = opts.keyBy === "user-or-ip" && user?.id ? `u:${user.id}` : `ip:${ip}`;
    const key = `${opts.scope}:${subject}`;

    try {
      const result = await consumeApiRateLimit(c.env.DB, key, opts.max, opts.windowMs);
      c.header("X-RateLimit-Limit", String(opts.max));
      c.header("X-RateLimit-Remaining", String(Math.max(0, opts.max - result.count)));
      if (!result.allowed) {
        c.header("Retry-After", String(result.retryAfterSec));
        return c.json(
          {
            error: {
              code: "RATE_LIMITED",
              message: "Too many requests. Please slow down.",
              requestId: c.get("requestId"),
            },
          },
          429,
        );
      }
    } catch (err) {
      // Fail open on transient D1 error while logging loudly so app stays available
      log("warn", "Rate limiter skipped due to storage error", {
        scope: opts.scope,
        message: err instanceof Error ? err.message : "unknown",
      });
    }

    await next();
  });
}
