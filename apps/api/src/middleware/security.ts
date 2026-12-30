import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../types.js";

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://images.chesscomfiles.com https://*.chess.com",
  "media-src 'self' blob: data:",
  "connect-src 'self' https://huggingface.co https://*.hf.co https://*.huggingface.co https://cdn.jsdelivr.net",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

export function appSecurityHeaders() {
  return createMiddleware<AppEnv>(async (c, next) => {
    await next();
    c.header("Cross-Origin-Opener-Policy", "same-origin");
    c.header("Cross-Origin-Embedder-Policy", "credentialless");
    c.header("Cross-Origin-Resource-Policy", "same-origin");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    if (c.req.url.startsWith("https://")) {
      c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    if (!c.res.headers.has("Content-Security-Policy")) {
      c.header("Content-Security-Policy", CSP);
    }
    if (
      c.req.path.startsWith("/api/") &&
      !c.req.path.startsWith("/api/tts-model/") &&
      !c.res.headers.has("Cache-Control")
    ) {
      c.header("Cache-Control", "no-store");
    }
  });
}
