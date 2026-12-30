import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Gamepad2,
  Globe,
  MessageSquare,
  RefreshCw,
  Target,
  Users,
} from "lucide-react";
import { adminApi } from "@/lib/api";

function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = "default",
}: {
  label: string;
  value: string | number;
  sub: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  tone?: "default" | "danger" | "primary";
}) {
  return (
    <div className="panel p-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold tracking-wider text-faint uppercase">
          {label}
        </span>
        <Icon
          size={15}
          className={
            tone === "danger" ? "text-danger" : tone === "primary" ? "text-primary" : "text-faint"
          }
        />
      </div>
      <div
        className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
          tone === "danger" ? "text-danger" : "text-ink"
        }`}
      >
        {value}
      </div>
      <div className="mt-0.5 text-[11px] text-muted">{sub}</div>
    </div>
  );
}

export function OverviewPage() {
  const overview = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: () => adminApi.overview(),
    refetchInterval: 30_000,
  });

  const errorsQuery = useQuery({
    queryKey: ["admin", "events", "errors-preview"],
    queryFn: () => adminApi.events({ level: "error", limit: 6 }),
    refetchInterval: 30_000,
  });

  const k = overview.data?.kpis;
  const series = overview.data?.series14d ?? [];
  const maxEvents = Math.max(1, ...series.map((d) => d.events));
  const routes = overview.data?.topRoutes ?? [];
  const maxViews = Math.max(1, ...routes.map((r) => r.views));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Executive Overview</h1>
          <p className="mt-1 text-xs text-muted">
            Live usage, active accounts, Chess.com sync health, and PWA runtime diagnostics.
          </p>
        </div>
        <button
          type="button"
          className="btn-soft"
          onClick={() => {
            void overview.refetch();
            void errorsQuery.refetch();
          }}
        >
          <RefreshCw size={13} className={overview.isFetching ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          label="Active (24h)"
          value={k?.active24h ?? "—"}
          sub={`${k?.active7d ?? 0} active in 7d`}
          icon={Users}
          tone="primary"
        />
        <KpiCard
          label="Total Users"
          value={k?.totalUsers ?? "—"}
          sub={`${k?.registeredUsers ?? 0} signed up · ${k?.guestUsers ?? 0} guest`}
          icon={Users}
        />
        <KpiCard
          label="Chess.com Links"
          value={k?.linkedProfiles ?? "—"}
          sub="Synced accounts"
          icon={Globe}
        />
        <KpiCard
          label="Saved Games"
          value={k?.totalGames ?? "—"}
          sub="Training & reviews"
          icon={Gamepad2}
        />
        <KpiCard
          label="Blunder Drills"
          value={k?.totalDrills ?? "—"}
          sub={`${k?.masteredDrills ?? 0} mastered`}
          icon={Target}
        />
        <KpiCard
          label="Errors (24h)"
          value={k?.errors24h ?? "—"}
          sub={`${k?.openFeedback ?? 0} open feedback`}
          icon={AlertTriangle}
          tone={(k?.errors24h ?? 0) > 0 ? "danger" : "default"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* 14-day telemetry chart */}
        <section className="panel p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-ink">14-Day Telemetry Volume</h2>
              <p className="text-[11px] text-muted">Events (emerald) vs runtime errors (red)</p>
            </div>
          </div>
          {series.length === 0 ? (
            <div className="py-12 text-center text-xs text-faint">
              No telemetry events recorded yet — open Live Chess to populate live analytics.
            </div>
          ) : (
            <div className="flex h-44 items-end gap-2 pt-4">
              {series.map((d) => {
                const h = Math.max(6, Math.round((d.events / maxEvents) * 100));
                const eh = d.errors > 0 ? Math.max(4, Math.round((d.errors / maxEvents) * 100)) : 0;
                return (
                  <div key={d.day} className="flex flex-1 flex-col items-center gap-1.5">
                    <div
                      className="relative flex w-full max-w-[36px] flex-col justify-end rounded-t-md bg-surface-2"
                      style={{ height: "132px" }}
                      title={`${d.day}: ${d.events} events, ${d.errors} errors`}
                    >
                      <div
                        className="w-full rounded-t-md bg-primary/85 transition-all"
                        style={{ height: `${h}%` }}
                      />
                      {eh > 0 && (
                        <div
                          className="absolute inset-x-0 bottom-0 rounded-t-sm bg-danger"
                          style={{ height: `${eh}%` }}
                        />
                      )}
                    </div>
                    <span className="font-mono text-[9.5px] text-faint">{d.day.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Top routes */}
        <section className="panel p-5">
          <h2 className="text-sm font-semibold text-ink">Top Views (7d)</h2>
          <p className="mb-4 text-[11px] text-muted">Most visited Live Chess screens</p>
          {routes.length === 0 ? (
            <div className="py-12 text-center text-xs text-faint">No page views yet.</div>
          ) : (
            <div className="space-y-3">
              {routes.map((r) => (
                <div key={r.route} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-medium text-ink">{r.route}</span>
                    <span className="text-muted tabular-nums">{r.views}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.max(4, (r.views / maxViews) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent runtime errors */}
      <section className="panel p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="text-danger" />
            <h2 className="text-sm font-semibold text-ink">Recent Errors</h2>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-faint">
            <MessageSquare size={12} /> {k?.openFeedback ?? 0} open feedback items
          </span>
        </div>
        {(errorsQuery.data?.events ?? []).length === 0 ? (
          <div className="rounded-lg bg-bg-2 py-6 text-center text-xs text-muted">
            Zero runtime errors reported.
          </div>
        ) : (
          <div className="divide-y divide-line">
            {(errorsQuery.data?.events ?? []).map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <span className="rounded bg-danger/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-danger uppercase">
                    {ev.eventType}
                  </span>
                  <span className="ml-2 font-medium text-ink">{ev.name}</span>
                  {ev.route && (
                    <span className="ml-2 font-mono text-[11px] text-faint">{ev.route}</span>
                  )}
                </div>
                <span className="text-[11px] text-faint tabular-nums">
                  {new Date(ev.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
