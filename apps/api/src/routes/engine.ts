import { Hono } from "hono";
import type { AppEnv } from "../types.js";

const R2_WASM_ALLOWLIST = new Set(["stockfish-19.wasm", "stockfish-19-single.wasm"]);

function engineHeaders(etag?: string): Headers {
  const headers = new Headers();
  headers.set("Content-Type", "application/wasm");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("Accept-Ranges", "bytes");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "credentialless");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  if (etag) headers.set("ETag", etag);
  return headers;
}

export const engine = new Hono<AppEnv>().get("/:file", async (c) => {
  const file = c.req.param("file");
  if (!R2_WASM_ALLOWLIST.has(file)) {
    return c.env.ASSETS.fetch(c.req.raw);
  }

  const rangeHeader = c.req.header("range");
  const ifNoneMatch = c.req.header("if-none-match");

  const obj = rangeHeader
    ? await c.env.ENGINE_BUCKET.get(`engine/${file}`, { range: c.req.raw.headers })
    : await c.env.ENGINE_BUCKET.get(`engine/${file}`);

  if (!obj) {
    return c.text("Engine binary not found in R2", 404);
  }

  if (!rangeHeader && obj.httpEtag && ifNoneMatch === obj.httpEtag) {
    return new Response(null, {
      status: 304,
      headers: engineHeaders(obj.httpEtag),
    });
  }

  const headers = engineHeaders(obj.httpEtag);
  obj.writeHttpMetadata(headers);
  headers.set("Content-Type", "application/wasm");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("Accept-Ranges", "bytes");

  if (rangeHeader && obj.range && "offset" in obj.range && "length" in obj.range) {
    const start = obj.range.offset ?? 0;
    const len = obj.range.length ?? obj.size - start;
    const end = Math.max(start, start + len - 1);
    headers.set("Content-Range", `bytes ${start}-${end}/${obj.size}`);
    headers.set("Content-Length", String(len));
    return new Response(obj.body, { status: 206, headers });
  }

  headers.set("Content-Length", String(obj.size));
  return new Response(obj.body, { status: 200, headers });
});
