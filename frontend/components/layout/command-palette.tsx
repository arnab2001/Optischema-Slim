"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
    Activity, Lock, GitCompareArrows, Stethoscope, Settings, Database, RefreshCw,
    Moon, Sun, Pause, Play, PanelLeft, CornerDownLeft,
} from "lucide-react";
import { useAppStore } from "@/store/appStore";
import { preloadRoute } from "@/src/routes";

const OPEN_EVENT = "optischema:command-palette";
export const openCommandPalette = () => window.dispatchEvent(new CustomEvent(OPEN_EVENT));

type Command = {
    id: string;
    label: string;
    group: "Go to" | "Actions";
    icon: ReactNode;
    keys?: string;
    run: () => void;
};

const isTyping = (target: EventTarget | null) =>
    target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/**
 * ⌘K palette plus two-key "G then …" navigation. Everything here is also reachable
 * by mouse; the palette exists so keyboard users never have to leave the keys.
 */
export function CommandPalette() {
    const navigate = useNavigate();
    const {theme, toggleTheme, isLiveMode, setLiveMode, toggleSidebar} = useAppStore();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [active, setActive] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const returnFocus = useRef<HTMLElement | null>(null);

    const go = (path: string) => () => navigate(path);
    const icon = (Icon: typeof Activity) => <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />;

    const commands: Command[] = useMemo(() => [
        {id: "monitor", label: "Monitor", group: "Go to", icon: icon(Activity), keys: "G M", run: go("/dashboard")},
        {id: "locks", label: "Locks", group: "Go to", icon: icon(Lock), keys: "G L", run: go("/locks")},
        {id: "tracked", label: "Tracked queries", group: "Go to", icon: icon(GitCompareArrows), keys: "G T", run: go("/tracked-queries")},
        {id: "health", label: "Health", group: "Go to", icon: icon(Stethoscope), keys: "G H", run: go("/health")},
        {id: "settings", label: "Settings", group: "Go to", icon: icon(Settings), keys: "G S", run: go("/settings")},
        {id: "connect", label: "Connect a database", group: "Go to", icon: icon(Database), run: go("/")},
        {id: "refresh", label: "Refresh data now", group: "Actions", icon: icon(RefreshCw), keys: "R",
            run: () => window.dispatchEvent(new CustomEvent("optischema:refresh"))},
        {id: "live", label: isLiveMode ? "Pause auto refresh" : "Resume auto refresh", group: "Actions",
            icon: icon(isLiveMode ? Pause : Play), run: () => setLiveMode(!isLiveMode)},
        {id: "theme", label: theme === "dark" ? "Switch to light theme" : "Switch to dark theme", group: "Actions",
            icon: icon(theme === "dark" ? Sun : Moon), run: toggleTheme},
        {id: "sidebar", label: "Toggle sidebar", group: "Actions", icon: icon(PanelLeft), keys: "[", run: toggleSidebar},
        // eslint-disable-next-line react-hooks/exhaustive-deps
    ], [theme, isLiveMode]);

    const results = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return commands;
        // Subsequence match: "trq" finds "Tracked queries". Cheap and predictable.
        return commands.filter(command => {
            const label = command.label.toLowerCase();
            let i = 0;
            for (const ch of label) if (ch === q[i]) i++;
            return i === q.length;
        });
    }, [commands, query]);

    // Global keys: ⌘K / Ctrl+K toggles, "G then X" navigates, "R" refreshes, "[" toggles the rail.
    useEffect(() => {
        let pendingG = 0;
        const onKey = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                setOpen(value => !value);
                return;
            }
            if (open || isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
            const key = event.key.toLowerCase();
            if (pendingG && Date.now() - pendingG < 900) {
                pendingG = 0;
                const target = {m: "/dashboard", l: "/locks", t: "/tracked-queries", h: "/health", s: "/settings"}[key];
                if (target) { event.preventDefault(); navigate(target); }
                return;
            }
            if (key === "g") { pendingG = Date.now(); return; }
            if (key === "r") window.dispatchEvent(new CustomEvent("optischema:refresh"));
            if (key === "[") toggleSidebar();
        };
        const onOpen = () => setOpen(true);
        window.addEventListener("keydown", onKey);
        window.addEventListener(OPEN_EVENT, onOpen);
        return () => {
            window.removeEventListener("keydown", onKey);
            window.removeEventListener(OPEN_EVENT, onOpen);
        };
    }, [open, navigate, toggleSidebar]);

    useEffect(() => {
        if (open) {
            returnFocus.current = document.activeElement as HTMLElement | null;
            setQuery("");
            setActive(0);
            requestAnimationFrame(() => inputRef.current?.focus());
            ["/dashboard", "/locks", "/tracked-queries", "/health", "/settings"].forEach(preloadRoute);
        } else {
            returnFocus.current?.focus?.();
        }
    }, [open]);

    useEffect(() => setActive(0), [query]);
    useEffect(() => {
        listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({block: "nearest"});
    }, [active]);

    if (!open) return null;

    const run = (command?: Command) => {
        if (!command) return;
        setOpen(false);
        command.run();
    };

    let index = -1;
    const groups = (["Go to", "Actions"] as const).map(group => ({group, items: results.filter(r => r.group === group)}))
        .filter(g => g.items.length);

    return (
        <div className="wb-palette fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[14vh]">
            <div className="wb-palette-backdrop absolute inset-0" onClick={() => setOpen(false)} aria-hidden="true" />
            <div role="dialog" aria-modal="true" aria-label="Command menu"
                className="wb-popover relative w-full max-w-lg overflow-hidden"
                onKeyDown={event => {
                    if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
                    else if (event.key === "ArrowDown") { event.preventDefault(); setActive(a => Math.max(0, Math.min(a + 1, results.length - 1))); }
                    else if (event.key === "ArrowUp") { event.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
                    else if (event.key === "Enter") { event.preventDefault(); run(groups.flatMap(g => g.items)[active]); }
                }}>
                <input ref={inputRef} value={query} onChange={event => setQuery(event.target.value)}
                    placeholder="Jump to a page or run an action…"
                    role="combobox" aria-expanded="true" aria-controls="command-list"
                    aria-activedescendant={results.length ? `command-${active}` : undefined}
                    className="h-12 w-full border-b bg-transparent px-4 text-[14px] outline-none wb-rule placeholder:text-[var(--wb-faint)]" />
                <div ref={listRef} id="command-list" role="listbox" className="max-h-80 overflow-y-auto p-1.5">
                    {groups.length === 0 && <p className="wb-muted px-3 py-6 text-center text-[13px]">No matching command.</p>}
                    {groups.map(({group, items}) => (
                        <div key={group} role="group" aria-label={group} className="pb-1">
                            <p className="wb-eyebrow px-2.5 pb-1 pt-2">{group}</p>
                            {items.map(command => {
                                index++;
                                const i = index;
                                return (
                                    <div key={command.id} id={`command-${i}`} role="option" aria-selected={i === active}
                                        data-index={i} data-active={i === active}
                                        onMouseMove={() => setActive(i)} onClick={() => run(command)}
                                        className="wb-palette-item flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13px]">
                                        <span className="wb-muted">{command.icon}</span>
                                        <span className="flex-1">{command.label}</span>
                                        {command.keys && <span className="flex gap-1">{command.keys.split(" ").map(k => <kbd key={k} className="wb-kbd">{k}</kbd>)}</span>}
                                        <CornerDownLeft className="wb-palette-hint wb-faint size-3.5 opacity-0" aria-hidden="true" />
                                    </div>
                                );
                            })}
                        </div>
                    ))}
                </div>
                <div className="wb-faint flex items-center gap-3 border-t wb-rule px-3 py-2 text-2xs">
                    <span className="flex items-center gap-1"><kbd className="wb-kbd">↑</kbd><kbd className="wb-kbd">↓</kbd> move</span>
                    <span className="flex items-center gap-1"><kbd className="wb-kbd">↵</kbd> run</span>
                    <span className="flex items-center gap-1"><kbd className="wb-kbd">esc</kbd> close</span>
                </div>
            </div>
        </div>
    );
}
