"use client";

import { useAppStore } from "@/store/appStore";
import {
    RefreshCw,
    Pause,
    Sun,
    Moon
} from "lucide-react";
import { SlimVitals } from "./slim-vitals";

export function TopBar() {
    const { isLiveMode, setLiveMode, theme, toggleTheme } = useAppStore();

    const handleRefresh = () => {
        window.dispatchEvent(new CustomEvent("optischema:refresh"));
    };

    const isDark = theme === "dark";

    return (
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b wb-rule bg-[var(--wb-surface)] px-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
                <button type="button" onClick={() => setLiveMode(!isLiveMode)}
                    aria-label="Automatic metric refresh" aria-pressed={isLiveMode}
                    title="Toggle automatic metric refresh"
                    className="wb-control whitespace-nowrap">
                    {isLiveMode ? <><span className="size-1.5 rounded-full bg-current" aria-hidden="true" /> Auto refresh</> :
                        <><Pause className="size-3.5" aria-hidden="true" /> Paused</>}
                </button>
                <SlimVitals />
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" onClick={handleRefresh} className="wb-icon-control" title="Refresh data" aria-label="Refresh data">
                    <RefreshCw className="size-4" aria-hidden="true" />
                </button>
                <button type="button" onClick={toggleTheme} className="wb-icon-control"
                    title={`Switch to ${isDark ? "light" : "dark"} mode`} aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}>
                    {isDark ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
                </button>
            </div>
        </header>
    );
}
