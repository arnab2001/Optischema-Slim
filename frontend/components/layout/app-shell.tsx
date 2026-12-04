"use client";

import { ReactNode, useEffect, useState } from "react";
import { Toaster } from "sonner";
import { Sidebar } from "./sidebar";
import { TopBar } from "./top-bar";
import { CommandPalette } from "./command-palette";
import { useAppStore } from "@/store/appStore";
import { OptimizationCart } from "@/components/optimization-cart";

export function AppShell({ children }: { children: ReactNode }) {
    const { isSidebarCollapsed, theme } = useAppStore();

    const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 899px)").matches);
    useEffect(() => {
        const media = window.matchMedia("(max-width: 899px)");
        const sync = () => setCompact(media.matches);
        media.addEventListener("change", sync);
        return () => media.removeEventListener("change", sync);
    }, []);

    return (
        <div className={`workbench min-h-screen ${theme === "dark" ? "dark" : ""}`}>
            <Toaster position="bottom-right" theme={theme} closeButton
                toastOptions={{className: "!rounded-lg !border !border-[var(--wb-border)] !bg-[var(--wb-surface)] !text-[var(--wb-text)] !shadow-lg !text-[13px]"}} />
            <CommandPalette />

            <div className="flex h-dvh overflow-hidden">
                <Sidebar compact={compact} />
                <div className={`flex min-w-0 flex-1 flex-col transition-[margin] duration-200 ease-out ${compact || isSidebarCollapsed ? "ml-14" : "ml-56"}`}>
                    <TopBar />
                    <main className="min-w-0 flex-1 overflow-auto px-3 pb-8 pt-5 sm:px-6 sm:pt-6 xl:px-9 [scrollbar-gutter:stable]">
                        {children}
                    </main>
                </div>
            </div>

            <OptimizationCart />
        </div>
    );
}
