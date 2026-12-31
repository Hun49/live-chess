import type { D1Database, Fetcher, R2Bucket } from "@cloudflare/workers-types";

export interface Bindings {
  DB: D1Database;
  ENGINE_BUCKET: R2Bucket;
  ASSETS: Fetcher;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL?: string | undefined;
  APP_URL?: string | undefined;
  TRUSTED_ORIGINS?: string | undefined;
  ENVIRONMENT?: string | undefined;
  GOOGLE_SITE_VERIFICATION?: string | undefined;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  isAnonymous?: boolean | null | undefined;
}

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    requestId: string;
    user: AuthUser;
  };
};
