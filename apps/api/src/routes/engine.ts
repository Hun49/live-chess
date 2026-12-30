import { Hono } from "hono";
import type { AppEnv } from "../types.js";

const R2_WASM_ALLOWLIST = new Set(["stockfish-19.wasm", "stockfish-19-single.wasm"]);

export const engine = new Hono<AppEnv>().get("/:file", async (c) => {
  const file = c.req.param("file");
  if (!R2_WASM_ALLOWLIST.has(file)) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  const obj = await c.env.ENGINE_BUCKET.get(`engine/${file}`);
  if (!obj) {
    return c.text("Engine binary not found in R2", 404);
  }

  const ifNoneMatch = c.req.header("if-none-match");
  if (obj.httpEtag && ifNoneMatch === obj.httpEtag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: obj.httpEtag,
        "Cache-Control": "public, max-age=31536000, immutable",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "credentialless",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  }

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("Content-Type", "application/wasm");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "credentialless");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  if (obj.httpEtag) headers.set("ETag", obj.httpEtag);
  return new Response(obj.body, { headers });
});
