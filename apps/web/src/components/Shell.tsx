import {
  BarChart3,
  BookOpen,
  Clock3,
  House,
  LayoutGrid,
  LogIn,
  Monitor,
  Moon,
  ScanSearch,
  Settings as SettingsIcon,
  Sun,
  Swords,
  Target,
} from "lucide-react";
import { useEffect } from "react";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/context/AuthContext";
import { useEngine } from "@/context/EngineContext";
import { useSettings, type ThemeSetting } from "@/context/SettingsContext";
import { stopCoachSpeech } from "@/lib/coach-voice";
import { preloadSounds, unlockAudio } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { Logo, LogoMark } from "./Logo";
import { Spinner } from "./common";

const NAV = [
  { to: "/" as const, label: "Overview", mobileLabel: "Home", icon: House, exact: true },
  {
    to: "/analyze" as const,
    label: "Analyze",
    mobileLabel: "Analyze",
    icon: ScanSearch,
    exact: false,
  },
  { to: "/train" as const, label: "Train", mobileLabel: "Train", icon: Swords, exact: false },
  { to: "/drills" as const, label: "Drills", mobileLabel: "Drills", icon: Target, exact: false },
  {
    to: "/openings" as const,
    label: "Openings",
    mobileLabel: "Open",
    icon: BookOpen,
    exact: false,
  },
  { to: "/setup" as const, label: "Setup", mobileLabel: "Setup", icon: LayoutGrid, exact: false },
  { to: "/history" as const, label: "History", mobileLabel: "Log", icon: Clock3, exact: false },
];

export function EnginePill({ compact = false }: { compact?: boolean }) {
  const { status, meta, error, retry } = useEngine();
  if (status === "loading") {
    return (
      <span className="chip text-muted">
        <Spinner size={11} />
        <span className={compact ? "hidden sm:inline" : undefined}>Engine…</span>
      </span>
    );
  }
  if (status === "error") {
    return (
      <button
        type="button"
        onClick={retry}
        className="chip cursor-pointer border-danger/40 text-danger"
        title={error ?? "Retry engine"}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-danger" />
        <span>Retry</span>
      </button>
    );
  }
  return (
    <span
      className="chip bg-surface text-ink"
      title={meta ? `${meta.name} · NNUE · hash ${meta.hashMb} MB` : undefined}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-primary" />
      <span className="font-semibold">SF 19</span>
      {meta && !compact && (
        <span className="hidden text-faint xl:inline">
          · {meta.multiThread ? `${meta.threads}T` : "1T"}
        </span>
      )}
    </span>
  );
}

function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  const initials = name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-ink font-semibold text-bg",
        size === "sm" ? "h-7 w-7 text-[10px]" : "h-8 w-8 text-[11px]",
      )}
    >
      {initials || "LC"}
    </span>
  );
}

const THEME_CYCLE: ThemeSetting[] = ["system", "light", "dark"];

export function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { settings, update } = useSettings();

  useEffect(() => {
    window.scrollTo({ top: 0 });
    stopCoachSpeech();
  }, [location.pathname]);

  useEffect(() => {
    preloadSounds();
    const onFirstGesture = () => unlockAudio();
    window.addEventListener("pointerdown", onFirstGesture, { once: true });
    window.addEventListener("keydown", onFirstGesture, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
    };
  }, []);

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(settings.theme);
    update({ theme: THEME_CYCLE[(idx + 1) % THEME_CYCLE.length] });
  };

  const userName = user?.name ?? "Guest";
  const themeLabel =
    settings.theme === "system"
      ? "Theme: System"
      : settings.theme === "dark"
        ? "Theme: Dark"
        : "Theme: Light";
  const ThemeIcon = settings.theme === "system" ? Monitor : settings.theme === "dark" ? Moon : Sun;

  return (
    <div className="min-h-dvh bg-bg text-ink">
      <header
        className="sticky top-0 z-40 border-b border-line bg-bg/95 pb-2.5 backdrop-blur-sm"
        style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}
      >
        <div className="mx-auto flex h-12 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="shrink-0" aria-label="Live Chess home">
            <Logo size={28} subtitle={false} />
          </Link>

          <nav
            className="hidden items-center gap-0.5 rounded-lg border border-line bg-surface-2 p-0.5 lg:flex"
            aria-label="Primary navigation"
          >
            {NAV.map((item) => {
              const isActive = item.exact
                ? location.pathname === "/"
                : location.pathname.startsWith(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                    isActive
                      ? "bg-surface font-semibold text-ink shadow-xs"
                      : "text-muted hover:text-ink",
                  )}
                >
                  <item.icon
                    size={14}
                    strokeWidth={isActive ? 2.2 : 1.8}
                    className={isActive ? "text-primary" : "text-faint"}
                  />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={cycleTheme}
              className="icon-btn"
              aria-label={themeLabel}
              title={`${themeLabel} (click to switch)`}
            >
              <ThemeIcon size={15} />
            </button>
            <Link
              to="/settings"
              className={cn(
                "icon-btn",
                location.pathname.startsWith("/settings") &&
                  "border-ink bg-ink text-bg hover:bg-ink hover:text-bg",
              )}
              aria-label="Settings"
              title="Settings"
            >
              <SettingsIcon size={15} />
            </Link>
            <button
              type="button"
              onClick={() => void navigate({ to: "/settings" })}
              className="ml-0.5 hidden cursor-pointer rounded-full sm:block"
              aria-label={userName}
              title={userName}
            >
              {user ? (
                <Avatar name={userName} size="sm" />
              ) : (
                <span className="icon-btn h-7 w-7">
                  <LogIn size={14} />
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="min-h-[calc(100dvh-71px)] pb-[calc(72px+env(safe-area-inset-bottom))] lg:pb-12">
        <Outlet />
      </main>

      <nav
        className="safe-bottom fixed inset-x-0 bottom-0 z-50 border-t border-line bg-bg/98 lg:hidden"
        aria-label="Mobile navigation"
      >
        <div className="mx-auto flex max-w-lg items-stretch justify-around px-1 pt-1 pb-1">
          {NAV.map((item) => {
            const isActive = item.exact
              ? location.pathname === "/"
              : location.pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "relative flex flex-1 cursor-pointer flex-col items-center gap-0.5 rounded-lg px-0.5 py-1.5 text-[9.5px] font-medium transition-colors",
                  isActive ? "font-semibold text-ink" : "text-faint",
                )}
              >
                {isActive && (
                  <span className="absolute -top-1 h-[2px] w-6 rounded-full bg-primary" />
                )}
                <item.icon
                  size={18}
                  strokeWidth={isActive ? 2.2 : 1.7}
                  className={isActive ? "text-primary" : undefined}
                />
                <span>{item.mobileLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export { Avatar, BarChart3 };
export function BrandBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 py-0.5 pr-2.5 pl-1 text-[11px] font-medium text-muted">
      <LogoMark size={18} /> Live Chess
    </span>
  );
}
