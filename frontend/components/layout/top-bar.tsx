"use client";

import { useAppStore } from "@/store/appStore";
import { RefreshCw, Sun, Moon } from "lucide-react";
import { useLocation } from "react-router-dom";
import { SlimVitals } from "./slim-vitals";
import { navGroups } from "./sidebar";

const titles: Record<string, readonly [string, string]> = Object.fromEntries([
    ...navGroups.flatMap(group => group.items.map(item => [item.href, [group.label, item.label]] as const)),
    ["/settings", ["Workspace", "Settings"]],
    ["/saved", ["Workspace", "Saved"]],
]);

export function TopBar() {
    const { isLiveMode, setLiveMode, theme, toggleTheme, pendingRefreshes } = useAppStore();
    const { pathname } = useLocation();
    const [section, page] = titles[pathname] ?? ["", ""];
    const busy = pendingRefreshes > 0;
    const isDark = theme === "dark";

    return (
        <header className="relative flex h-12 shrink-0 items-center justify-between gap-3 border-b wb-rule bg-[var(--wb-surface)] px-3 sm:px-5">
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
                {section && <><span className="wb-faint hidden sm:inline">{section}</span><span className="wb-faint hidden sm:inline" aria-hidden="true">/</span></>}
                <span className="truncate font-medium">{page}</span>
            </nav>

            <div className="flex shrink-0 items-center gap-1.5">
                <SlimVitals />
                <button type="button" onClick={() => setLiveMode(!isLiveMode)}
                    aria-pressed={isLiveMode}
                    title={isLiveMode ? "Metrics refresh every 30 s. Click to pause." : "Auto refresh paused. Click to resume."}
                    className="wb-control h-8 whitespace-nowrap !min-h-0 px-2.5 text-xs">
                    <span className={`wb-dot ${isLiveMode ? "text-[var(--wb-positive)]" : "wb-faint"}`}
                        data-busy={isLiveMode && busy} aria-hidden="true" />
                    <span className="sr-only">Automatic metric refresh: </span>
                    {isLiveMode ? <>Live <span className="wb-faint font-mono">30s</span></> : "Paused"}
                </button>
                <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("optischema:refresh"))}
                    className="wb-icon-control border-transparent bg-transparent" title="Refresh now  (R)" aria-label="Refresh data">
                    <RefreshCw className={`size-4 ${busy ? "animate-spin [animation-duration:900ms]" : ""}`} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button type="button" onClick={toggleTheme} className="wb-icon-control border-transparent bg-transparent"
                    title={`Switch to ${isDark ? "light" : "dark"} theme`} aria-label={`Switch to ${isDark ? "light" : "dark"} theme`}>
                    {isDark ? <Sun className="size-4" strokeWidth={1.75} aria-hidden="true" /> : <Moon className="size-4" strokeWidth={1.75} aria-hidden="true" />}
                </button>
            </div>
            {busy && <div className="wb-progress absolute inset-x-0 -bottom-px opacity-70" aria-hidden="true" />}
        </header>
    );
}
