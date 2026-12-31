import {
  Link,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from "@tanstack/react-router";
import { Shell } from "@/components/Shell";
import { Spinner } from "@/components/common";
import HomePage from "@/pages/Home";

export interface TrainNavState {
  fen?: string;
  bandId?: string;
  userColor?: "w" | "b" | "random";
  openingLine?: { name: string; eco: string; moves: string[] };
  autoStart?: boolean;
}

function asBoundedString(val: unknown, max: number): string | undefined {
  return typeof val === "string" && val.length > 0 && val.length <= max ? val : undefined;
}

function parseAnalyzeSearch(search: Record<string, unknown>): {
  game?: string;
  fen?: string;
  ply?: string;
} {
  const out: { game?: string; fen?: string; ply?: string } = {};
  const game = asBoundedString(search.game, 128);
  const fen = asBoundedString(search.fen, 160);
  const ply = asBoundedString(search.ply, 16);
  if (game !== undefined) out.game = game;
  if (fen !== undefined) out.fen = fen;
  if (ply !== undefined) out.ply = ply;
  return out;
}

function RouteFallback() {
  return (
    <div className="flex min-h-[45dvh] items-center justify-center gap-2 text-[12px] text-faint">
      <Spinner size={15} /> Loading…
    </div>
  );
}

const rootRoute = createRootRoute({
  component: Shell,
  pendingComponent: RouteFallback,
  errorComponent: ({ reset }) => (
    <main className="mx-auto max-w-md px-6 py-16 text-center">
      <div className="card p-6">
        <p className="text-sm font-semibold text-ink">Unable to load this view.</p>
        <p className="mt-1 text-xs text-muted">Try reloading the route.</p>
        <button type="button" className="btn-soft mt-4 px-3.5 py-2 text-xs" onClick={() => reset()}>
          Try again
        </button>
      </div>
    </main>
  ),
  notFoundComponent: () => (
    <main className="mx-auto max-w-md px-6 py-16 text-center">
      <div className="card p-6">
        <h1 className="text-lg font-bold text-ink">Page not found</h1>
        <Link to="/" className="btn-primary mt-4 inline-flex px-4 py-2 text-xs">
          Back to Overview
        </Link>
      </div>
    </main>
  ),
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomePage,
});

const analyzeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/analyze",
  validateSearch: parseAnalyzeSearch,
  component: lazyRouteComponent(() => import("@/pages/Analyze")),
});

const trainRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/train",
  component: lazyRouteComponent(() => import("@/pages/Train")),
});

const drillsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/drills",
  component: lazyRouteComponent(() => import("@/pages/Drills")),
});

const openingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/openings",
  component: lazyRouteComponent(() => import("@/pages/Openings")),
});

const openingGuideRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/openings/$slug",
  component: lazyRouteComponent(() => import("@/pages/Openings")),
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/setup",
  component: lazyRouteComponent(() => import("@/pages/Setup")),
});

const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/history",
  component: lazyRouteComponent(() => import("@/pages/History")),
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: lazyRouteComponent(() => import("@/pages/Settings")),
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  analyzeRoute,
  trainRoute,
  drillsRoute,
  openingsRoute,
  openingGuideRoute,
  setupRoute,
  historyRoute,
  settingsRoute,
]);

export const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  defaultPendingComponent: RouteFallback,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
  interface HistoryState extends TrainNavState {}
}
