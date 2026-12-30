import { useEffect, type ReactNode } from "react";
import {
  DEPTH_PRESETS,
  useSettingsStore,
  type DepthSetting,
  type Settings,
  type ThemeSetting,
} from "@/store/useAppStore";

export { DEPTH_PRESETS, type DepthSetting, type Settings, type ThemeSetting };

export function SettingsProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    const s = useSettingsStore.getState();
    const resolved = s.settings.theme === "system" ? s.systemTheme : s.settings.theme;
    document.documentElement.classList.toggle("dark", resolved === "dark");
  }, []);
  return <>{children}</>;
}

export function useSettings() {
  const settings = useSettingsStore((s) => s.settings);
  const systemTheme = useSettingsStore((s) => s.systemTheme);
  const update = useSettingsStore((s) => s.update);
  const resolvedTheme: "light" | "dark" =
    settings.theme === "system" ? systemTheme : settings.theme;
  return {
    settings,
    resolvedTheme,
    update,
    analysisDepth: DEPTH_PRESETS[settings.depth].depth,
  };
}
