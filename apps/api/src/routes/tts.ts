import { Hono } from "hono";
import type { AppEnv } from "../types.js";

const HF_MODEL_PREFIX = "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/";
const ALLOWED_MODEL_FILE_RE =
  /^(config\.json|tokenizer\.json|tokenizer_config\.json|onnx\/[a-zA-Z0-9._-]+\.onnx|voices\/[a-zA-Z0-9_-]+\.bin)$/;

/**
 * Same-origin edge-cached proxy for Kokoro-82M ONNX files.
 * Avoids browser COEP/CORS redirect failures on HuggingFace while keeping strict SSRF allowlisting.
 */
export const ttsProxy = new Hono<AppEnv>().on(["GET", "HEAD"], "/*", async (c) => {
  const prefix = "/api/tts-model/";
  const relPath = c.req.path.startsWith(prefix) ? c.req.path.slice(prefix.length) : "";
  if (!ALLOWED_MODEL_FILE_RE.test(relPath)) {
    return c.json({ error: { code: "NOT_FOUND", message: "Model asset not allowed" } }, 404);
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

  const headers = new Headers();
  const contentType = upstream.headers.get("content-type");
  const contentLength = upstream.headers.get("content-length");
  const etag = upstream.headers.get("etag");
  if (contentType) headers.set("Content-Type", contentType);
  if (contentLength) headers.set("Content-Length", contentLength);
  if (etag) headers.set("ETag", etag);
  headers.set("Cache-Control", "public, max-age=86400");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", "credentialless");

  return new Response(c.req.method === "HEAD" ? null : upstream.body, { status: 200, headers });
});
