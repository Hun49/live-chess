import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi } from "@/lib/api";

export function FeedbackPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"" | "open" | "reviewed" | "resolved">("");
  const query = useQuery({
    queryKey: ["admin", "feedback", filter],
    queryFn: () => adminApi.feedback(filter || undefined),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "open" | "reviewed" | "resolved" }) =>
      adminApi.setFeedbackStatus(id, status),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin", "feedback"] });
      await queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Feedback Inbox</h1>
          <p className="mt-1 text-xs text-muted">
            Direct bug reports, UX notes, and ideas submitted inside Live Chess.
          </p>
        </div>
        <div className="flex rounded-lg border border-line bg-surface p-0.5 text-xs">
          {(["", "open", "reviewed", "resolved"] as const).map((st) => (
            <button
              key={st || "all"}
              type="button"
              onClick={() => setFilter(st)}
              className={`cursor-pointer rounded-md px-2.5 py-1 capitalize ${
                filter === st ? "bg-surface-2 font-semibold text-ink" : "text-muted"
              }`}
            >
              {st || "All"}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {(query.data?.feedback ?? []).length === 0 ? (
          <div className="panel py-12 text-center text-xs text-muted">
            No feedback submissions yet.
          </div>
        ) : (
          (query.data?.feedback ?? []).map((item) => (
            <article key={item.id} className="panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded bg-surface-2 px-2 py-0.5 font-semibold text-ink uppercase">
                    {item.category}
                  </span>
                  {item.rating && (
                    <span className="font-semibold text-primary">{item.rating}/5</span>
                  )}
                  <span className="text-muted">{item.userName}</span>
                  {item.route && (
                    <span className="font-mono text-[11px] text-faint">{item.route}</span>
                  )}
                </div>
                <select
                  aria-label="Update feedback status"
                  className="input w-auto py-1"
                  value={item.status}
                  onChange={(e) =>
                    void updateStatus.mutateAsync({
                      id: item.id,
                      status: e.target.value as "open" | "reviewed" | "resolved",
                    })
                  }
                >
                  <option value="open">Open</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-ink">{item.message}</p>
              <div className="mt-2 text-[11px] text-faint">
                {new Date(item.createdAt).toLocaleString()}
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
}
