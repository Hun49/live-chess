import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { adminApi } from "@/lib/api";

export function EventsPage() {
  const [level, setLevel] = useState<"" | "info" | "warn" | "error">("");
  const query = useQuery({
    queryKey: ["admin", "events", level],
    queryFn: () => adminApi.events({ level: level || undefined, limit: 150 }),
    refetchInterval: 10_000,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Live Telemetry</h1>
          <p className="mt-1 text-xs text-muted">
            Auto-refreshing stream of engine timings, TTS errors, page views, and user interactions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-line bg-surface p-0.5 text-xs">
            {(["", "info", "warn", "error"] as const).map((lv) => (
              <button
                key={lv || "all"}
                type="button"
                onClick={() => setLevel(lv)}
                className={`cursor-pointer rounded-md px-2.5 py-1 capitalize ${
                  level === lv ? "bg-surface-2 font-semibold text-ink" : "text-muted"
                }`}
              >
                {lv || "All"}
              </button>
            ))}
          </div>
          <button type="button" className="btn-soft" onClick={() => void query.refetch()}>
            <RefreshCw size={13} className={query.isFetching ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[740px] text-left text-xs">
          <thead>
            <tr className="border-b border-line bg-bg-2 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
              <th className="px-4 py-2.5">Level</th>
              <th className="px-4 py-2.5">Type / Event</th>
              <th className="px-4 py-2.5">Route</th>
              <th className="px-4 py-2.5">User</th>
              <th className="px-4 py-2.5">Viewport</th>
              <th className="px-4 py-2.5">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(query.data?.events ?? []).length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-muted">
                  No events match this filter yet.
                </td>
              </tr>
            ) : (
              (query.data?.events ?? []).map((ev) => (
                <tr key={ev.id} className="hover:bg-surface-2/40">
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                        ev.level === "error"
                          ? "bg-danger/10 text-danger"
                          : ev.level === "warn"
                            ? "bg-warn/10 text-warn"
                            : "bg-primary/10 text-primary"
                      }`}
                    >
                      {ev.level}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-ink">
                      {ev.eventType} · <span className="font-mono">{ev.name}</span>
                    </div>
                    {ev.meta && (
                      <div className="max-w-md truncate font-mono text-[10.5px] text-faint">
                        {JSON.stringify(ev.meta)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-muted">{ev.route ?? "—"}</td>
                  <td className="px-4 py-2.5 text-muted">{ev.userName}</td>
                  <td className="px-4 py-2.5 font-mono text-faint">{ev.viewport ?? "—"}</td>
                  <td className="px-4 py-2.5 text-faint tabular-nums">
                    {new Date(ev.createdAt).toLocaleTimeString()}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
