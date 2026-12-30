import { useQuery } from "@tanstack/react-query";
import {
  createSortedRowModel,
  createTableHook,
  flexRender,
  rowSortingFeature,
  tableFeatures,
} from "@tanstack/react-table";
import { ArrowUpDown, Crown, Globe } from "lucide-react";
import { useMemo } from "react";
import { adminApi, type AdminChessComRow } from "@/lib/api";

const { useAppTable, createAppColumnHelper } = createTableHook({
  features: tableFeatures({
    rowSortingFeature,
    sortedRowModel: createSortedRowModel(),
  }),
});

const col = createAppColumnHelper<AdminChessComRow>();

export function ChessComPage() {
  const query = useQuery({
    queryKey: ["admin", "chesscom"],
    queryFn: () => adminApi.chesscom(),
  });

  const columns = useMemo(
    () =>
      col.columns([
        col.accessor("displayName", {
          header: "Chess.com Account",
          cell: ({ row }) => (
            <div className="flex items-center gap-2.5">
              {row.original.avatarUrl ? (
                <img
                  src={row.original.avatarUrl}
                  alt=""
                  className="h-7 w-7 rounded-md object-cover"
                />
              ) : (
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-surface-2 text-faint">
                  <Globe size={13} />
                </span>
              )}
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-ink">
                  {row.original.displayName}
                  {row.original.isMain && <Crown size={12} className="text-primary" />}
                </div>
                <div className="text-[11px] text-faint">Owner: {row.original.ownerName}</div>
              </div>
            </div>
          ),
        }),
        col.accessor((a) => a.ratings.rapid ?? 0, {
          id: "rapid",
          header: "Rapid",
          cell: ({ row }) => row.original.ratings.rapid ?? "—",
        }),
        col.accessor((a) => a.ratings.blitz ?? 0, {
          id: "blitz",
          header: "Blitz",
          cell: ({ row }) => row.original.ratings.blitz ?? "—",
        }),
        col.accessor("gameCount", { header: "Cached Games" }),
        col.accessor((a) => (a.backfillDone ? "Complete" : `Backfilling (${a.backfillCursor})`), {
          id: "status",
          header: "Sync Status",
          cell: (info) => (
            <span className="rounded bg-surface-2 px-2 py-0.5 text-[11px] text-muted">
              {info.getValue()}
            </span>
          ),
        }),
        col.accessor((a) => a.lastSyncedAt ?? 0, {
          id: "synced",
          header: "Last Sync",
          cell: ({ row }) =>
            row.original.lastSyncedAt ? new Date(row.original.lastSyncedAt).toLocaleString() : "—",
        }),
      ]),
    [],
  );

  const table = useAppTable({ data: query.data?.accounts ?? [], columns });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Linked Chess.com Accounts</h1>
        <p className="mt-1 text-xs text-muted">
          All Chess.com profiles synced across Live Chess users and background Cron backfill status.
        </p>
      </div>
      <div className="panel overflow-x-auto">
        <table.AppTable>
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr
                  key={hg.id}
                  className="border-b border-line bg-bg-2 text-[10.5px] font-semibold tracking-wider text-faint uppercase"
                >
                  {hg.headers.map((h) => (
                    <th key={h.id} className="px-4 py-2.5">
                      {h.column.getCanSort() ? (
                        <button
                          type="button"
                          onClick={h.column.getToggleSortingHandler()}
                          className="inline-flex cursor-pointer items-center gap-1 hover:text-ink"
                        >
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          <ArrowUpDown size={11} />
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-line">
              {table.getRowModel().rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-muted">
                    No Chess.com accounts linked yet.
                  </td>
                </tr>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <tr
                    key={`${row.original.userId}-${row.original.username}`}
                    className="hover:bg-surface-2/40"
                  >
                    {row.getAllCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3 tabular-nums">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </table.AppTable>
      </div>
    </div>
  );
}
