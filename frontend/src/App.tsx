import { Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";

import AnalyticsRedirect from "@/app/analytics/page";
import { AppShell } from "@/components/layout/app-shell";
import { useAppStore } from "@/store/appStore";
import { routes } from "./routes";

function QueriesRedirect() {
  const {hash} = useLocation();
  return <Navigate to={hash === "#tracked-queries" ? "/tracked-queries" : "/dashboard#query-explorer"} replace />;
}

/** Keeps <html class="dark"> in sync so portals, dialogs and toasts share the theme. */
function ThemeSync() {
  const theme = useAppStore(state => state.theme);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);
  return null;
}

/** The shell mounts once; only the routed content swaps underneath it. */
function ShellLayout() {
  const {pathname} = useLocation();
  return (
    <AppShell>
      <Suspense fallback={<div className="wb-progress -mx-3 -mt-5 sm:-mx-6 sm:-mt-6 xl:-mx-9" role="progressbar" aria-label="Loading page" />}>
        <div key={pathname} className="wb-enter">
          <Outlet />
        </div>
      </Suspense>
    </AppShell>
  );
}

const {home: Home, dashboard: Dashboard, locks: Locks, tracked: Tracked, health: Health, settings: Settings, saved: Saved} = routes;

export function App() {
  return (
    <BrowserRouter>
      <ThemeSync />
      <Routes>
        <Route path="/" element={<Suspense fallback={null}><Home.Component /></Suspense>} />
        <Route element={<ShellLayout />}>
          <Route path="/dashboard" element={<Dashboard.Component />} />
          <Route path="/locks" element={<Locks.Component />} />
          <Route path="/tracked-queries" element={<Tracked.Component />} />
          <Route path="/health" element={<Health.Component />} />
          <Route path="/settings" element={<Settings.Component />} />
          <Route path="/saved" element={<Saved.Component />} />
        </Route>
        <Route path="/queries" element={<QueriesRedirect />} />
        <Route path="/analytics" element={<AnalyticsRedirect />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
