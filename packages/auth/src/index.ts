import type { D1Database } from "@cloudflare/workers-types";
import { createKysely, migrateUserOwnedData } from "@repo/db";
import { betterAuth } from "better-auth";
import { anonymous } from "better-auth/plugins";

export interface AuthEnv {
  DB: D1Database;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL?: string | undefined;
  APP_URL?: string | undefined;
  TRUSTED_ORIGINS?: string | undefined;
  ENVIRONMENT?: string | undefined;
}

const GUEST_NAMES = [
  "Rising Rook",
  "Bold Bishop",
  "Swift Knight",
  "Quiet Queen",
  "Steady Pawn",
  "Sharp Knight",
  "Clever Bishop",
  "Brave Rook",
] as const;

function buildTrustedOrigins(env: AuthEnv, requestOrigin: string): string[] {
  const origins = new Set<string>([requestOrigin]);
  if (env.APP_URL) origins.add(new URL(env.APP_URL).origin);
  if (env.BETTER_AUTH_URL) origins.add(new URL(env.BETTER_AUTH_URL).origin);
  if (env.TRUSTED_ORIGINS) {
    for (const part of env.TRUSTED_ORIGINS.split(",")) {
      const trimmed = part.trim();
      if (trimmed) origins.add(trimmed);
    }
  }
  if (env.ENVIRONMENT === "local" || env.ENVIRONMENT === "test") {
    origins.add("http://localhost:5173");
    origins.add("http://localhost:4173");
    origins.add("http://localhost:8787");
  }
  return [...origins];
}

export function createAuth(env: AuthEnv, requestUrl: string) {
  const origin = new URL(requestUrl).origin;
  const baseURL = env.BETTER_AUTH_URL || origin;
  const isLocal = env.ENVIRONMENT === "local" || env.ENVIRONMENT === "test";

  return betterAuth({
    database: {
      db: createKysely(env.DB),
      type: "sqlite",
    },
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: buildTrustedOrigins(env, origin),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      storage: "database",
    },
    session: {
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60,
      },
    },
    advanced: {
      useSecureCookies: !isLocal && baseURL.startsWith("https://"),
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"],
      },
    },
    plugins: [
      anonymous({
        generateName: () =>
          GUEST_NAMES[Math.floor(Math.random() * GUEST_NAMES.length)] ?? "Rising Rook",
        onLinkAccount: async ({ anonymousUser, newUser }) => {
          const oldId = anonymousUser.user.id;
          const newId = newUser.user.id;
          await migrateUserOwnedData(env.DB, oldId, newId);
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
