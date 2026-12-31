import { Hono } from "hono";
import type { AppEnv } from "../types.js";

const HF_MODEL_PREFIX = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/";
const ALLOWED_MODEL_FILE_RE =
  /^(config\.json|tokenizer\.json|tokenizer_config\.json|onnx\/[a-zA-Z0-9._-]+\.onnx|voices\/[a-zA-Z0-9_-]+\.bin)$/;
const EDGE_CACHE_CONTROL =
  "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=604800";

function withSecurityHeaders(base: Headers): Headers {
  base.set("Cache-Control", EDGE_CACHE_CONTROL);
  base.set("X-Content-Type-Options", "nosniff");
  base.set("Cross-Origin-Resource-Policy", "same-origin");
  base.set("Cross-Origin-Opener-Policy", "same-origin");
  base.set("Cross-Origin-Embedder-Policy", "credentialless");
  return base;
}

/**
 * Same-origin edge-cached proxy for Kokoro-82M ONNX files.
 * Uses Cloudflare caches.default so repeated voice model downloads hit the edge directly.
 */
export const ttsProxy = new Hono<AppEnv>().on(["GET", "HEAD"], "/*", async (c) => {
  const prefix = "/api/tts-model/";
  const relPath = c.req.path.startsWith(prefix) ? c.req.path.slice(prefix.length) : "";
  if (!ALLOWED_MODEL_FILE_RE.test(relPath)) {
    return c.json({ error: { code: "NOT_FOUND", message: "Model asset not allowed" } }, 404);
  }

  const edgeCache =
    typeof caches !== "undefined" && "default" in caches
      ? (caches as unknown as { default: Cache }).default
      : null;
  const cacheKey = new Request(c.req.url, { method: "GET" });

  if (edgeCache) {
    const cached = await edgeCache.match(cacheKey).catch(() => undefined);
    if (cached) {
      const etag = cached.headers.get("etag");
      if (etag && c.req.header("if-none-match") === etag) {
        return new Response(null, {
          status: 304,
          headers: withSecurityHeaders(new Headers({ ETag: etag })),
        });
      }
      const headers = withSecurityHeaders(new Headers(cached.headers));
      headers.set("X-Edge-Cache", "HIT");
      return new Response(c.req.method === "HEAD" ? null : cached.body, { status: 200, headers });
    }
  }

  const upstreamUrl = `${HF_MODEL_PREFIX}${relPath}`;
  const upstream = await fetch(upstreamUrl, {
    method: c.req.method,
    redirect: "follow",
    headers: {
      "User-Agent": "LiveChess-TTS-Proxy/2.0",
    },
  });

  if (!upstream.ok) {
    return c.json(
      {
        error: { code: "BAD_GATEWAY", message: `Upstream model fetch failed (${upstream.status})` },
      },
      502,
    );
  }

  const headers = withSecurityHeaders(new Headers());
  const contentType = upstream.headers.get("content-type");
  const contentLength = upstream.headers.get("content-length");
  const etag = upstream.headers.get("etag");
  if (contentType) headers.set("Content-Type", contentType);
  if (contentLength) headers.set("Content-Length", contentLength);
  if (etag) headers.set("ETag", etag);
  headers.set("X-Edge-Cache", "MISS");

  const res = new Response(c.req.method === "HEAD" ? null : upstream.body, {
    status: 200,
    headers,
  });

  // Cache GET responses in Cloudflare edge cache (safe if executionCtx is absent in unit tests)
  if (edgeCache && c.req.method === "GET") {
    const toCache = res.clone();
    const putPromise = edgeCache.put(cacheKey, toCache).catch(() => undefined);
    try {
      c.executionCtx.waitUntil(putPromise);
    } catch {
      /* no ExecutionContext in unit test runtime */
    }
  }

  return res;
});
