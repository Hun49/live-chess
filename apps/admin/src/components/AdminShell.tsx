import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Globe,
  LogOut,
  Menu,
  MessageSquare,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  Users,
  X,
} from "lucide-react";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { useThemeStore } from "@/store/useTheme";

const NAV = [
  { to: "/" as const, label: "Overview", icon: BarChart3, exact: true },
  { to: "/users" as const, label: "Users", icon: Users, exact: false },
  { to: "/chesscom" as const, label: "Chess.com Links", icon: Globe, exact: false },
  { to: "/events" as const, label: "Live Telemetry", icon: Activity, exact: false },
  { to: "/feedback" as const, label: "Feedback", icon: MessageSquare, exact: false },
];

export function AdminShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, cycle } = useThemeStore();
  const { data: session } = authClient.useSession();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const ThemeIcon = theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;

  if (location.pathname === "/login") {
    return <Outlet />;
  }

  const handleSignOut = async () => {
    await authClient.signOut();
    queryClient.clear();
    await navigate({ to: "/login" });
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="mb-6 flex items-center gap-2.5 px-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-ink">
            <ShieldCheck size={17} />
          </span>
          <div>
            <div className="text-sm font-bold tracking-tight text-ink">Live Chess</div>
            <div className="text-[10px] font-semibold tracking-wider text-faint uppercase">
              Control Plane
            </div>
          </div>
        </div>

        <div className="space-y-1">
          {NAV.map((item) => {
            const active = item.exact
              ? location.pathname === "/"
              : location.pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setDrawerOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                  active
                    ? "bg-surface-2 font-semibold text-ink"
                    : "text-muted hover:bg-surface-2/60 hover:text-ink"
                }`}
              >
                <item.icon size={15} className={active ? "text-primary" : "text-faint"} />
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>

      <div className="border-t border-line pt-3">
        <div className="mb-2 truncate px-2 text-[11px] text-faint">
          {session?.user.email ?? "admin@livechess.com"}
        </div>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-muted hover:bg-surface-2 hover:text-ink"
        >
          <LogOut size={14} /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-bg-2 text-ink lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      {/* Desktop fixed left rail */}
      <aside className="hidden border-r border-line bg-surface lg:sticky lg:top-0 lg:block lg:h-dvh">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 lg:hidden"
          onClick={() => setDrawerOpen(false)}
        >
          <aside
            className="h-full w-64 border-r border-line bg-surface"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end p-2">
              <button
                type="button"
                className="btn-soft px-2 py-1"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close menu"
              >
                <X size={14} />
              </button>
            </div>
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-surface/95 px-4 backdrop-blur-sm lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn-soft px-2 py-1.5 lg:hidden"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={16} />
            </button>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
              <span className="h-2 w-2 rounded-full bg-primary" /> Production · Cloudflare D1
            </span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="https://live-chess.hun-wrk0966.workers.dev"
              target="_blank"
              rel="noreferrer"
              className="btn-soft hidden sm:inline-flex"
            >
              Open Live Chess
            </a>
            <button
              type="button"
              onClick={cycle}
              className="btn-soft px-2.5"
              aria-label="Switch theme"
            >
              <ThemeIcon size={14} />
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-[1320px] px-4 py-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
