import { errorEnvelopeSchema } from "@repo/shared";
import type { AppType } from "api/rpc";
import { hc } from "hono/client";

const baseUrl = typeof window !== "undefined" ? window.location.origin : "http://localhost:8787";

export const rpc = hc<AppType>(baseUrl, {
  init: { credentials: "include" },
});

async function unwrap<T>(p: Promise<Response>): Promise<T> {
  const res = await p;
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const raw: unknown = await res.json();
      const parsed = errorEnvelopeSchema.safeParse(raw);
      if (parsed.success) msg = parsed.data.error.message;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export interface AdminOverviewData {
  kpis: {
    totalUsers: number;
    guestUsers: number;
    registeredUsers: number;
    active24h: number;
    active7d: number;
    linkedProfiles: number;
    totalGames: number;
    totalDrills: number;
    masteredDrills: number;
    errors24h: number;
    openFeedback: number;
  };
  series14d: Array<{ day: string; events: number; errors: number }>;
  topRoutes: Array<{ route: string; views: number }>;
}

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  isAnonymous: boolean;
  isAdmin: boolean;
  adminRole: string | null;
  gameCount: number;
  drillCount: number;
  profileCount: number;
  createdAt: number;
  lastActiveAt: number | null;
}

export interface AdminChessComRow {
  userId: string;
  ownerName: string;
  ownerEmail: string;
  username: string;
  displayName: string;
  isMain: boolean;
  avatarUrl: string | null;
  ratings: { rapid: number | null; blitz: number | null; bullet: number | null };
  lastSyncedAt: number | null;
  backfillDone: boolean;
  backfillCursor: number;
  gameCount: number;
}

export interface AdminEventRow {
  id: string;
  userId: string | null;
  userName: string;
  eventType: string;
  level: "info" | "warn" | "error";
  name: string;
  route: string | null;
  meta: Record<string, unknown> | null;
  userAgent: string | null;
  viewport: string | null;
  createdAt: number;
}

export interface AdminFeedbackRow {
  id: string;
  userId: string | null;
  userName: string;
  userEmail: string;
  category: string;
  rating: number | null;
  message: string;
  route: string | null;
  status: "open" | "reviewed" | "resolved";
  createdAt: number;
}

export const adminApi = {
  me: () => unwrap<{ user: { id: string; name: string; email: string } }>(rpc.api.admin.me.$get()),
  overview: () => unwrap<AdminOverviewData>(rpc.api.admin.overview.$get()),
  users: () => unwrap<{ users: AdminUserRow[] }>(rpc.api.admin.users.$get()),
  deleteUser: (id: string) =>
    unwrap<{ ok: true }>(rpc.api.admin.users[":id"].$delete({ param: { id } })),
  chesscom: () => unwrap<{ accounts: AdminChessComRow[] }>(rpc.api.admin.chesscom.$get()),
  events: (opts: { level?: "info" | "warn" | "error"; eventType?: string; limit?: number } = {}) =>
    unwrap<{ events: AdminEventRow[] }>(
      rpc.api.admin.events.$get({
        query: {
          level: opts.level,
          eventType: opts.eventType as undefined,
          limit: opts.limit ? String(opts.limit) : undefined,
        },
      }),
    ),
  feedback: (status?: "open" | "reviewed" | "resolved") =>
    unwrap<{ feedback: AdminFeedbackRow[] }>(rpc.api.admin.feedback.$get({ query: { status } })),
  setFeedbackStatus: (id: string, status: "open" | "reviewed" | "resolved") =>
    unwrap<{ ok: true }>(rpc.api.admin.feedback[":id"].$patch({ param: { id }, json: { status } })),
};
