import {
  createSortedRowModel,
  createTableHook,
  flexRender,
  rowSortingFeature,
  tableFeatures,
} from "@tanstack/react-table";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpDown,
  BarChart3,
  Check,
  ChevronRight,
  Clock3,
  Pencil,
  RefreshCw,
  ScanSearch,
  Search,
  Swords,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Spinner } from "@/components/common";
import { useAuth } from "@/context/AuthContext";
import { useGames } from "@/context/GamesContext";
import { useToast } from "@/context/ToastContext";
import type { GameListItem } from "@/lib/api";
import { cn, timeAgo } from "@/lib/utils";

type Filter = "all" | "training" | "analysis";

const { useAppTable, createAppColumnHelper } = createTableHook({
  features: tableFeatures({
    rowSortingFeature,
    sortedRowModel: createSortedRowModel(),
  }),
});

const columnHelper = createAppColumnHelper<GameListItem>();

function accuracyScore(g: GameListItem): number {
  const s = g.summary;
  if (!s?.accuracy) return -1;
  if (g.type === "training" && g.userColor) {
    return g.userColor === "w" ? s.accuracy.w : s.accuracy.b;
  }
  return s.accuracy.w;
}

function accuracyShort(g: GameListItem): string {
  const s = g.summary;
  if (!s?.accuracy) return "—";
  if (g.type === "training" && g.userColor) {
    const mine = g.userColor === "w" ? s.accuracy.w : s.accuracy.b;
    const theirs = g.userColor === "w" ? s.accuracy.b : s.accuracy.w;
    return `${Math.round(mine)}% / ${Math.round(theirs)}%`;
  }
  return `${Math.round(s.accuracy.w)}% / ${Math.round(s.accuracy.b)}%`;
}

function resultTone(g: GameListItem): string {
  if (!g.result || g.result === "*" || g.result === "1/2-1/2") return "text-muted";
  if (g.type === "training" && g.userColor) {
    const userWon =
      (g.userColor === "w" && g.result === "1-0") || (g.userColor === "b" && g.result === "0-1");
    return userWon ? "text-primary-2" : "text-danger";
  }
  return "text-ink";
}

function ActionsHeader() {
  return <span className="sr-only">Actions</span>;
}

export default function HistoryPage() {
  const { user, loading: authLoading, offline } = useAuth();
  const { games, loading, refresh, removeGame, renameGame } = useGames();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      if (filter !== "all" && g.type !== filter) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        (g.summary?.opening?.name ?? "").toLowerCase().includes(q) ||
        (g.bandLabel ?? "").toLowerCase().includes(q)
      );
    });
  }, [games, filter, search]);

  const counts = useMemo(
    () => ({
      all: games.length,
      training: games.filter((g) => g.type === "training").length,
      analysis: games.filter((g) => g.type === "analysis").length,
    }),
    [games],
  );

  const onDelete = useCallback(
    async (id: string) => {
      setDeletingId(id);
      try {
        await removeGame(id);
        toast("Game deleted", "success");
      } catch {
        toast("Could not delete that game", "error");
      } finally {
        setDeletingId(null);
        setConfirmId(null);
      }
    },
    [removeGame, toast],
  );

  const commitRename = useCallback(
    async (id: string) => {
      const trimmed = editingTitle.trim();
      if (!trimmed) {
        setEditingId(null);
        return;
      }
      try {
        await renameGame(id, trimmed);
        toast("Session renamed", "success");
      } catch {
        toast("Could not rename session", "error");
      } finally {
        setEditingId(null);
      }
    },
    [editingTitle, renameGame, toast],
  );

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("title", {
          header: "Session",
          cell: ({ row }) => {
            const g = row.original;
            if (editingId === g.id) {
              return (
                <div className="flex items-center gap-1.5">
                  <input
                    id={`rename-${g.id}`}
                    name={`rename-${g.id}`}
                    className="input h-7 py-0 text-xs"
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void commitRename(g.id);
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    autoFocus
                  />
                  <button
                    type="button"
                    className="icon-btn h-7 w-7 text-primary"
                    onClick={() => void commitRename(g.id)}
                    aria-label="Save title"
                  >
                    <Check size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn h-7 w-7"
                    onClick={() => setEditingId(null)}
                    aria-label="Cancel rename"
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            }
            return (
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-bg-2 text-muted">
                  {g.type === "training" ? <Swords size={13} /> : <BarChart3 size={13} />}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-ink">{g.title}</div>
                  <div className="truncate text-[11px] text-faint">
                    {g.summary?.opening?.name ??
                      (g.userColor
                        ? `Played ${g.userColor === "w" ? "White" : "Black"}`
                        : "Game review")}
                  </div>
                </div>
              </div>
            );
          },
        }),
        columnHelper.accessor(
          (g) => (g.type === "training" ? g.bandLabel || "Training" : "Analysis"),
          {
            id: "mode",
            header: "Mode",
            cell: (info) => <span className="text-[12px] text-muted">{info.getValue()}</span>,
          },
        ),
        columnHelper.accessor((g) => g.result ?? "*", {
          id: "result",
          header: "Result",
          cell: ({ row }) => {
            const g = row.original;
            return (
              <span className={cn("font-mono text-[12px] font-bold", resultTone(g))}>
                {g.result && g.result !== "*" ? g.result : "—"}
              </span>
            );
          },
        }),
        columnHelper.accessor((g) => accuracyScore(g), {
          id: "accuracy",
          header: "Accuracy",
          cell: ({ row }) => (
            <span className="font-mono text-[11.5px] text-muted tabular-nums">
              {accuracyShort(row.original)}
            </span>
          ),
        }),
        columnHelper.accessor("createdAt", {
          header: "Saved",
          cell: (info) => (
            <span className="text-[11px] text-faint tabular-nums">{timeAgo(info.getValue())}</span>
          ),
        }),
        columnHelper.display({
          id: "actions",
          header: ActionsHeader,
          cell: ({ row }) => {
            const g = row.original;
            return (
              <div className="flex items-center justify-end gap-1">
                {confirmId === g.id ? (
                  <>
                    <button
                      type="button"
                      className="btn-danger px-2.5 py-1 text-[11px]"
                      onClick={() => void onDelete(g.id)}
                      disabled={deletingId === g.id}
                    >
                      {deletingId === g.id ? <Spinner size={12} /> : "Delete"}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost px-2 py-1 text-[11px]"
                      onClick={() => setConfirmId(null)}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="icon-btn h-7 w-7"
                      onClick={() => {
                        setEditingId(g.id);
                        setEditingTitle(g.title);
                      }}
                      title="Rename"
                      aria-label={`Rename ${g.title}`}
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn h-7 w-7"
                      onClick={() => setConfirmId(g.id)}
                      title="Delete"
                      aria-label={`Delete ${g.title}`}
                    >
                      <Trash2 size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn-soft px-2.5 py-1 text-[11.5px]"
                      onClick={() => void navigate({ to: "/analyze", search: { game: g.id } })}
                    >
                      {g.summary ? "Review" : "Open"} <ChevronRight size={13} />
                    </button>
                  </>
                )}
              </div>
            );
          },
        }),
      ]),
    [commitRename, confirmId, deletingId, editingId, editingTitle, navigate, onDelete],
  );

  const table = useAppTable({
    data: filtered,
    columns,
  });

  const rows = table.getRowModel().rows;

  if (offline || (!user && !authLoading)) {
    return (
      <div className="mx-auto max-w-[1160px] px-4 pt-8 sm:px-6 lg:px-8">
        <div className="card mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-10 text-center">
          <WifiOff size={20} className="text-warn" />
          <div className="text-[14px] font-semibold text-ink">History is offline</div>
          <p className="text-[12px] text-muted">
            Could not reach the Live Chess API. Check your connection and retry.
          </p>
          <button
            type="button"
            className="btn-soft mt-1 px-3 py-1.5 text-[12px]"
            onClick={() => void refresh()}
          >
            <RefreshCw size={13} /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1180px] px-4 pt-6 pb-8 sm:px-6 lg:px-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-bold tracking-[-0.025em] text-ink">Session ledger</h1>
          <p className="mt-1 text-[12.5px] text-muted">
            Sortable training matches and analyzed games backed by Cloudflare D1.
          </p>
        </div>
        <button
          type="button"
          className="btn-soft px-3 py-1.5 text-[12px]"
          onClick={() => void refresh()}
          disabled={loading}
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-2.5">
        <div className="flex items-center gap-5">
          {(
            [
              ["all", `All (${counts.all})`],
              ["training", `Training (${counts.training})`],
              ["analysis", `Analysis (${counts.analysis})`],
            ] as Array<[Filter, string]>
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setFilter(val)}
              className={cn(
                "cursor-pointer border-b-2 pb-1.5 text-[12.5px] font-medium transition-colors",
                filter === val
                  ? "border-ink font-semibold text-ink"
                  : "border-transparent text-muted hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            size={13}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
          />
          <input
            id="history-search"
            name="history-search"
            className="input h-8 py-0 pl-8 text-xs"
            placeholder="Filter by title or opening…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {loading && games.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-[12px] text-faint">
          <Spinner size={16} /> Loading sessions…
        </div>
      ) : rows.length === 0 ? (
        <div className="card flex flex-col items-center gap-2.5 px-6 py-14 text-center">
          <Clock3 size={20} className="text-faint" />
          <div className="text-[14px] font-semibold text-ink">
            {games.length === 0 ? "No saved games yet" : "Nothing matches this filter"}
          </div>
          <p className="max-w-xs text-[12px] text-faint">
            Play a match or analyze a PGN and it will appear in this ledger automatically.
          </p>
          {games.length === 0 && (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="btn-primary px-3.5 py-2 text-[12px]"
                onClick={() => void navigate({ to: "/train" })}
              >
                <Swords size={14} /> Train
              </button>
              <button
                type="button"
                className="btn-soft px-3.5 py-2 text-[12px]"
                onClick={() => void navigate({ to: "/analyze" })}
              >
                <ScanSearch size={14} /> Analyze
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table.AppTable>
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr
                    key={headerGroup.id}
                    className="border-b border-line bg-bg-2 text-[10.5px] font-semibold tracking-wider text-faint uppercase"
                  >
                    {headerGroup.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      return (
                        <th key={header.id} className="px-4 py-2.5 font-semibold">
                          {header.isPlaceholder ? null : canSort ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="inline-flex cursor-pointer items-center gap-1 hover:text-ink"
                            >
                              {flexRender(header.column.columnDef.header, header.getContext())}
                              <ArrowUpDown size={11} className="opacity-60" />
                            </button>
                          ) : (
                            flexRender(header.column.columnDef.header, header.getContext())
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-surface-2/60">
                    {row.getAllCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3 align-middle">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </table.AppTable>
        </div>
      )}
    </div>
  );
}
