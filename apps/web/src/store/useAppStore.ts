import { create } from "zustand";
import { EvalCache } from "@/engine/cache";
import {
  StockfishEngine,
  pickFlavor,
  type EngineMeta,
  type EnginePreference,
} from "@/engine/engine";
import { DEFAULT_BAND_ID } from "@/engine/bot";
import { api, type CreateGamePayload, type GameListItem, type SavedGame } from "@/lib/api";
import { setSoundEnabled } from "@/lib/sounds";
import { trackEvent } from "@/lib/telemetry";

export type DepthSetting = "fast" | "balanced" | "deep";
export type ThemeSetting = "light" | "dark" | "system";

export const DEPTH_PRESETS: Record<DepthSetting, { depth: number; label: string; hint: string }> = {
  fast: { depth: 12, label: "Fast", hint: "Depth 12 · quick scan" },
  balanced: { depth: 14, label: "Balanced", hint: "Depth 14 · recommended" },
  deep: { depth: 17, label: "Deep", hint: "Depth 17 · slower, sharper" },
};

export interface Settings {
  sound: boolean;
  depth: DepthSetting;
  theme: ThemeSetting;
  lastBandId: string;
  botDepth: number;
  engineMode: EnginePreference;
  voiceEnabled: boolean;
  voiceId: string;
  voiceAutoSpeak: boolean;
}

const STORAGE_KEY = "livechess.settings.v1";

const DEFAULT_SETTINGS: Settings = {
  sound: true,
  depth: "balanced",
  theme: "system",
  lastBandId: DEFAULT_BAND_ID,
  botDepth: 14,
  engineMode: "auto",
  voiceEnabled: false,
  voiceId: "af_heart",
  voiceAutoSpeak: true,
};

function getSystemTheme(): "light" | "dark" {
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches)
    return "dark";
  return "light";
}

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    const theme: ThemeSetting =
      parsed?.theme === "light" || parsed?.theme === "dark" || parsed?.theme === "system"
        ? parsed.theme
        : "system";
    return { ...DEFAULT_SETTINGS, ...parsed, theme };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function applyDomTheme(resolved: "light" | "dark") {
  if (typeof document === "undefined") return;
  const isDark = resolved === "dark";
  document.documentElement.classList.toggle("dark", isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", isDark ? "#111113" : "#ffffff");
}

// ---------- Settings Store (Zustand) ----------
interface SettingsState {
  settings: Settings;
  systemTheme: "light" | "dark";
  update: (patch: Partial<Settings>) => void;
  setSystemTheme: (t: "light" | "dark") => void;
}

export const useSettingsStore = create<SettingsState>((set, get) => {
  const initial = loadSettings();
  setSoundEnabled(initial.sound);
  return {
    settings: initial,
    systemTheme: getSystemTheme(),
    update: (patch) => {
      const next = { ...get().settings, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      if ("sound" in patch) setSoundEnabled(next.sound);
      if ("theme" in patch) applyDomTheme(next.theme === "system" ? get().systemTheme : next.theme);
      set({ settings: next });
    },
    setSystemTheme: (t) => {
      set({ systemTheme: t });
      if (get().settings.theme === "system") applyDomTheme(t);
    },
  };
});

// Listen for OS theme changes once at module level
if (typeof window !== "undefined" && window.matchMedia) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", (e) =>
    useSettingsStore.getState().setSystemTheme(e.matches ? "dark" : "light"),
  );
}

// ---------- Engine Store (Zustand) ----------
export type EngineStatus = "loading" | "ready" | "error";

const cacheSingleton = new EvalCache();
let engineSingleton: StockfishEngine | null = null;
let secondarySingleton: StockfishEngine | null = null;
let secondaryPromise: Promise<StockfishEngine | null> | null = null;
let startPromise: Promise<EngineMeta> | null = null;

function ensurePrimary(): StockfishEngine {
  if (!engineSingleton) {
    const pref = useSettingsStore.getState().settings.engineMode ?? "auto";
    engineSingleton = new StockfishEngine(pickFlavor(pref));
  }
  return engineSingleton;
}

async function getAnalysisPool(): Promise<StockfishEngine[]> {
  const primary = ensurePrimary();
  const cores = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4;
  if (!primary.multiThread || cores < 6) return [primary];
  if (secondarySingleton?.meta) return [primary, secondarySingleton];
  if (!secondaryPromise) {
    const workerThreads = Math.max(2, Math.floor((cores - 1) / 2));
    const sec = new StockfishEngine("full", { threads: workerThreads, hashMb: 64 });
    secondaryPromise = sec
      .start()
      .then(() => {
        secondarySingleton = sec;
        return sec;
      })
      .catch(() => {
        sec.dispose();
        secondaryPromise = null;
        return null;
      });
  }
  const sec = await secondaryPromise;
  return sec ? [primary, sec] : [primary];
}

interface EngineState {
  engine: StockfishEngine | null;
  cache: EvalCache;
  status: EngineStatus;
  meta: EngineMeta | null;
  error: string | null;
  getAnalysisPool: () => Promise<StockfishEngine[]>;
  init: () => void;
  retry: () => void;
}

export const useEngineStore = create<EngineState>((set, get) => ({
  engine: null,
  cache: cacheSingleton,
  status: "loading",
  meta: null,
  error: null,
  getAnalysisPool,
  init: () => {
    const startedAt = performance.now();
    const pref = useSettingsStore.getState().settings.engineMode ?? "auto";
    const eng = ensurePrimary();
    if (!get().engine) set({ engine: eng });
    if (startPromise) return;
    set({ status: "loading", error: null });
    startPromise = eng
      .start()
      .then((m) => {
        set({ meta: m, status: "ready", engine: eng, error: null });
        trackEvent("engine", "engine_ready", {
          meta: {
            flavor: m.flavor,
            threads: m.threads,
            ms: Math.round(performance.now() - startedAt),
          },
        });
        return m;
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : "Could not load Stockfish";
        if (pref === "auto" && eng.flavor !== "lite") {
          trackEvent("engine", "engine_fallback_lite", {
            level: "warn",
            meta: { from: eng.flavor, reason: msg },
          });
          eng.dispose();
          const lite = new StockfishEngine("lite");
          engineSingleton = lite;
          set({ engine: lite, status: "loading", error: null });
          return lite
            .start()
            .then((m) => {
              set({ meta: m, status: "ready", engine: lite, error: null });
              return m;
            })
            .catch((liteErr: unknown) => {
              const lmsg =
                liteErr instanceof Error ? liteErr.message : "Could not load Stockfish Lite";
              set({ error: lmsg, status: "error" });
              trackEvent("engine", "engine_error", {
                level: "error",
                meta: { flavor: "lite", reason: lmsg },
              });
              throw liteErr;
            });
        }
        set({ error: msg, status: "error" });
        trackEvent("engine", "engine_error", {
          level: "error",
          meta: { flavor: eng.flavor, reason: msg },
        });
        throw err;
      });
    void startPromise.catch(() => undefined);
  },
  retry: () => {
    engineSingleton?.dispose();
    secondarySingleton?.dispose();
    engineSingleton = null;
    secondarySingleton = null;
    secondaryPromise = null;
    startPromise = null;
    set({ meta: null, engine: null, status: "loading", error: null });
    get().init();
  },
}));

// ---------- Games Store (Zustand) ----------
function toListItem(game: SavedGame): GameListItem {
  const { pgn: _pgn, ...rest } = game;
  return rest;
}

interface GamesState {
  games: GameListItem[];
  loading: boolean;
  userId: string | null;
  setUserId: (id: string | null) => void;
  refresh: () => Promise<void>;
  saveGame: (payload: CreateGamePayload) => Promise<GameListItem | null>;
  removeGame: (id: string) => Promise<void>;
  renameGame: (id: string, title: string) => Promise<void>;
}

export const useGamesStore = create<GamesState>((set, get) => ({
  games: [],
  loading: false,
  userId: null,
  setUserId: (id) => {
    if (get().userId === id) return;
    set({ userId: id });
    if (!id) set({ games: [] });
    else void get().refresh();
  },
  refresh: async () => {
    if (!get().userId) {
      set({ games: [] });
      return;
    }
    set({ loading: true });
    try {
      const list = await api.listGames();
      set({ games: list });
    } catch {
      /* keep previous list */
    } finally {
      set({ loading: false });
    }
  },
  saveGame: async (payload) => {
    if (!get().userId) return null;
    try {
      const saved = await api.createGame(payload);
      const item = toListItem(saved);
      set((s) => ({ games: [item, ...s.games] }));
      return item;
    } catch (err) {
      console.warn("Could not save game", err);
      return null;
    }
  },
  removeGame: async (id) => {
    await api.deleteGame(id);
    set((s) => ({ games: s.games.filter((g) => g.id !== id) }));
  },
  renameGame: async (id, title) => {
    const updated = await api.renameGame(id, title);
    set((s) => ({ games: s.games.map((g) => (g.id === id ? { ...g, title: updated.title } : g)) }));
  },
}));
