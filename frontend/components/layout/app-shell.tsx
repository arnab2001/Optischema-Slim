"use client";

import { ReactNode, useEffect, useState } from "react";
import { Sidebar } from "./sidebar";
import { TopBar } from "./top-bar";
import { useAppStore } from "@/store/appStore";
import { Toaster } from "sonner";
import { OptimizationCart } from "@/components/optimization-cart";

interface AppShellProps {
    children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
    const { isSidebarCollapsed, theme } = useAppStore();

    const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 639px)").matches);
    useEffect(() => {
        const media = window.matchMedia("(max-width: 639px)");
        const sync = () => setCompact(media.matches);
        media.addEventListener("change", sync);
        return () => media.removeEventListener("change", sync);
    }, []);
    return (
        <div className={`min-h-screen ${theme === "dark" ? "dark bg-slate-900" : "bg-slate-50"}`}>
            <Toaster position="top-right" richColors />

            <div className="flex h-screen overflow-hidden">
                {/* Sidebar */}
                <Sidebar compact={compact} />

                {/* Main Content */}
                <div className={`min-w-0 flex-1 flex flex-col transition-all duration-300 ${compact || isSidebarCollapsed ? "ml-16" : "ml-64"
                    }`}>
                    {/* Top Bar */}
                    <TopBar />

                    {/* Page Content */}
                    <main className="min-w-0 flex-1 overflow-auto p-2 sm:p-4">
                        {children}
                    </main>
                </div>
            </div>

            {/* Floating Optimization Cart */}
            <OptimizationCart />
        </div>
    );
}
