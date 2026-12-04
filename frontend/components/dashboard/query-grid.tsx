"use client";

import { Database, SearchX, ArrowDown, ArrowUp, Check, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { exactMs, formatCount, formatDuration } from "@/lib/format";
import { Link } from "react-router-dom";

import { trackingKey } from "@/lib/tracking";

interface QueryMetric {
    userid?: number;
    toplevel?: boolean | null;
    queryid: string;
    query: string;
    calls: number;
    total_time: number;
    mean_time: number;
    rows: number;
    shared_blks_hit?: number;
    shared_blks_read?: number;
}

interface QueryGridProps {
    metrics: QueryMetric[];
    trackedKeys: Set<string>;
    onTrack: (query: QueryMetric) => void;
    totalDbTime: number;
    loading: boolean;
    isConnected: boolean;
    onRowClick: (query: QueryMetric, trigger?: HTMLElement) => void;
}

type SortField = "total_time" | "mean_time" | "calls" | "rows";
type SortDir = "asc" | "desc";

export function QueryGrid({
    metrics,
    totalDbTime,
    loading,
    isConnected,
    onRowClick,
    onTrack,
    trackedKeys,
}: QueryGridProps) {
    const [sortField, setSortField] = useState<SortField>("total_time");
    const [sortDir, setSortDir] = useState<SortDir>("desc");

    // Sort metrics
    const sortedMetrics = useMemo(() => [...metrics].sort((a, b) => {
        const aVal = a[sortField];
        const bVal = b[sortField];
        return sortDir === "desc" ? bVal - aVal : aVal - bVal;
    }), [metrics, sortField, sortDir]);
    // Bars are scaled to the costliest query so small shares stay visible and comparable.
    const maxShare = useMemo(() => Math.max(0, ...metrics.map(m => m.total_time)), [metrics]);

    const handleSort = (field: SortField) => {
        if (sortField === field) {
            setSortDir(sortDir === "desc" ? "asc" : "desc");
        } else {
            setSortField(field);
            setSortDir("desc");
        }
    };

    if (!isConnected) {
        return (
            <div className="wb-surface flex flex-col items-center px-6 py-14 text-center">
                <Database className="wb-faint mb-3 size-5" strokeWidth={1.75} aria-hidden="true" />
                <p className="text-sm font-medium">No database connected</p>
                <p className="wb-muted mb-4 mt-1 text-[13px]">Query statistics come from pg_stat_statements on the connected database.</p>
                <Link to="/" className="wb-primary">Connect a database</Link>
            </div>
        );
    }

    if (metrics.length === 0) {
        if (loading) return <SkeletonTable />;
        return (
            <div className="wb-surface flex flex-col items-center px-6 py-12 text-center">
                <SearchX className="wb-faint mb-3 size-5" strokeWidth={1.75} aria-hidden="true" />
                <p className="text-sm font-medium">No queries match</p>
                <p className="wb-muted mt-1 text-[13px]">Clear the search or filters to see the full sample.</p>
            </div>
        );
    }

    const renderSortHeader = (field: SortField, label: string) => {
        const active = sortField === field;
        const Arrow = active && sortDir === "asc" ? ArrowUp : ArrowDown;
        return (
            <th scope="col"
                aria-sort={active ? (sortDir === "desc" ? "descending" : "ascending") : undefined}
                className="whitespace-nowrap px-3 py-2.5 text-right">
                <button type="button" onClick={() => handleSort(field)}
                    className={`group inline-flex items-center justify-end gap-1 rounded uppercase hover:text-[var(--wb-text)] ${active ? "text-[var(--wb-text)]" : ""}`}>
                    {label}
                    <Arrow className={`size-3 shrink-0 transition-opacity ${active ? "opacity-100" : "opacity-0 group-hover:opacity-50"}`} aria-hidden="true" />
                </button>
            </th>
        );
    };

    return (
        <div className="wb-surface overflow-hidden">
            <div className="wb-scroll max-h-[calc(100dvh-19rem)] min-h-64 overflow-auto" role="region" aria-label="Query metrics table" tabIndex={0}>
                <table className="wb-data-table w-full min-w-[760px] text-[13px]">
                    <thead className="sticky top-0 z-20">
                        <tr>
                            <th scope="col" className="w-10 px-3 py-2.5 text-right"><span className="sr-only">Rank</span>#</th>
                            <th scope="col" className="px-3 py-2.5 text-left">Query</th>
                            <th scope="col" className="w-44 px-3 py-2.5 text-left" title="Share of the sample's total execution time">Time share</th>
                            {renderSortHeader("total_time", "Total")}
                            {renderSortHeader("mean_time", "Mean")}
                            {renderSortHeader("calls", "Calls")}
                            <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right" title="Shared buffer cache hit ratio">Cache hit</th>
                            <th scope="col" className="wb-sticky sticky right-0 z-10 w-28 whitespace-nowrap px-3 py-2.5 text-right"><span className="sr-only">Tracking</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        {sortedMetrics.map((m, index) => {
                            const impactPercent = totalDbTime > 0 ? (m.total_time / totalDbTime) * 100 : null;
                            const hits = m.shared_blks_hit ?? 0;
                            const accesses = hits + (m.shared_blks_read ?? 0);
                            const hitRatio = accesses > 0 ? hits / accesses * 100 : null;
                            const key = trackingKey(m);
                            const tracking = trackedKeys.has(key);
                            const slow = m.mean_time > 500;

                            return (
                                <tr key={key} className="group cursor-pointer"
                                    onClick={event => onRowClick(m, event.currentTarget.querySelector("button") ?? undefined)}>
                                    <td className="wb-faint px-3 py-2 text-right font-mono text-2xs tabular-nums">{index + 1}</td>
                                    <td className="max-w-72 px-3 py-2 lg:max-w-md 2xl:max-w-2xl">
                                        <button type="button" title={m.query.slice(0, 600)}
                                            className="block w-full truncate text-left font-mono text-xs text-[var(--wb-text)] group-hover:text-[var(--wb-accent-text)]"
                                            onClick={event => {
                                                event.stopPropagation();
                                                onRowClick(m, event.currentTarget);
                                            }}>
                                            <SqlPreview sql={m.query} />
                                        </button>
                                    </td>
                                    <td className="px-3 py-2">
                                        {impactPercent == null ? <abbr className="wb-faint text-xs" title="No time recorded in the query sample">–</abbr> :
                                            <div className="flex items-center gap-2.5">
                                                <div className="wb-heat-track h-1.5 w-24 shrink-0 overflow-hidden rounded-full" aria-hidden="true">
                                                    <div className="wb-heat-fill h-full rounded-full" style={{width: `${maxShare > 0 ? Math.max(2, m.total_time / maxShare * 100) : 0}%`}} />
                                                </div>
                                                <span className="font-mono text-xs tabular-nums">{impactPercent < 0.1 ? "<0.1" : impactPercent.toFixed(1)}%</span>
                                            </div>}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-xs font-medium tabular-nums" title={exactMs(m.total_time)}>
                                        {formatDuration(m.total_time)}
                                    </td>
                                    <td className={`whitespace-nowrap px-3 py-2 text-right font-mono text-xs tabular-nums ${slow ? "text-[var(--wb-heat)] font-medium" : ""}`}
                                        title={slow ? `${exactMs(m.mean_time)} per call. Over the 500 ms slow threshold.` : `${exactMs(m.mean_time)} per call`}>
                                        {formatDuration(m.mean_time)}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-xs tabular-nums" title={m.calls.toLocaleString() + " calls"}>{formatCount(m.calls)}</td>
                                    <td className={`whitespace-nowrap px-3 py-2 text-right font-mono text-xs tabular-nums ${hitRatio != null && hitRatio < 90 ? "text-[var(--wb-heat)]" : "wb-muted"}`}>
                                        {hitRatio == null ? <abbr className="wb-faint" title="No shared block accesses recorded">–</abbr> : `${hitRatio.toFixed(1)}%`}
                                    </td>
                                    <td className="wb-sticky sticky right-0 whitespace-nowrap px-2 py-1.5 text-right">
                                        <button type="button" className={`wb-row-action ${tracking ? "wb-row-tracked" : "opacity-60 group-hover:opacity-100 focus-visible:opacity-100"}`} onClick={event => {
                                            event.stopPropagation();
                                            onTrack(m);
                                        }}>{tracking ? <Check className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}{tracking ? "Tracking" : "Track"}</button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

const SQL_KEYWORD = /^(select|insert|update|delete|with|create|alter|drop|begin|commit|set|show|explain|vacuum|analyze|copy|truncate)\b/i;

/** First keyword in the accent so the statement type is scannable down the column. */
function SqlPreview({sql}: {sql: string}) {
    const text = sql.replace(/\s+/g, " ").trim().slice(0, 160);
    const match = text.match(SQL_KEYWORD);
    if (!match) return <>{text}</>;
    return <><span className="font-semibold text-[var(--wb-accent-text)]">{match[0].toUpperCase()}</span>{text.slice(match[0].length)}</>;
}

function SkeletonTable() {
    return (
        <div className="wb-surface overflow-hidden" role="status" aria-label="Loading query statistics">
            <div className="h-9 border-b wb-rule bg-[var(--wb-raised)]" />
            {Array.from({length: 8}, (_, i) => (
                <div key={i} className="flex items-center gap-4 border-b px-3 py-3 wb-rule last:border-0">
                    <div className="wb-skeleton h-3 w-5" />
                    <div className="wb-skeleton h-3 flex-1" style={{maxWidth: `${60 - i * 4}%`}} />
                    <div className="wb-skeleton h-1.5 w-24 rounded-full" />
                    <div className="wb-skeleton h-3 w-14" />
                    <div className="wb-skeleton h-3 w-12" />
                    <div className="wb-skeleton h-3 w-10" />
                </div>
            ))}
        </div>
    );
}
