import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { apiRoutes } from "./api-routes.js";
import { assertBindings, isAllowedOrigin } from "./lib/env.js";
import { onError } from "./middleware/error.js";
import { apiRateLimit } from "./middleware/rate-limit.js";
import { requestId } from "./middleware/request-id.js";
import { appSecurityHeaders } from "./middleware/security.js";
import { engine } from "./routes/engine.js";
import { handleEdgeSsr, handleLlmsTxt, handleRobotsTxt, handleSitemapXml } from "./routes/seo.js";
import type { AppEnv } from "./types.js";

const MAX_BODY_BYTES = 1_500_000;

export function createApp() {
  return new Hono<AppEnv>()
    .use("*", requestId())
    .use("*", appSecurityHeaders())
    .use(
      "/api/*",
      cors({
        origin: (origin, c) =>
          origin && isAllowedOrigin(origin, c.env, c.req.url) ? origin : undefined,
        credentials: true,
        allowHeaders: ["Content-Type", "Authorization", "Cookie", "X-Request-Id"],
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        exposeHeaders: ["Set-Cookie", "X-Request-Id", "X-RateLimit-Limit", "X-RateLimit-Remaining"],
      }),
    )
    .use("/api/*", async (c, next) => {
      assertBindings(c.env);
      const origin = c.req.header("Origin");
      if (origin !== undefined && !isAllowedOrigin(origin, c.env, c.req.url)) {
        return c.json(
          {
            error: {
              code: "FORBIDDEN",
              message: "Origin not allowed",
              requestId: c.get("requestId"),
            },
          },
          403,
        );
      }
      await next();
    })
    .use(
      "/api/*",
      bodyLimit({
        maxSize: MAX_BODY_BYTES,
        onError: (c) =>
          c.json(
            {
              error: {
                code: "PAYLOAD_TOO_LARGE",
                message: "Request payload exceeds limit.",
                requestId: c.get("requestId"),
              },
            },
            413,
          ),
      }),
    )
    .use("/api/*", apiRateLimit({ scope: "api:global", max: 240, windowMs: 60_000, keyBy: "ip" }))
    .onError(onError)
    .route("/engine", engine)
    .route("/api", apiRoutes)
    .on(["GET", "HEAD"], "/robots.txt", handleRobotsTxt)
    .on(["GET", "HEAD"], "/sitemap.xml", handleSitemapXml)
    .on(["GET", "HEAD"], "/llms.txt", handleLlmsTxt)
    .on(["GET", "HEAD"], "/", handleEdgeSsr)
    .on(["GET", "HEAD"], "/analyze", handleEdgeSsr)
    .on(["GET", "HEAD"], "/analyze/", handleEdgeSsr)
    .on(["GET", "HEAD"], "/train", handleEdgeSsr)
    .on(["GET", "HEAD"], "/train/", handleEdgeSsr)
    .on(["GET", "HEAD"], "/drills", handleEdgeSsr)
    .on(["GET", "HEAD"], "/drills/", handleEdgeSsr)
    .on(["GET", "HEAD"], "/openings", handleEdgeSsr)
    .on(["GET", "HEAD"], "/openings/", handleEdgeSsr)
    .on(["GET", "HEAD"], "/openings/*", handleEdgeSsr)
    .on(["GET", "HEAD"], "/setup", handleEdgeSsr)
    .on(["GET", "HEAD"], "/setup/", handleEdgeSsr)
    .on(["GET", "HEAD"], "/history", handleEdgeSsr)
    .on(["GET", "HEAD"], "/history/", handleEdgeSsr)
    .on(["GET", "HEAD"], "/settings", handleEdgeSsr)
    .on(["GET", "HEAD"], "/settings/", handleEdgeSsr)
    .all("/api/*", (c) =>
      c.json(
        {
          error: {
            code: "NOT_FOUND",
            message: "Route not found",
            requestId: c.get("requestId"),
          },
        },
        404,
      ),
    )
    .all("*", (c) => c.env.ASSETS.fetch(c.req.raw));
}

export const app = createApp();
export type { AppType } from "./api-routes.js";
