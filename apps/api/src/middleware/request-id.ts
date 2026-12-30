import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../types.js";

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

export function requestId() {
  return createMiddleware<AppEnv>(async (c, next) => {
    const incoming = c.req.header("x-request-id");
    const id = incoming && SAFE_ID_RE.test(incoming) ? incoming : crypto.randomUUID();
    c.set("requestId", id);
    await next();
    c.header("X-Request-Id", id);
  });
}
