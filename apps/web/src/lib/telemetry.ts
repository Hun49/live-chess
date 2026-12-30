import { rpc } from "./api";

type TelemetryType =
  | "page_view"
  | "interaction"
  | "engine"
  | "tts"
  | "error"
  | "sync"
  | "analysis"
  | "drill"
  | "opening";

type TelemetryLevel = "info" | "warn" | "error";

let installed = false;

export function trackEvent(
  eventType: TelemetryType,
  name: string,
  opts: { level?: TelemetryLevel; route?: string; meta?: Record<string, unknown> } = {},
): void {
  if (typeof window === "undefined") return;
  const payload = {
    eventType,
    level: opts.level ?? "info",
    name: name.slice(0, 120),
    route: (opts.route ?? window.location.pathname).slice(0, 160),
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    ...(opts.meta ? { meta: opts.meta } : {}),
  };
  void rpc.api.telemetry.event.$post({ json: payload }).catch(() => {
    /* telemetry is strictly best-effort */
  });
}

export async function submitUserFeedback(input: {
  category: "bug" | "ux" | "idea" | "general";
  rating?: number | null;
  message: string;
  route?: string;
}): Promise<void> {
  const res = await rpc.api.feedback.$post({
    json: {
      category: input.category,
      rating: input.rating ?? null,
      message: input.message,
      route: input.route ?? (typeof window !== "undefined" ? window.location.pathname : "/"),
    },
  });
  if (!res.ok) {
    throw new Error(`Could not send feedback (${res.status})`);
  }
}

export function installGlobalErrorHandlers(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (ev) => {
    trackEvent("error", ev.message || "window.error", {
      level: "error",
      meta: { file: ev.filename, line: ev.lineno, col: ev.colno },
    });
  });
  window.addEventListener("unhandledrejection", (ev) => {
    const msg =
      ev.reason instanceof Error
        ? ev.reason.message
        : typeof ev.reason === "string"
          ? ev.reason
          : "unhandledrejection";
    trackEvent("error", msg.slice(0, 120), { level: "error" });
  });
}
