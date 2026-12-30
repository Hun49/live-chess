import { create } from "zustand";

type Theme = "light" | "dark" | "system";

function apply(t: Theme) {
  if (typeof window === "undefined") return;
  const dark =
    t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

function initial(): Theme {
  try {
    const raw = localStorage.getItem("lc-admin-theme");
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    /* ignore */
  }
  return "system";
}

export const useThemeStore = create<{ theme: Theme; cycle: () => void }>((set, get) => {
  const start = initial();
  apply(start);
  return {
    theme: start,
    cycle: () => {
      const order: Theme[] = ["system", "light", "dark"];
      const next = order[(order.indexOf(get().theme) + 1) % order.length] ?? "system";
      try {
        localStorage.setItem("lc-admin-theme", next);
      } catch {
        /* ignore */
      }
      apply(next);
      set({ theme: next });
    },
  };
});
