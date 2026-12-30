import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createSortedRowModel,
  createTableHook,
  flexRender,
  rowSortingFeature,
  tableFeatures,
} from "@tanstack/react-table";
import { ArrowUpDown, Search, Shield, Trash2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { adminApi, type AdminUserRow } from "@/lib/api";

const { useAppTable, createAppColumnHelper } = createTableHook({
  features: tableFeatures({
    rowSortingFeature,
    sortedRowModel: createSortedRowModel(),
  }),
});

const col = createAppColumnHelper<AdminUserRow>();

export function UsersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const usersQuery = useQuery({
    queryKey: ["admin", "users"],
    queryFn: () => adminApi.users(),
  });

  const delMutation = useMutation({
    mutationFn: (id: string) => adminApi.deleteUser(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
      await queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
    },
  });

  const handleDelete = useCallback(
    (id: string) => {
      if (window.confirm("Delete this user and all associated data?")) {
        void delMutation.mutateAsync(id);
      }
    },
    [delMutation],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (usersQuery.data?.users ?? []).filter((u) =>
      !q ? true : u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
    );
  }, [usersQuery.data?.users, search]);

  const columns = useMemo(
    () =>
      col.columns([
        col.accessor("name", {
          header: "User",
          cell: ({ row }) => (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-semibold text-ink">
                <span className="truncate">{row.original.name}</span>
                {row.original.isAdmin && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-primary/15 px-1.5 py-0.5 text-[9.5px] font-bold text-primary uppercase">
                    <Shield size={10} /> Admin
                  </span>
                )}
              </div>
              <div className="truncate text-[11px] text-faint">{row.original.email}</div>
            </div>
          ),
        }),
        col.accessor((u) => (u.isAnonymous ? "Guest" : "Registered"), {
          id: "type",
          header: "Type",
          cell: (info) => (
            <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] text-muted">
              {info.getValue()}
            </span>
          ),
        }),
        col.accessor("gameCount", { header: "Games" }),
        col.accessor("drillCount", { header: "Drills" }),
        col.accessor("profileCount", { header: "Chess.com" }),
        col.accessor("createdAt", {
          header: "Joined",
          cell: (info) => (
            <span className="text-[11px] text-faint tabular-nums">
              {new Date(info.getValue()).toLocaleDateString()}
            </span>
          ),
        }),
        col.display({
          id: "actions",
          header: () => <span className="sr-only">Actions</span>,
          cell: ({ row }) =>
            row.original.isAdmin ? null : (
              <button
                type="button"
                onClick={() => handleDelete(row.original.id)}
                className="btn-soft px-2 py-1 text-danger"
                aria-label={`Delete ${row.original.name}`}
              >
                <Trash2 size={13} />
              </button>
            ),
        }),
      ]),
    [handleDelete],
  );

  const table = useAppTable({ data: filtered, columns });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Users</h1>
          <p className="mt-1 text-xs text-muted">
            Manage registered and anonymous guest sessions stored in Cloudflare D1.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search
            size={13}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
          />
          <input
            className="input pl-8"
            placeholder="Search name or email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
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
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="hover:bg-surface-2/40">
                  {row.getAllCells().map((cell) => (
                    <td key={cell.id} className="px-4 py-3 tabular-nums">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </table.AppTable>
      </div>
    </div>
  );
}
