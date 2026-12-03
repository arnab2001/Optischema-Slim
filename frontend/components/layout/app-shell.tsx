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

    const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 899px)").matches);
    useEffect(() => {
        const media = window.matchMedia("(max-width: 899px)");
        const sync = () => setCompact(media.matches);
        media.addEventListener("change", sync);
        return () => media.removeEventListener("change", sync);
    }, []);
    return (
        <div className={`workbench min-h-screen ${theme === "dark" ? "dark" : ""}`}>
            <Toaster position="top-right" richColors />

            <div className="flex h-dvh overflow-hidden">
                {/* Sidebar */}
                <Sidebar compact={compact} />

                {/* Main Content */}
                <div className={`flex min-w-0 flex-1 flex-col ${compact || isSidebarCollapsed ? "ml-14" : "ml-52"
                    }`}>
                    {/* Top Bar */}
                    <TopBar />

                    {/* Page Content */}
                    <main className="min-w-0 flex-1 overflow-auto px-3 pb-6 pt-5 sm:px-6 sm:pt-6 xl:px-9">
                        {children}
                    </main>
                </div>
            </div>

            {/* Floating Optimization Cart */}
            <OptimizationCart />
        </div>
    );
}
