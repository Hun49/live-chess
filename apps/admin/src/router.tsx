import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
} from "@tanstack/react-router";
import { AdminShell } from "@/components/AdminShell";
import { adminApi } from "@/lib/api";

async function requireAdminGuard() {
  try {
    await adminApi.me();
  } catch {
    throw redirect({ to: "/login" });
  }
}

const rootRoute = createRootRoute({
  component: AdminShell,
  notFoundComponent: () => (
    <div className="panel mx-auto max-w-md p-6 text-center text-sm text-muted">Page not found.</div>
  ),
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: lazyRouteComponent(() => import("./pages/LoginPage"), "LoginPage"),
});

const overviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: requireAdminGuard,
  component: lazyRouteComponent(() => import("./pages/OverviewPage"), "OverviewPage"),
});

const usersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/users",
  beforeLoad: requireAdminGuard,
  component: lazyRouteComponent(() => import("./pages/UsersPage"), "UsersPage"),
});

const chesscomRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/chesscom",
  beforeLoad: requireAdminGuard,
  component: lazyRouteComponent(() => import("./pages/ChessComPage"), "ChessComPage"),
});

const eventsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/events",
  beforeLoad: requireAdminGuard,
  component: lazyRouteComponent(() => import("./pages/EventsPage"), "EventsPage"),
});

const feedbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/feedback",
  beforeLoad: requireAdminGuard,
  component: lazyRouteComponent(() => import("./pages/FeedbackPage"), "FeedbackPage"),
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  overviewRoute,
  usersRoute,
  chesscomRoute,
  eventsRoute,
  feedbackRoute,
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
