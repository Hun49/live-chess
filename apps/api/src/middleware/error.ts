import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { AppError } from "../lib/errors.js";
import { log } from "../lib/logger.js";
import type { AppEnv } from "../types.js";

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 500 | 502 | 503;

function toStatus(code: number): ErrorStatus {
  if (
    code === 400 ||
    code === 401 ||
    code === 403 ||
    code === 404 ||
    code === 409 ||
    code === 413 ||
    code === 415 ||
    code === 422 ||
    code === 429 ||
    code === 502 ||
    code === 503
  ) {
    return code;
  }
  return 500;
}

export function onError(error: Error, c: Context<AppEnv>) {
  const requestId = c.get("requestId") ?? "unknown";
  c.header("X-Request-Id", requestId);

  if (error instanceof AppError) {
    return c.json(
      { error: { code: error.code, message: error.message, requestId } },
      toStatus(error.status),
    );
  }

  if (error instanceof HTTPException) {
    return c.json(
      {
        error: {
          code: error.status === 413 ? "PAYLOAD_TOO_LARGE" : "BAD_REQUEST",
          message: error.message || "Request rejected",
          requestId,
        },
      },
      toStatus(error.status),
    );
  }

  const isLocal = c.env.ENVIRONMENT === "local" || c.env.ENVIRONMENT === "test";
  log("error", "Unhandled API error", {
    requestId,
    path: c.req.path,
    method: c.req.method,
    message: error.message,
    stack: isLocal ? error.stack : undefined,
  });

  return c.json({ error: { code: "INTERNAL", message: "Internal server error", requestId } }, 500);
}
