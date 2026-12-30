import type { Bindings } from "../types.js";
import { AppError } from "./errors.js";

export function assertBindings(env: Bindings): void {
  if (!env.DB) throw new AppError(500, "INTERNAL", "Database binding missing");
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 16) {
    throw new AppError(500, "INTERNAL", "Auth secret misconfigured");
  }
}

export function isAllowedOrigin(origin: string, env: Bindings, requestUrl: string): boolean {
  if (origin === "null") return false;
  try {
    const parsedOrigin = new URL(origin).origin;
    const allowed = new Set<string>([new URL(requestUrl).origin]);
    if (env.APP_URL) allowed.add(new URL(env.APP_URL).origin);
    if (env.BETTER_AUTH_URL) allowed.add(new URL(env.BETTER_AUTH_URL).origin);
    if (env.TRUSTED_ORIGINS) {
      for (const item of env.TRUSTED_ORIGINS.split(",")) {
        const trimmed = item.trim();
        if (trimmed) allowed.add(new URL(trimmed).origin);
      }
    }
    if (env.ENVIRONMENT === "local" || env.ENVIRONMENT === "test") {
      allowed.add("http://localhost:5173");
      allowed.add("http://localhost:4173");
      allowed.add("http://localhost:8787");
    }
    return allowed.has(parsedOrigin);
  } catch {
    return false;
  }
}
