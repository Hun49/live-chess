import { authSignInSchema, authSignUpSchema } from "@repo/shared";
import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import {
  BadgeCheck,
  Loader2,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  Trash2,
  Volume2,
  WifiOff,
} from "lucide-react";
import { useEffect, useState } from "react";
import { ChessComPanel } from "@/components/ChessComPanel";
import { Segmented, Spinner } from "@/components/common";
import { useAuth } from "@/context/AuthContext";
import { useEngine } from "@/context/EngineContext";
import { useGames } from "@/context/GamesContext";
import {
  DEPTH_PRESETS,
  useSettings,
  type DepthSetting,
  type ThemeSetting,
} from "@/context/SettingsContext";
import { useToast } from "@/context/ToastContext";
import type { EnginePreference } from "@/engine/engine";
import { authClient } from "@/lib/auth-client";
import {
  COACH_VOICES,
  clearVoiceCache,
  ensureKokoroLoaded,
  getVoiceCacheCount,
  speakCoachText,
} from "@/lib/coach-voice";
import { cn, formatDate } from "@/lib/utils";

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors",
        checked ? "border-primary bg-primary" : "border-line-2 bg-surface-3",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 h-4.5 w-4.5 rounded-full bg-white shadow transition-all",
          checked ? "left-[22px]" : "left-0.5",
        )}
      />
    </button>
  );
}

function PrefRow({
  title,
  description,
  children,
}: {
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-4 border-b border-line py-6 md:grid-cols-[280px_minmax(0,1fr)] md:items-start">
      <div>
        <h2 className="text-[14px] font-semibold text-ink">{title}</h2>
        <p className="mt-1 text-[12px] leading-relaxed text-muted">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export default function SettingsPage() {
  const { user, loading: authLoading, offline, refresh } = useAuth();
  const { status: engineStatus, meta, error: engineError, retry, cache } = useEngine();
  const { settings, resolvedTheme, update } = useSettings();
  const { games, removeGame } = useGames();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [authMode, setAuthMode] = useState<"signup" | "signin">("signup");
  const [authError, setAuthError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [cacheCount, setCacheCount] = useState<number | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [voiceCacheCount, setVoiceCacheCount] = useState<number | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [voicePct, setVoicePct] = useState<number | null>(null);
  const [voiceBusy, setVoiceBusy] = useState(false);

  const authForm = useForm({
    defaultValues: { name: "", email: "", password: "" },
    onSubmit: async ({ value }) => {
      setAuthError(null);
      if (authMode === "signup") {
        const parsed = authSignUpSchema.safeParse({
          name: value.name.trim() || "Player",
          email: value.email.trim(),
          password: value.password,
        });
        if (!parsed.success) {
          setAuthError(parsed.error.issues[0]?.message ?? "Check your account details.");
          return;
        }
        const res = await authClient.signUp.email(parsed.data);
        if (res.error) setAuthError(res.error.message || "Could not create account.");
        else {
          toast("Account created — your history came with you", "success");
          authForm.reset();
          await refresh();
        }
      } else {
        const parsed = authSignInSchema.safeParse({
          email: value.email.trim(),
          password: value.password,
        });
        if (!parsed.success) {
          setAuthError(parsed.error.issues[0]?.message ?? "Check your credentials.");
          return;
        }
        const res = await authClient.signIn.email(parsed.data);
        if (res.error) setAuthError(res.error.message || "Could not sign in.");
        else {
          toast("Welcome back!", "success");
          authForm.reset();
          await refresh();
        }
      }
    },
  });

  useEffect(() => {
    let active = true;
    void cache.count().then((n) => {
      if (active) setCacheCount(n);
    });
    void getVoiceCacheCount().then((n) => {
      if (active) setVoiceCacheCount(n);
    });
    return () => {
      active = false;
    };
  }, [cache]);

  const testCoachVoice = async () => {
    setVoiceBusy(true);
    setVoicePct(5);
    setVoiceStatus("Preparing Kokoro-82M…");
    try {
      await ensureKokoroLoaded((pct, msg) => {
        setVoicePct(pct);
        setVoiceStatus(msg);
      });
      await speakCoachText("Whoa, brilliant move! Knight takes b5, check — what a tactical shot!", {
        voiceId: settings.voiceId,
        reactionKey: "brilliant",
      });
      const cnt = await getVoiceCacheCount();
      setVoiceCacheCount(cnt);
      setVoiceStatus("Voice Coach ready");
    } catch (err) {
      setVoiceStatus(err instanceof Error ? err.message : "Could not load Kokoro voice model");
    } finally {
      setVoiceBusy(false);
    }
  };

  const handleClearVoiceCache = async () => {
    await clearVoiceCache();
    setVoiceCacheCount(0);
    toast("Voice cache cleared", "success");
  };

  const clearEvalCache = async () => {
    setClearingCache(true);
    try {
      await cache.clear();
      setCacheCount(0);
      toast("Eval cache cleared", "success");
    } catch {
      toast("Could not clear eval cache", "error");
    } finally {
      setClearingCache(false);
    }
  };

  const isGuest = !!user?.isAnonymous;

  const signOut = async () => {
    try {
      await authClient.signOut();
      await refresh();
      toast("Signed out — starting a fresh guest session", "info");
    } catch {
      toast("Could not sign out", "error");
    }
  };

  const clearHistory = async () => {
    setClearing(true);
    try {
      for (const g of games) await removeGame(g.id);
      toast("History cleared", "success");
    } catch {
      toast("Some games could not be deleted", "error");
    } finally {
      setClearing(false);
      setConfirmClear(false);
    }
  };

  return (
    <div className="mx-auto max-w-[920px] px-4 pt-6 pb-12 sm:px-6 lg:px-8">
      <div className="border-b border-line pb-4">
        <h1 className="text-[24px] font-bold tracking-[-0.025em] text-ink">Settings</h1>
        <p className="mt-1 text-[12.5px] text-muted">
          Appearance, engine preferences, Chess.com sync, and Cloudflare-backed account.
        </p>
      </div>

      <PrefRow
        title="Appearance"
        description={
          settings.theme === "system"
            ? `Following your device preference (currently ${resolvedTheme}).`
            : `Locked to ${settings.theme} mode.`
        }
      >
        <Segmented<ThemeSetting>
          className="w-full max-w-sm"
          options={[
            {
              value: "light",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Sun size={13} /> Light
                </span>
              ),
            },
            {
              value: "dark",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Moon size={13} /> Dark
                </span>
              ),
            },
            {
              value: "system",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <Monitor size={13} /> System
                </span>
              ),
            },
          ]}
          value={settings.theme}
          onChange={(v) => update({ theme: v })}
        />
      </PrefRow>

      <PrefRow
        title="Board sounds"
        description="Lichess standard acoustic wood sound theme for moves, captures, castling, and checks."
      >
        <div className="flex items-center justify-between rounded-lg border border-line bg-bg-2 px-4 py-3">
          <span className="text-[13px] font-medium text-ink">
            {settings.sound ? "Enabled" : "Muted"}
          </span>
          <Toggle
            checked={settings.sound}
            onChange={(v) => update({ sound: v })}
            label="Toggle sounds"
          />
        </div>
      </PrefRow>

      <PrefRow
        title="Voice Coach (TTS)"
        description="Local offline Kokoro-82M neural voice (Apache 2.0, ~85 MB downloaded once into IndexedDB). Speaks any dynamic move, opening, or drill."
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between rounded-lg border border-line bg-bg-2 px-4 py-3">
            <div>
              <div className="text-[13px] font-medium text-ink">
                {settings.voiceEnabled ? "Enabled" : "Disabled"}
              </div>
              <div className="text-[11px] text-muted">
                Shows a Listen button on Coach messages. Optional /voice/ MP3 overrides supported.
              </div>
            </div>
            <Toggle
              checked={settings.voiceEnabled}
              onChange={(v) => update({ voiceEnabled: v })}
              label="Toggle voice coach"
            />
          </div>

          {settings.voiceEnabled && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-bg-2 px-4 py-3">
                <div>
                  <div className="text-[12.5px] font-semibold text-ink">Coach voice</div>
                  <div className="text-[11px] text-muted">
                    Auto-speak converts chess notation (e.g. Nxb5+) into plain English.
                  </div>
                </div>
                <select
                  id="coach-voice-id"
                  name="coach-voice-id"
                  className="input w-auto py-1.5 text-xs"
                  value={settings.voiceId}
                  onChange={(e) => update({ voiceId: e.target.value })}
                >
                  {COACH_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label} · {v.accent} (Grade {v.grade})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-line bg-bg-2 px-4 py-3">
                <div>
                  <div className="text-[12.5px] font-medium text-ink">Smart coach auto-speak</div>
                  <div className="text-[11px] text-muted">
                    Speaks only key coaching moments (brilliant, mistakes, tactics, openings &amp;
                    drill results).
                  </div>
                </div>
                <Toggle
                  checked={settings.voiceAutoSpeak}
                  onChange={(v) => update({ voiceAutoSpeak: v })}
                  label="Toggle auto-speak"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-bg-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[12px] font-medium text-ink">
                    {voiceStatus ??
                      (voiceCacheCount !== null
                        ? `${voiceCacheCount} cached voice clip${voiceCacheCount === 1 ? "" : "s"}`
                        : "Ready to download on demand")}
                  </div>
                  {voicePct !== null && voiceBusy && (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <div
                        className="h-full bg-primary transition-all"
                        style={{ width: `${voicePct}%` }}
                      />
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-primary px-3 py-1.5 text-[12px]"
                    onClick={() => void testCoachVoice()}
                    disabled={voiceBusy}
                  >
                    {voiceBusy ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Volume2 size={13} />
                    )}
                    Test voice
                  </button>
                  <button
                    type="button"
                    className="btn-soft px-3 py-1.5 text-[12px]"
                    onClick={() => void handleClearVoiceCache()}
                    disabled={!voiceCacheCount}
                  >
                    <Trash2 size={13} /> Clear
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </PrefRow>

      <PrefRow
        title="Engine"
        description="Stockfish 19 runs directly in your browser Web Worker using your CPU cores."
      >
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 divide-x divide-line overflow-hidden rounded-lg border border-line bg-surface">
            <div className="p-3">
              <div className="text-[10px] font-semibold text-faint uppercase">Status</div>
              <div className="mt-1 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    engineStatus === "ready"
                      ? "bg-primary"
                      : engineStatus === "loading"
                        ? "bg-warn"
                        : "bg-danger",
                  )}
                />
                {engineStatus === "ready"
                  ? "Ready"
                  : engineStatus === "loading"
                    ? "Loading"
                    : "Error"}
              </div>
            </div>
            <div className="p-3">
              <div className="text-[10px] font-semibold text-faint uppercase">Threads</div>
              <div className="mt-1 text-[12.5px] font-semibold text-ink">
                {meta ? (meta.multiThread ? `${meta.threads} threads` : "1 thread") : "—"}
              </div>
            </div>
            <div className="p-3">
              <div className="text-[10px] font-semibold text-faint uppercase">Hash</div>
              <div className="mt-1 text-[12.5px] font-semibold text-ink">
                {meta?.hashMb ?? 128} MB
              </div>
            </div>
          </div>

          {engineStatus === "error" && (
            <div className="flex items-center justify-between rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-[12px] text-danger">
              <span>{engineError ?? "Engine failed to load."}</span>
              <button type="button" className="btn-soft px-2.5 py-1 text-[11px]" onClick={retry}>
                <RefreshCw size={12} /> Retry
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-bg-2 px-4 py-3">
            <div>
              <div className="text-[12.5px] font-semibold text-ink">Engine build</div>
              <div className="text-[11px] text-muted">
                Auto uses Lite (1.8 MB) on mobile/slow connections and Full NNUE (94 MB) on desktop.
                {meta ? ` Active: ${meta.flavor}` : ""}
              </div>
            </div>
            <Segmented<EnginePreference>
              options={[
                { value: "auto", label: "Auto" },
                { value: "full", label: "Full" },
                { value: "lite", label: "Lite" },
              ]}
              value={settings.engineMode ?? "auto"}
              onChange={(v) => {
                update({ engineMode: v });
                retry();
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-bg-2 px-4 py-3">
            <div>
              <div className="text-[12.5px] font-semibold text-ink">Review depth</div>
              <div className="text-[11px] text-muted">{DEPTH_PRESETS[settings.depth].hint}</div>
            </div>
            <Segmented
              options={(Object.keys(DEPTH_PRESETS) as DepthSetting[]).map((k) => ({
                value: k,
                label: DEPTH_PRESETS[k].label,
              }))}
              value={settings.depth}
              onChange={(v) => update({ depth: v })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-bg-2 px-4 py-3">
            <div>
              <div className="text-[12.5px] font-semibold text-ink">Eval cache</div>
              <div className="text-[11px] text-muted">
                {cacheCount === null
                  ? "Counting cached positions…"
                  : `${cacheCount.toLocaleString()} cached position${cacheCount === 1 ? "" : "s"} (LRU, max 4,000 in IndexedDB)`}
              </div>
            </div>
            <button
              type="button"
              className="btn-soft px-3 py-1.5 text-[12px]"
              onClick={() => void clearEvalCache()}
              disabled={clearingCache || !cacheCount}
            >
              {clearingCache ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Trash2 size={13} />
              )}
              Clear cache
            </button>
          </div>
        </div>
      </PrefRow>

      <PrefRow
        title="Chess.com sync"
        description="Save your main username for automatic 24-hour sync. Additional usernames stay as guest lookups."
      >
        <ChessComPanel compact onSelectGame={() => void navigate({ to: "/analyze" })} />
      </PrefRow>

      <PrefRow
        title="Account"
        description="Better Auth session backed by Cloudflare D1 with database rate limiting and cookie caching."
      >
        {authLoading ? (
          <div className="flex items-center gap-2 text-[12px] text-muted">
            <Spinner size={14} /> Connecting session…
          </div>
        ) : offline || !user ? (
          <div className="flex items-center gap-2 rounded-lg border border-warn/30 bg-warn/5 px-3.5 py-2.5 text-[12px] text-warn">
            <WifiOff size={14} /> API offline — check your connection to sync history.
          </div>
        ) : isGuest ? (
          <div className="card p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-ink">Guest: {user.name}</span>
              <Segmented
                options={[
                  { value: "signup" as const, label: "Create account" },
                  { value: "signin" as const, label: "Sign in" },
                ]}
                value={authMode}
                onChange={(v) => {
                  setAuthMode(v);
                  setAuthError(null);
                }}
              />
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void authForm.handleSubmit();
              }}
              className="flex flex-col gap-2"
            >
              {authMode === "signup" && (
                <authForm.Field name="name">
                  {(field) => (
                    <input
                      id="auth-name"
                      name="name"
                      autoComplete="name"
                      className="input"
                      placeholder="Display name"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  )}
                </authForm.Field>
              )}
              <authForm.Field name="email">
                {(field) => (
                  <input
                    id="auth-email"
                    name="email"
                    autoComplete="email"
                    className="input"
                    type="email"
                    placeholder="Email"
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    required
                  />
                )}
              </authForm.Field>
              <authForm.Field name="password">
                {(field) => (
                  <input
                    id="auth-password"
                    name="password"
                    autoComplete={authMode === "signup" ? "new-password" : "current-password"}
                    className="input"
                    type="password"
                    placeholder={authMode === "signup" ? "Password (min 8 chars)" : "Password"}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(e) => field.handleChange(e.target.value)}
                    required
                  />
                )}
              </authForm.Field>
              {authError && <div className="text-[12px] text-danger">{authError}</div>}
              <authForm.Subscribe selector={(s) => s.isSubmitting}>
                {(isSubmitting) => (
                  <button
                    type="submit"
                    className="btn-primary mt-1 self-start"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <LogIn size={14} />
                    )}
                    {authMode === "signup" ? "Save account & migrate history" : "Sign in"}
                  </button>
                )}
              </authForm.Subscribe>
            </form>
          </div>
        ) : (
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="text-[12.5px]">
              <div className="flex items-center gap-1.5 font-semibold text-ink">
                <BadgeCheck size={15} className="text-primary" /> {user.name}
              </div>
              <div className="text-[11px] text-muted">
                {user.email}{" "}
                {user.createdAt ? `· joined ${formatDate(new Date(user.createdAt).getTime())}` : ""}
              </div>
            </div>
            <button
              type="button"
              className="btn-soft px-3 py-1.5 text-[12px]"
              onClick={() => void signOut()}
            >
              <LogOut size={13} /> Sign out
            </button>
          </div>
        )}
      </PrefRow>

      <PrefRow
        title="Saved data"
        description={`${games.length} saved game${games.length === 1 ? "" : "s"} scoped strictly to your account.`}
      >
        {confirmClear ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-danger px-3 py-1.5 text-[12px]"
              onClick={() => void clearHistory()}
              disabled={clearing}
            >
              {clearing ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}{" "}
              Confirm delete all
            </button>
            <button
              type="button"
              className="btn-ghost px-3 py-1.5 text-[12px]"
              onClick={() => setConfirmClear(false)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn-soft px-3 py-1.5 text-[12px]"
            onClick={() => setConfirmClear(true)}
            disabled={games.length === 0}
          >
            <Trash2 size={13} /> Clear history
          </button>
        )}
      </PrefRow>

      <div className="pt-6 text-[11.5px] leading-relaxed text-faint">
        Live Chess · Stockfish 19 (GPL-3.0), chess.js (BSD), cburnett pieces &amp; standard wood
        sound theme via lichess-org/lila (AGPL-3.0), Better Auth, Hono, Cloudflare D1 &amp; R2.
      </div>
    </div>
  );
}
