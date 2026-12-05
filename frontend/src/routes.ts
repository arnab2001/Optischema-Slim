import { lazy, type ComponentType } from "react";

// Each page is its own chunk. `preload` lets the nav warm a chunk on hover/focus,
// so by the time the click lands the code is usually already parsed.
function page<T extends ComponentType>(load: () => Promise<{ default: T }>) {
  let pending: Promise<{ default: T }> | undefined;
  const preload = () => (pending ??= load());
  return { Component: lazy(preload), preload };
}

export const routes = {
  home: page(() => import("@/app/page")),
  dashboard: page(() => import("@/app/dashboard/page")),
  locks: page(() => import("@/app/locks/page")),
  tracked: page(() => import("@/app/tracked-queries/page")),
  health: page(() => import("@/app/health/page")),
  settings: page(() => import("@/app/settings/page")),
  saved: page(() => import("@/app/saved/page")),
};

const byPath: Record<string, () => Promise<unknown>> = {
  "/": routes.home.preload,
  "/dashboard": routes.dashboard.preload,
  "/locks": routes.locks.preload,
  "/tracked-queries": routes.tracked.preload,
  "/health": routes.health.preload,
  "/settings": routes.settings.preload,
  "/saved": routes.saved.preload,
};

export function preloadRoute(path: string) {
  void byPath[path.split(/[?#]/)[0]]?.();
}
