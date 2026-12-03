"use client";

import { useAppStore } from "@/store/appStore";
import { Database, Search, ArrowUpDown } from "lucide-react";
import { useState } from "react";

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
    const { theme } = useAppStore();
    const isDark = theme === "dark";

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
            <div className={`rounded-xl border p-12 text-center ${isDark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"
                }`}>
                <Database className={`w-12 h-12 mx-auto mb-4 ${isDark ? "text-slate-600" : "text-slate-300"}`} />
                <p className={isDark ? "text-slate-400" : "text-slate-500"}>
                    Connect to a database to view query metrics
                </p>
            </div>
        );
    }

    if (loading && metrics.length === 0) {
        return (
            <div className={`rounded-xl border p-12 ${isDark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"
                }`}>
                <div className="flex items-center justify-center gap-3">
                    <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                    <span className={isDark ? "text-slate-400" : "text-slate-500"}>Loading metrics...</span>
                </div>
            </div>
        );
    }

    if (metrics.length === 0) {
        return (
            <div className={`rounded-xl border p-12 text-center ${isDark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"
                }`}>
                <Search className={`w-12 h-12 mx-auto mb-4 ${isDark ? "text-slate-600" : "text-slate-300"}`} />
                <p className={isDark ? "text-slate-400" : "text-slate-500"}>
                    No queries found matching your filters
                </p>
            </div>
        );
    }

    const renderSortHeader = (field: SortField, label: string) => (
        <th scope="col"
            aria-sort={sortField === field ? (sortDir === "desc" ? "descending" : "ascending") : undefined}
            className="px-4 py-3 text-right">
            <button type="button" onClick={() => handleSort(field)}
                className={`inline-flex items-center gap-1 rounded focus-visible:outline focus-visible:outline-2 ${sortField === field
                    ? isDark ? "text-blue-400" : "text-blue-700"
                    : ""}`}>
                {label}
                <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
            </button>
        </th>
    );

    return (
        <div className={`rounded-xl border overflow-hidden ${isDark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"
            }`}>
            <div className="max-h-[65vh] overflow-auto">
                <table className="w-full text-sm">
                    <thead className={isDark ? "bg-slate-900" : "bg-slate-50"}>
                        <tr className={`text-[10px] uppercase tracking-widest font-bold ${isDark ? "text-slate-500 border-b border-slate-700" : "text-slate-400 border-b border-slate-100"
                            }`}>
                            <th className="px-6 py-4 text-left">Query Source</th>
                            <th className="px-6 py-4 text-right whitespace-nowrap">Cache hit</th>
                            <th className="px-6 py-4 text-left w-48">Share of sampled query time</th>
                            {renderSortHeader("calls", "Calls")}
                            {renderSortHeader("mean_time", "Mean execution time")}
                            {renderSortHeader("total_time", "Total time")}
                            <th className={`sticky right-0 z-10 whitespace-nowrap border-l px-3 py-4 text-right ${isDark
                                ? "border-slate-700 bg-slate-900" : "border-slate-200 bg-slate-50"}`}>Tracking</th>
                        </tr>
                    </thead>
                    <tbody className={`divide-y ${isDark ? "divide-slate-700/50" : "divide-slate-100"}`}>
                        {sortedMetrics.map((m, idx) => {
                            const impactPercent = totalDbTime > 0 ? (m.total_time / totalDbTime) * 100 : null;
                            const hits = m.shared_blks_hit ?? 0;
                            const accesses = hits + (m.shared_blks_read ?? 0);
                            const hitRatio = accesses > 0 ? hits / accesses * 100 : null;

                            return (
                                <tr
                                    key={`${m.queryid}-${idx}`}
                                    onClick={() => onRowClick(m)}
                                    className={`group cursor-pointer transition-all duration-150 ${isDark
                                        ? "hover:bg-slate-700/50"
                                        : "hover:bg-blue-50/40"
                                        }`}
                                >
                                    <td className="px-6 py-5">
                                        <button type="button"
                                            className={`max-w-lg truncate text-left font-mono text-[11px] hover:underline ${isDark ? "text-slate-200" : "text-slate-800"}`}
                                            onClick={event => {
                                                event.stopPropagation();
                                                onRowClick(m, event.currentTarget);
                                            }}
                                        >
                                            {m.query.slice(0, 100)}{m.query.length > 100 ? "…" : ""}
                                        </button>
                                    </td>
                                    <td className="px-6 py-5 text-right tabular-nums text-xs">
                                        {hitRatio == null ? <abbr title="No shared block accesses recorded">N/A</abbr> : `${hitRatio.toFixed(1)}%`}
                                    </td>
                                    <td className="px-6 py-5 tabular-nums text-xs">
                                        {impactPercent == null ? <abbr title="No time recorded in the query sample">N/A</abbr> : `${impactPercent.toFixed(1)}%`}
                                    </td>
                                    <td className={`px-6 py-5 text-right tabular-nums text-xs ${isDark ? "text-slate-300" : "text-slate-600"
                                        }`}>
                                        {m.calls.toLocaleString()}
                                    </td>
                                    <td className={`px-6 py-5 text-right tabular-nums text-xs ${m.mean_time > 500
                                        ? "text-red-500 font-bold"
                                        : isDark ? "text-slate-300" : "text-slate-600"
                                        }`}>
                                        {m.mean_time.toFixed(1)}ms
                                    </td>
                                    <td className={`px-6 py-5 text-right tabular-nums text-xs font-semibold ${isDark ? "text-slate-200" : "text-slate-900"
                                        }`}>
                                        {m.total_time.toFixed(0).toLocaleString()}ms
                                    </td>
                                    <td className={`sticky right-0 whitespace-nowrap border-l px-3 py-5 text-right ${isDark
                                        ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white"}`}>
                                        <button type="button" className="font-medium text-blue-700 underline dark:text-blue-300" onClick={event => {
                                            event.stopPropagation();
                                            onTrack(m);
                                        }}>{trackedKeys.has(trackingKey(m)) ? "Tracking" : "Track query"}</button>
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
