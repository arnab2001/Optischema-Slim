"use client";

import { Database, Search, ArrowUpDown, Check } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { trackingKey } from "./tracking-panel";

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
    const sortedMetrics = [...metrics].sort((a, b) => {
        const aVal = a[sortField];
        const bVal = b[sortField];
        return sortDir === "desc" ? bVal - aVal : aVal - bVal;
    });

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
            <div className="wb-surface p-8 text-center">
                <Database className="wb-muted mx-auto mb-3 size-6" aria-hidden="true" />
                <p className="wb-muted mb-3 text-sm">Connect to a database to view query metrics.</p>
                <Link to="/" className="wb-primary">Connect a database</Link>
            </div>
        );
    }

    if (metrics.length === 0) {
        return (
            <div className="wb-surface wb-muted flex items-center justify-center gap-2 p-8 text-sm">
                {!loading && <Search className="size-4" aria-hidden="true" />}
                {loading ? "Loading metrics…" : "No queries match the current filters."}
            </div>
        );
    }

    const renderSortHeader = (field: SortField, label: string) => (
        <th scope="col"
            aria-sort={sortField === field ? (sortDir === "desc" ? "descending" : "ascending") : undefined}
            className="px-3 py-3 text-right">
            <button type="button" onClick={() => handleSort(field)}
                className={`inline-flex items-center justify-end gap-1 rounded text-right ${sortField === field ? "wb-link" : ""}`}>
                {label}
                <ArrowUpDown className="size-3 shrink-0" aria-hidden="true" />
            </button>
        </th>
    );

    return (
        <div className="wb-surface overflow-hidden">
            <div className="wb-scroll max-h-[52vh] overflow-auto" role="region" aria-label="Query metrics table" tabIndex={0}>
                <table className="wb-data-table w-full min-w-[710px] text-[13px]">
                    <thead className="sticky top-0 z-20">
                        <tr className="border-b text-xs">
                            <th scope="col" className="px-3 py-3 text-left">Query source</th>
                            <th scope="col" className="whitespace-nowrap px-3 py-3 text-right">Cache hit</th>
                            <th scope="col" className="w-36 px-3 py-3 text-left">Share of sampled query time</th>
                            {renderSortHeader("calls", "Calls")}
                            {renderSortHeader("mean_time", "Mean execution time")}
                            {renderSortHeader("total_time", "Total time")}
                            <th scope="col" className="wb-sticky sticky right-0 z-10 whitespace-nowrap border-l px-3 py-3 text-right">Tracking</th>
                        </tr>
                    </thead>
                    <tbody>
                        {sortedMetrics.map(m => {
                            const impactPercent = totalDbTime > 0 ? (m.total_time / totalDbTime) * 100 : null;
                            const hits = m.shared_blks_hit ?? 0;
                            const accesses = hits + (m.shared_blks_read ?? 0);
                            const hitRatio = accesses > 0 ? hits / accesses * 100 : null;
                            const key = trackingKey(m);
                            const tracking = trackedKeys.has(key);

                            return (
                                <tr key={key} className="cursor-pointer"
                                    onClick={event => onRowClick(m, event.currentTarget.querySelector("button") ?? undefined)}>
                                    <td className="max-w-64 px-3 py-2.5 lg:max-w-sm 2xl:max-w-lg">
                                        <button type="button" className="wb-mono wb-link block w-full truncate text-left text-xs"
                                            onClick={event => {
                                                event.stopPropagation();
                                                onRowClick(m, event.currentTarget);
                                            }}>
                                            {m.query.slice(0, 100)}{m.query.length > 100 ? "…" : ""}
                                        </button>
                                    </td>
                                    <td className="wb-mono px-3 py-2.5 text-right text-xs">
                                        {hitRatio == null ? <abbr title="No shared block accesses recorded">N/A</abbr> : `${hitRatio.toFixed(1)}%`}
                                    </td>
                                    <td className="px-3 py-2.5 text-xs">
                                        {impactPercent == null ? <abbr title="No time recorded in the query sample">N/A</abbr> :
                                            <div className="flex items-center gap-2">
                                                <div className="wb-raised h-1.5 w-14 shrink-0 overflow-hidden rounded-full" aria-hidden="true">
                                                    <div className="h-full rounded-full bg-[var(--wb-accent)]" style={{width: `${impactPercent}%`}} />
                                                </div>
                                                <span className="wb-mono">{impactPercent.toFixed(1)}%</span>
                                            </div>}
                                    </td>
                                    <td className="wb-mono px-3 py-2.5 text-right text-xs">{m.calls.toLocaleString()}</td>
                                    <td className={`wb-mono whitespace-nowrap px-3 py-2.5 text-right text-xs ${m.mean_time > 500 ? "wb-caution font-semibold" : ""}`}>
                                        {m.mean_time.toFixed(1)} ms
                                    </td>
                                    <td className="wb-mono whitespace-nowrap px-3 py-2.5 text-right text-xs font-semibold">
                                        {Math.round(m.total_time).toLocaleString()} ms
                                    </td>
                                    <td className="wb-sticky sticky right-0 whitespace-nowrap border-l px-2 py-2 text-right">
                                        <button type="button" className={`wb-row-action ${tracking ? "wb-row-tracked" : ""}`} onClick={event => {
                                            event.stopPropagation();
                                            onTrack(m);
                                        }}>{tracking && <Check className="size-3.5" aria-hidden="true" />}{tracking ? "Tracking" : "Track query"}</button>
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
