import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from "@tanstack/react-router";

import { Shell } from "./components/shell.tsx";
import type { AdminContextValue } from "./context.tsx";

export interface RouterContext {
  readonly queryClient: QueryClient;
  /** The signed-in user's permission check, so guards run before a route loads. */
  readonly can: AdminContextValue["can"];
}

/*
 * Code-based route tree: the dashboard is the statistics page alone, as treefy's site has no content to manage.
 * Every role may read the statistics (packages/auth), so the page needs no guard.
 */
const root = createRootRouteWithContext<RouterContext>()({ component: Shell });

const stats = createRoute({
  component: lazyRouteComponent(
    () => import("./stats/stats-page.tsx"),
    "StatsPage"
  ),
  getParentRoute: () => root,
  path: "/",
});

const routeTree = root.addChildren([stats]);

export const createAdminRouter = (
  basepath: string,
  queryClient: QueryClient,
  can: AdminContextValue["can"]
) =>
  createRouter({
    basepath,
    context: { can, queryClient },
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    routeTree,
    scrollRestoration: true,
  });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAdminRouter>;
  }
}
