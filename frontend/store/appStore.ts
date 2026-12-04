"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

interface AppState {
    // Sidebar
    isSidebarCollapsed: boolean;
    toggleSidebar: () => void;

    // Live mode
    isLiveMode: boolean;
    setLiveMode: (value: boolean) => void;

    // In-flight data refreshes. Drives the live indicator so it only animates while work happens.
    pendingRefreshes: number;
    beginRefresh: () => void;
    endRefresh: () => void;

    // Theme
    theme: "light" | "dark";
    setTheme: (theme: "light" | "dark") => void;
    toggleTheme: () => void;

    // Selected query for inspector
    selectedQueryId: string | null;
    setSelectedQueryId: (id: string | null) => void;
}

export const useAppStore = create<AppState>()(
    persist(
        (set) => ({
            // Sidebar
            isSidebarCollapsed: false,
            toggleSidebar: () => set((state) => ({ isSidebarCollapsed: !state.isSidebarCollapsed })),

            // Live mode
            isLiveMode: true,
            setLiveMode: (value) => set({ isLiveMode: value }),

            pendingRefreshes: 0,
            beginRefresh: () => set((state) => ({ pendingRefreshes: state.pendingRefreshes + 1 })),
            endRefresh: () => set((state) => ({ pendingRefreshes: Math.max(0, state.pendingRefreshes - 1) })),

            // Theme
            // First visit follows the OS; after that the explicit choice is persisted.
            theme: typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light",
            setTheme: (theme) => set({ theme }),
            toggleTheme: () => set((state) => ({ theme: state.theme === "light" ? "dark" : "light" })),

            // Selected query
            selectedQueryId: null,
            setSelectedQueryId: (id) => set({ selectedQueryId: id }),
        }),
        {
            name: "optischema-app-store",
            partialize: (state) => ({
                isSidebarCollapsed: state.isSidebarCollapsed,
                theme: state.theme,
                isLiveMode: state.isLiveMode,
            }),
        }
    )
);
