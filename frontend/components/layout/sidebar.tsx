"use client";

import { useAppStore } from "@/store/appStore";
import { useConnectionStore } from "@/store/connectionStore";
import {
    Activity,
    Lock,
    GitCompareArrows,
    Stethoscope,
    Settings,
    PanelLeftClose,
    PanelLeftOpen,
    Database,
    ChevronsUpDown,
    Plus,
    Check,
    Search,
    MessageSquare,
    type LucideIcon,
} from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { preloadRoute } from "@/src/routes";
import { openCommandPalette } from "./command-palette";
import { Logomark } from "./logomark";

interface SavedConnection {
    id: number;
    name: string;
    host: string;
    port: string;
    database: string;
    username: string;
    ssl: boolean;
    last_used_at: string | null;
}

type NavItem = { href: string; label: string; icon: LucideIcon; hint: string };

// Grouped by the job the user is doing, not by feature inventory:
// find the costly query -> measure the change -> keep the database healthy.
export const navGroups: { label: string; items: NavItem[] }[] = [
    {
        label: "Investigate",
        items: [
            { href: "/dashboard", label: "Monitor", icon: Activity, hint: "G M" },
            { href: "/locks", label: "Locks", icon: Lock, hint: "G L" },
            { href: "/tracked-queries", label: "Tracked queries", icon: GitCompareArrows, hint: "G T" },
        ],
    },
    {
        label: "Maintain",
        items: [
            { href: "/health", label: "Health", icon: Stethoscope, hint: "G H" },
        ],
    },
];

// Feedback decides what gets built next; the form asks where the database runs and what would help.
const FEEDBACK_URL = "https://github.com/arnab2001/Optischema-Slim/issues/new?template=feedback.yml";

const settingsItem: NavItem = { href: "/settings", label: "Settings", icon: Settings, hint: "G S" };

export function Sidebar({compact = false}: {compact?: boolean}) {
    const { isSidebarCollapsed: collapsed, toggleSidebar } = useAppStore();
    const isSidebarCollapsed = compact || collapsed;
    const { isConnected, pool, syncStatus, database: liveDatabase, host: liveHost, savedConnectionId: activeConnectionId } = useConnectionStore();
    const { pathname } = useLocation();
    const [connectionDropdownOpen, setConnectionDropdownOpen] = useState(false);
    const [savedConnections, setSavedConnections] = useState<SavedConnection[]>([]);
    const [switching, setSwitching] = useState(false);
    const menuRef = useRef<HTMLDivElement>(null);

    // Live connection details come from the store (one /status poll); only the saved list is fetched here.
    const fetchSaved = async () => {
        const apiUrl = import.meta.env.VITE_API_URL || "";
        try {
            const res = await fetch(`${apiUrl}/api/connection/saved`);
            if (res.ok) setSavedConnections((await res.json()).connections || []);
        } catch (error) {
            console.error("Failed to fetch connections:", error);
        }
    };
    const savedName = savedConnections.find(connection => connection.id === activeConnectionId)?.name;
    const activeConnection = isConnected && liveDatabase
        ? {name: savedName || liveDatabase, detail: `${liveDatabase} · ${liveHost ?? ""}`}
        : null;

    useEffect(() => { void syncStatus(); }, [syncStatus]);
    useEffect(() => { void fetchSaved(); }, [isConnected, liveDatabase]);

    useEffect(() => {
        if (!connectionDropdownOpen) return;
        void fetchSaved();
        const close = (event: MouseEvent | KeyboardEvent) => {
            if (event instanceof KeyboardEvent ? event.key === "Escape" : !menuRef.current?.contains(event.target as Node)) {
                setConnectionDropdownOpen(false);
            }
        };
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", close);
        return () => {
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", close);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [connectionDropdownOpen]);

    const handleSwitchConnection = async (connectionId: number) => {
        if (switching || connectionId === activeConnectionId) return;
        setSwitching(true);
        const apiUrl = import.meta.env.VITE_API_URL || "";
        try {
            const response = await fetch(`${apiUrl}/api/connection/switch/${connectionId}`, { method: "POST" });
            if (response.ok) {
                setConnectionDropdownOpen(false);
                window.location.reload();
            } else {
                const error = await response.json().catch(() => ({}));
                toast.error(error.detail || "Failed to switch connection");
            }
        } catch (error) {
            console.error("Failed to switch connection:", error);
            toast.error("Failed to switch connection");
        } finally {
            setSwitching(false);
        }
    };

    const displayName = activeConnection?.name || (isConnected ? "Connected" : "No database");
    const detail = activeConnection?.detail || (isConnected ? "PostgreSQL" : "Connect PostgreSQL");

    const renderLink = ({href, label, icon: Icon, hint}: NavItem) => (
        <Link key={href} to={href}
            onMouseEnter={() => preloadRoute(href)} onFocus={() => preloadRoute(href)}
            aria-label={isSidebarCollapsed ? label : undefined}
            aria-current={pathname === href ? "page" : undefined}
            title={isSidebarCollapsed ? `${label}  ${hint}` : undefined}
            className={`wb-nav-link group flex h-8 items-center gap-2.5 rounded-md ${isSidebarCollapsed ? "justify-center" : "px-2"}`}>
            <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            {!isSidebarCollapsed && <>
                <span className="flex-1 truncate text-[13px] font-medium">{label}</span>
                <span className="wb-faint font-mono text-2xs opacity-0 transition-opacity group-hover:opacity-100">{hint}</span>
            </>}
        </Link>
    );

    return (
        <aside className={`wb-rail fixed inset-y-0 left-0 z-30 flex flex-col border-r transition-[width] duration-200 ease-out ${isSidebarCollapsed ? "w-14" : "w-56"}`}>
            <Link to="/" aria-label="OptiSchema Slim home" className={`flex h-12 shrink-0 items-center gap-2.5 ${isSidebarCollapsed ? "justify-center" : "px-3.5"}`}>
                <span className="wb-mark"><Logomark /></span>
                {!isSidebarCollapsed && <span className="truncate text-[13px] font-semibold tracking-tight">
                    OptiSchema <span className="wb-faint font-normal">Slim</span>
                </span>}
            </Link>

            {/* Database switcher: the scope every number on screen belongs to. */}
            <div ref={menuRef} className="relative px-2 pb-2">
                <button type="button"
                    onClick={() => setConnectionDropdownOpen(open => !open)}
                    aria-expanded={connectionDropdownOpen} aria-controls="workspace-connections"
                    aria-label={isSidebarCollapsed ? `Database: ${displayName}` : undefined}
                    title={isSidebarCollapsed ? displayName : undefined}
                    className={`wb-rail-control flex w-full items-center gap-2 rounded-lg text-left ${isSidebarCollapsed ? "h-9 justify-center" : "px-2.5 py-1.5"}`}>
                    <span className={`relative flex ${isConnected ? "text-[var(--wb-positive)]" : "wb-faint"}`}>
                        <Database className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        {isSidebarCollapsed && <span className="wb-dot absolute -right-0.5 -top-0.5 !size-1.5" aria-hidden="true" />}
                    </span>
                    {!isSidebarCollapsed && <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-medium">{displayName}</span>
                        <span className="wb-faint block truncate font-mono text-2xs">{detail}</span>
                    </span>}
                    {!isSidebarCollapsed && <ChevronsUpDown className="wb-faint size-3.5 shrink-0" aria-hidden="true" />}
                </button>

                {isConnected && pool && !isSidebarCollapsed && <p className="wb-muted px-2 pt-1 font-mono text-2xs">
                    Connections {pool.size} of {pool.max_size}<br />
                    <span className="wb-faint">pooler: {pool.pooler}</span>
                </p>}

                {connectionDropdownOpen && <div id="workspace-connections"
                    className={`wb-popover absolute z-40 max-h-[65dvh] overflow-auto p-1 ${isSidebarCollapsed ? "left-full top-0 ml-1 w-64" : "inset-x-2 top-full mt-1"}`}>
                    {savedConnections.length > 0 && <p className="wb-eyebrow px-2 pb-1 pt-1.5">Saved connections</p>}
                    {savedConnections.map(conn => {
                        const active = conn.id === activeConnectionId;
                        return (
                            <button key={conn.id} type="button" onClick={() => handleSwitchConnection(conn.id)}
                                disabled={switching || active}
                                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--wb-raised)] disabled:cursor-default">
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[13px] font-medium">{conn.name}</span>
                                    <span className="wb-faint block truncate font-mono text-2xs">{conn.host}/{conn.database}</span>
                                </span>
                                {active && <Check className="size-3.5 shrink-0 text-[var(--wb-accent-text)]" aria-hidden="true" />}
                            </button>
                        );
                    })}
                    {savedConnections.length > 0 && <div className="my-1 border-t wb-rule" />}
                    <Link to="/" className="wb-muted flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-[var(--wb-raised)] hover:text-[var(--wb-text)]"
                        onClick={() => setConnectionDropdownOpen(false)}>
                        <Plus className="size-3.5" aria-hidden="true" /> Connect a database
                    </Link>
                </div>}
            </div>

            <div className="px-2 pb-3">
                <button type="button" onClick={openCommandPalette}
                    aria-label="Open command menu"
                    title={isSidebarCollapsed ? "Command menu  ⌘K" : undefined}
                    className={`wb-nav-link flex h-8 w-full items-center gap-2.5 rounded-md ${isSidebarCollapsed ? "justify-center" : "px-2"}`}>
                    <Search className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    {!isSidebarCollapsed && <>
                        <span className="flex-1 text-left text-[13px]">Jump to…</span>
                        <kbd className="wb-kbd">⌘K</kbd>
                    </>}
                </button>
            </div>

            <nav aria-label="Workspace" className="flex-1 space-y-4 overflow-y-auto px-2">
                {navGroups.map(group => (
                    <div key={group.label}>
                        {!isSidebarCollapsed ? <p className="wb-eyebrow mb-1 px-2">{group.label}</p>
                            : <div className="mx-auto mb-2 h-px w-5 bg-[var(--wb-border)]" aria-hidden="true" />}
                        <div className="space-y-0.5">{group.items.map(renderLink)}</div>
                    </div>
                ))}
            </nav>

            <div className="space-y-0.5 border-t wb-rule p-2">
                {renderLink(settingsItem)}
                <a href={FEEDBACK_URL} target="_blank" rel="noreferrer"
                    aria-label={isSidebarCollapsed ? "Share feedback (opens GitHub)" : undefined}
                    title={isSidebarCollapsed ? "Share feedback" : "Opens a GitHub issue form"}
                    className={`wb-nav-link flex h-8 items-center gap-2.5 rounded-md ${isSidebarCollapsed ? "justify-center" : "px-2"}`}>
                    <MessageSquare className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    {!isSidebarCollapsed && <span className="text-[13px]">Share feedback</span>}
                </a>
                {!compact && <button type="button" onClick={toggleSidebar} aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
                    title={collapsed ? "Expand navigation" : undefined}
                    className={`wb-nav-link flex h-8 w-full items-center gap-2.5 rounded-md ${collapsed ? "justify-center" : "px-2"}`}>
                    {collapsed ? <PanelLeftOpen className="size-4" strokeWidth={1.75} aria-hidden="true" />
                        : <><PanelLeftClose className="size-4" strokeWidth={1.75} aria-hidden="true" /><span className="text-[13px]">Collapse</span></>}
                </button>}
            </div>
        </aside>
    );
}
