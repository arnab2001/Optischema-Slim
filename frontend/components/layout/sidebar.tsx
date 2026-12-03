"use client";

import { useAppStore } from "@/store/appStore";
import { useConnectionStore } from "@/store/connectionStore";
import {
    LayoutDashboard,
    BarChart3,
    Bookmark,
    Settings,
    ChevronLeft,
    ChevronRight,
    Database,
    ChevronDown,
    Plus,
    Check,
    DatabaseZap
} from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useState, useEffect } from "react";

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

const navItems = [
    { href: "/dashboard", label: "Monitor", icon: LayoutDashboard },
    { href: "/tracked-queries", label: "Tracked queries", icon: Bookmark },
    { href: "/health", label: "Health", icon: BarChart3 },
    { href: "/settings", label: "Settings", icon: Settings },
];

export function Sidebar({compact = false}: {compact?: boolean}) {
    const { isSidebarCollapsed: collapsed, toggleSidebar } = useAppStore();
    const isSidebarCollapsed = compact || collapsed;
    const { isConnected, syncStatus } = useConnectionStore();
    const { pathname } = useLocation();
    const [connectionDropdownOpen, setConnectionDropdownOpen] = useState(false);
    const [savedConnections, setSavedConnections] = useState<SavedConnection[]>([]);
    const [activeConnectionId, setActiveConnectionId] = useState<number | null>(null);
    const [activeConnectionName, setActiveConnectionName] = useState<string | null>(null);
    const [switching, setSwitching] = useState(false);
    // Fetch saved connections and current status
    const fetchConnections = async () => {
        const apiUrl = import.meta.env.VITE_API_URL || "";
        try {
            // Sync with global store
            await syncStatus();

            const savedRes = await fetch(`${apiUrl}/api/connection/saved`);
            const connections: SavedConnection[] = savedRes.ok ? (await savedRes.json()).connections || [] : [];
            if (savedRes.ok) setSavedConnections(connections);

            const statusRes = await fetch(`${apiUrl}/api/connection/status`);
            if (statusRes.ok) {
                const status = await statusRes.json();
                setActiveConnectionId(status.saved_connection_id);
                const saved = connections.find(connection => connection.id === status.saved_connection_id);
                const current = status.current_config;
                setActiveConnectionName(saved?.name || (current ? `${current.host}/${current.database}` : null));
            }

        } catch (error) {
            console.error("Failed to fetch connections:", error);
        }
    };

    useEffect(() => {
        fetchConnections();
    }, []);

    useEffect(() => {
        if (connectionDropdownOpen) {
            fetchConnections();
        }
    }, [connectionDropdownOpen]);

    // Update active connection name when savedConnections changes
    useEffect(() => {
        if (activeConnectionId) {
            const activeConn = savedConnections.find(c => c.id === activeConnectionId);
            setActiveConnectionName(activeConn?.name || null);
        }
    }, [savedConnections, activeConnectionId]);

    const handleSwitchConnection = async (connectionId: number) => {
        if (switching || connectionId === activeConnectionId) return;

        setSwitching(true);
        const apiUrl = import.meta.env.VITE_API_URL || "";
        try {
            const response = await fetch(`${apiUrl}/api/connection/switch/${connectionId}`, {
                method: 'POST'
            });

            if (response.ok) {
                await fetchConnections();
                setConnectionDropdownOpen(false);
                window.location.reload();
            } else {
                const error = await response.json().catch(() => ({}));
                alert(error.detail || 'Failed to switch connection');
            }
        } catch (error) {
            console.error('Failed to switch connection:', error);
            alert('Failed to switch connection');
        } finally {
            setSwitching(false);
        }
    };

    const displayName = activeConnectionName || (isConnected ? "Connected" : "No connection");

    return (
        <aside className={`wb-rail fixed inset-y-0 left-0 z-30 flex flex-col border-r ${isSidebarCollapsed ? "w-14" : "w-52"}`}>
            <Link to="/" aria-label="OptiSchema Slim home" className={`flex h-14 shrink-0 items-center gap-2.5 ${isSidebarCollapsed ? "justify-center" : "px-4"}`}>
                <span className="wb-mark"><DatabaseZap className="size-[17px]" aria-hidden="true" /></span>
                {!isSidebarCollapsed && <span className="text-[15px] font-semibold tracking-tight">OptiSchema <span className="font-normal text-[#a8c3b4]">Slim</span></span>}
            </Link>

            <div className="relative px-2 py-3">
                <button type="button"
                    onClick={() => setConnectionDropdownOpen(!connectionDropdownOpen)}
                    aria-expanded={connectionDropdownOpen} aria-controls="workspace-connections"
                    aria-label={isSidebarCollapsed ? "Database connections" : undefined}
                    title={isSidebarCollapsed ? displayName : undefined}
                    className={`wb-rail-control flex w-full items-center gap-2 rounded-lg text-left ${isSidebarCollapsed ? "h-10 justify-center" : "px-2.5 py-2"}`}>
                    <Database className="size-4 shrink-0 text-[#a4c1b2]" aria-hidden="true" />
                    {!isSidebarCollapsed && <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium">{displayName}</span>
                        <span className="mt-0.5 block text-[11px] text-[#bacdc2]">{isConnected ? "PostgreSQL connected" : "Connect PostgreSQL"}</span>
                    </span>}
                    {!isSidebarCollapsed && <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />}
                </button>

                <div id="workspace-connections" hidden={!connectionDropdownOpen}
                    className={`wb-surface absolute z-10 max-h-[65dvh] overflow-auto p-1.5 text-[var(--wb-text)] shadow-lg ${isSidebarCollapsed ? "left-full top-3 w-56" : "inset-x-2 top-full"}`}>
                    {savedConnections.map(conn => (
                        <button key={conn.id} type="button" onClick={() => handleSwitchConnection(conn.id)}
                            disabled={switching || conn.id === activeConnectionId}
                            className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-[var(--wb-raised)] disabled:cursor-default">
                            {conn.id === activeConnectionId ? <Check className="size-4 shrink-0" aria-hidden="true" /> : <Database className="size-4 shrink-0" aria-hidden="true" />}
                            <span className="min-w-0">
                                <span className="block truncate font-medium">{conn.name}</span>
                                <span className="wb-muted block truncate text-xs">{conn.host}/{conn.database}</span>
                            </span>
                        </button>
                    ))}
                    <Link to="/" className="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-[var(--wb-raised)]"
                        onClick={() => setConnectionDropdownOpen(false)}>
                        <Plus className="size-4" aria-hidden="true" /> Connect a database
                    </Link>
                </div>
            </div>

            <nav aria-label="Workspace" className="flex-1 space-y-1 px-2">
                {navItems.map(({href, label, icon: Icon}) => (
                    <Link key={href} to={href}
                        aria-label={isSidebarCollapsed ? label : undefined}
                        aria-current={pathname === href ? "page" : undefined}
                        title={isSidebarCollapsed ? label : undefined}
                        className={`wb-nav-link flex h-10 items-center gap-2.5 rounded-lg ${isSidebarCollapsed ? "justify-center" : "px-2.5"}`}>
                        <Icon className="size-[17px] shrink-0" aria-hidden="true" />
                        {!isSidebarCollapsed && <span className="text-[13px] font-medium">{label}</span>}
                    </Link>
                ))}
            </nav>

            {!compact && <div className="p-2">
                <button type="button" onClick={toggleSidebar} aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
                    className={`wb-nav-link flex h-10 w-full items-center gap-2 rounded-lg px-2.5 ${collapsed ? "justify-center" : ""}`}>
                    {collapsed ? <ChevronRight className="size-4" aria-hidden="true" /> : <><ChevronLeft className="size-4" aria-hidden="true" /><span className="text-xs">Collapse</span></>}
                </button>
            </div>}
        </aside>
    );
}
