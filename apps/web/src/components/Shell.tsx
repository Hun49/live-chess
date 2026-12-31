import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import {
  BarChart3,
  BookOpen,
  Clock3,
  House,
  LayoutGrid,
  LogIn,
  Menu,
  MessageSquarePlus,
  Monitor,
  Moon,
  ScanSearch,
  Send,
  Settings as SettingsIcon,
  Sun,
  Swords,
  Target,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useEngine } from "@/context/EngineContext";
import { useSettings, type ThemeSetting } from "@/context/SettingsContext";
import { useToast } from "@/context/ToastContext";
import { stopCoachSpeech } from "@/lib/coach-voice";
import { unlockAudio } from "@/lib/sounds";
import { submitUserFeedback, trackEvent } from "@/lib/telemetry";
import { cn } from "@/lib/utils";
import { Logo, LogoMark } from "./Logo";
import { RouteSeo } from "./RouteSeo";
import { Modal, Spinner } from "./common";

const ENGINE_ROUTES = ["/analyze", "/train", "/drills", "/openings", "/setup"];
function isEngineRoute(pathname: string): boolean {
  return ENGINE_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

const NAV = [
  { to: "/" as const, label: "Overview", icon: House, exact: true },
  { to: "/analyze" as const, label: "Analyze", icon: ScanSearch, exact: false },
  { to: "/train" as const, label: "Train", icon: Swords, exact: false },
  { to: "/drills" as const, label: "Drills", icon: Target, exact: false },
  { to: "/openings" as const, label: "Openings", icon: BookOpen, exact: false },
  { to: "/setup" as const, label: "Setup", icon: LayoutGrid, exact: false },
  { to: "/history" as const, label: "History", icon: Clock3, exact: false },
];

const MOBILE_PRIMARY = [
  { to: "/" as const, label: "Home", icon: House, exact: true },
  { to: "/analyze" as const, label: "Analyze", icon: ScanSearch, exact: false },
  { to: "/train" as const, label: "Train", icon: Swords, exact: false },
  { to: "/drills" as const, label: "Drills", icon: Target, exact: false },
];

const MOBILE_MORE = [
  {
    to: "/openings" as const,
    label: "Openings",
    desc: "3,865 ECO lines & My Explorer",
    icon: BookOpen,
  },
  {
    to: "/setup" as const,
    label: "Board Editor",
    desc: "Build custom FEN positions",
    icon: LayoutGrid,
  },
  {
    to: "/history" as const,
    label: "History",
    desc: "Sortable game & review ledger",
    icon: Clock3,
  },
  {
    to: "/settings" as const,
    label: "Settings",
    desc: "Theme, engine, voice & account",
    icon: SettingsIcon,
  },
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
  const { init: initEngine } = useEngine();
  const { settings, update } = useSettings();
  const { toast } = useToast();

  const [moreOpen, setMoreOpen] = useState(false);
  const [fbOpen, setFbOpen] = useState(false);
  const [fbCat, setFbCat] = useState<"bug" | "ux" | "idea" | "general">("ux");
  const [fbRating, setFbRating] = useState<number>(5);
  const [fbMsg, setFbMsg] = useState("");
  const [fbBusy, setFbBusy] = useState(false);
  const [fbErr, setFbErr] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    stopCoachSpeech();
    setMoreOpen(false);
    trackEvent("page_view", "view", { route: location.pathname });
    if (isEngineRoute(location.pathname)) {
      initEngine();
    }
  }, [location.pathname, initEngine]);

  useEffect(() => {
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

  const sendFeedback = async () => {
    setFbErr(null);
    const trimmed = fbMsg.trim();
    if (trimmed.length < 3 || trimmed.length > 2000) {
      setFbErr("Share a quick note (3–2000 characters).");
      return;
    }
    setFbBusy(true);
    try {
      await submitUserFeedback({
        category: fbCat,
        rating: fbRating,
        message: trimmed,
        route: location.pathname,
      });
      toast("Thanks! Feedback sent to Live Chess.", "success");
      setFbMsg("");
      setFbOpen(false);
    } catch {
      setFbErr("Could not send feedback right now.");
    } finally {
      setFbBusy(false);
    }
  };

  const userName = user?.name ?? "Guest";
  const themeLabel =
    settings.theme === "system"
      ? "Theme: System"
      : settings.theme === "dark"
        ? "Theme: Dark"
        : "Theme: Light";
  const ThemeIcon = settings.theme === "system" ? Monitor : settings.theme === "dark" ? Moon : Sun;
  const inMoreRoute = MOBILE_MORE.some((m) => location.pathname.startsWith(m.to));

  return (
    <div className="min-h-dvh overflow-x-clip bg-bg text-ink">
      <RouteSeo />
      {/* Compact native-feeling header */}
      <header
        className="sticky top-0 z-40 border-b border-line bg-bg/95 pb-2 backdrop-blur-sm lg:pb-2.5"
        style={{ paddingTop: "calc(env(safe-area-inset-top) + 10px)" }}
      >
        <div className="mx-auto flex h-11 max-w-[1440px] items-center justify-between gap-2 px-3.5 sm:px-6 lg:h-12 lg:px-8">
          <Link to="/" className="shrink-0" aria-label="Live Chess home">
            <Logo size={26} subtitle={false} />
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
                  onPointerEnter={isEngineRoute(item.to) ? () => initEngine() : undefined}
                  onFocus={isEngineRoute(item.to) ? () => initEngine() : undefined}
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
              onClick={() => setFbOpen(true)}
              className="icon-btn"
              aria-label="Send feedback"
              title="Send feedback"
            >
              <MessageSquarePlus size={15} />
            </button>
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

      <main className="min-h-[calc(100dvh-64px)] pb-[calc(76px+env(safe-area-inset-bottom))] lg:pb-12">
        <Outlet />
      </main>

      {/* Native 5-tab mobile bottom bar */}
      <nav
        className="safe-bottom fixed inset-x-0 bottom-0 z-50 border-t border-line bg-bg/98 backdrop-blur-md lg:hidden"
        aria-label="Mobile navigation"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 px-1 pt-1 pb-1">
          {MOBILE_PRIMARY.map((item) => {
            const isActive = item.exact
              ? location.pathname === "/"
              : location.pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "relative flex min-h-[48px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-medium transition-transform active:scale-95",
                  isActive ? "font-semibold text-ink" : "text-faint",
                )}
              >
                {isActive && (
                  <span className="absolute top-0 h-[2px] w-7 rounded-full bg-primary" />
                )}
                <item.icon
                  size={20}
                  strokeWidth={isActive ? 2.2 : 1.75}
                  className={isActive ? "text-primary" : undefined}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={cn(
              "relative flex min-h-[48px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-medium transition-transform active:scale-95",
              inMoreRoute || moreOpen ? "font-semibold text-ink" : "text-faint",
            )}
            aria-label="More navigation"
          >
            {(inMoreRoute || moreOpen) && (
              <span className="absolute top-0 h-[2px] w-7 rounded-full bg-primary" />
            )}
            <Menu
              size={20}
              strokeWidth={inMoreRoute || moreOpen ? 2.2 : 1.75}
              className={inMoreRoute || moreOpen ? "text-primary" : undefined}
            />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" bottom sheet */}
      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="More">
        <div className="flex flex-col gap-1.5">
          {MOBILE_MORE.map((item) => {
            const active = location.pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMoreOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors active:scale-[0.99]",
                  active
                    ? "border-primary/40 bg-primary/8 text-ink"
                    : "border-line bg-bg-2 text-ink hover:bg-surface-2",
                )}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface text-primary">
                  <item.icon size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold">{item.label}</div>
                  <div className="truncate text-[11.5px] text-muted">{item.desc}</div>
                </div>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              setFbOpen(true);
            }}
            className="mt-1 flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-bg-2 px-3.5 py-3 text-left text-ink transition-colors hover:bg-surface-2"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface text-primary">
              <MessageSquarePlus size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-semibold">Send feedback</div>
              <div className="truncate text-[11.5px] text-muted">
                Report a bug or suggest a feature
              </div>
            </div>
          </button>
        </div>
      </Modal>

      {/* Live Feedback modal */}
      <Modal open={fbOpen} onClose={() => setFbOpen(false)} title="Send feedback">
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-4 gap-1.5">
            {(["bug", "ux", "idea", "general"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFbCat(cat)}
                className={cn(
                  "cursor-pointer rounded-lg border px-2 py-1.5 text-[11.5px] font-semibold capitalize transition-colors",
                  fbCat === cat
                    ? "border-ink bg-ink text-bg"
                    : "border-line bg-surface-2 text-muted hover:text-ink",
                )}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between rounded-lg border border-line bg-bg-2 px-3 py-2">
            <span className="text-xs text-muted">Experience rating</span>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setFbRating(n)}
                  className={cn(
                    "h-7 w-7 cursor-pointer rounded-md border text-xs font-bold transition-colors",
                    n <= fbRating
                      ? "border-primary bg-primary text-primary-ink"
                      : "border-line bg-surface text-faint",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <textarea
            id="feedback-message"
            name="feedback-message"
            rows={4}
            className="input resize-none"
            placeholder="What worked well or felt broken?"
            value={fbMsg}
            onChange={(e) => setFbMsg(e.target.value)}
          />
          {fbErr && <div className="text-xs text-danger">{fbErr}</div>}
          <button
            type="button"
            className="btn-primary w-full"
            onClick={() => void sendFeedback()}
            disabled={fbBusy}
          >
            {fbBusy ? <Spinner size={14} /> : <Send size={14} />}
            Send feedback
          </button>
        </div>
      </Modal>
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
