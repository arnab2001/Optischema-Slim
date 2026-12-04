"use client";

import { ChevronRight, ChevronDown, Database, Activity, GitCommit, Layers, AlertTriangle } from "lucide-react";
import { useState } from "react";

interface PlanNodeProps {
    node: any;
    depth?: number;
    totalCost?: number;
}

// ── Bottleneck Detection ─────────────────────────────────────────────────────

interface Badge {
    label: string;
    color: string; // tailwind bg class
    textColor: string;
}

function detectBadges(node: any, rows: number): Badge[] {
    const badges: Badge[] = [];
    const type: string = node["Node Type"] || "";

    // Seq Scan on a table with many rows → missing index
    if (type === "Seq Scan" && rows > 500) {
        badges.push({ label: "Missing Index", color: "bg-[var(--wb-negative-weak)]", textColor: "text-[var(--wb-negative)]" });
    }

    // Nested Loop with high row count → consider hash join
    if (type === "Nested Loop" && rows > 5000) {
        badges.push({ label: "Consider Hash Join", color: "bg-[var(--wb-heat-weak)]", textColor: "text-[var(--wb-heat)]" });
    }

    // Sort node without an index → missing sort index
    if (type === "Sort" && !node["Index Name"]) {
        badges.push({ label: "Missing Sort Index", color: "bg-[var(--wb-heat-weak)]", textColor: "text-[var(--wb-heat)]" });
    }

    // High rows removed by filter → poor selectivity
    const rowsRemoved = node["Rows Removed by Filter"] || 0;
    if (rowsRemoved > 0 && rows > 0 && rowsRemoved > rows * 5) {
        badges.push({ label: "Poor Selectivity", color: "bg-[var(--wb-heat-weak)]", textColor: "text-[var(--wb-heat)]" });
    }

    return badges;
}

// ── Heat Map Color Logic ─────────────────────────────────────────────────────

// Share of the plan's cost: faint when negligible, amber heat as it grows, red when one node owns most of it.
function getHeatColor(costPercent: number): { bar: string; text: string } {
    if (costPercent >= 60) return { bar: "bg-[var(--wb-negative)]", text: "text-[var(--wb-negative)]" };
    if (costPercent >= 30) return { bar: "bg-[var(--wb-heat-bar)]", text: "text-[var(--wb-heat)]" };
    if (costPercent >= 10) return { bar: "bg-[var(--wb-heat-bar)] opacity-50", text: "text-[color-mix(in_srgb,var(--wb-heat)_65%,var(--wb-muted))]" };
    return { bar: "bg-[var(--wb-faint)]", text: "text-[var(--wb-faint)]" };
}

// ── Main Component ───────────────────────────────────────────────────────────

export function PlanNode({ node, depth = 0, totalCost }: PlanNodeProps) {
    const [expanded, setExpanded] = useState(true);
    const [showTooltip, setShowTooltip] = useState(false);

    const hasChildren = node.Plans && node.Plans.length > 0;
    const cost = node["Total Cost"];
    const rows = node["Plan Rows"];
    const actualRows = node["Actual Rows"];
    const type = node["Node Type"];

    const effectiveTotalCost = depth === 0 ? cost : totalCost || cost;
    const costPercent = effectiveTotalCost > 0 ? (cost / effectiveTotalCost) * 100 : 0;

    const heat = getHeatColor(costPercent);
    const badges = detectBadges(node, rows);

    const getNodeIcon = (type: string) => {
        if (type.includes("Scan") || type.includes("Index")) return Database;
        if (type.includes("Join")) return GitCommit;
        if (type.includes("Sort") || type.includes("Aggregate") || type.includes("Group")) return Activity;
        return Layers;
    };

    const getNodeColorClass = (type: string) => {
        if (type.includes("Scan") || type.includes("Index")) return "bg-[var(--wb-accent)]";
        if (type.includes("Join")) return "bg-[var(--wb-heat-bar)]";
        if (type.includes("Sort") || type.includes("Aggregate") || type.includes("Group")) return "bg-[var(--wb-muted)]";
        return "bg-[var(--wb-faint)]";
    };

    const getNodeTextColorClass = (type: string) => {
        if (type.includes("Scan") || type.includes("Index")) return "text-[var(--wb-accent-text)]";
        if (type.includes("Join")) return "text-[var(--wb-heat)]";
        if (type.includes("Sort") || type.includes("Aggregate") || type.includes("Group")) return "text-[var(--wb-text)]";
        return "text-[var(--wb-muted)]";
    };

    const Icon = getNodeIcon(type);
    const accentColor = getNodeColorClass(type);
    const textColor = getNodeTextColorClass(type);

    // ── Tooltip data ─────────────────────────────────────────────────────────
    const sharedHit = node["Shared Hit Blocks"];
    const sharedRead = node["Shared Read Blocks"];
    const localHit = node["Local Hit Blocks"];
    const filterCond = node["Filter"];
    const rowsRemovedByFilter = node["Rows Removed by Filter"];
    const startupCost = node["Startup Cost"];

    return (
        <div className="font-mono text-[11px]">
            <div
                className="group relative flex items-start gap-3 py-1 px-2 transition-all cursor-pointer hover:bg-[var(--wb-raised)]"
                style={{ marginLeft: `${depth * 16}px` }}
                onClick={(e) => {
                    e.stopPropagation();
                    setExpanded(!expanded);
                }}
                onMouseEnter={() => setShowTooltip(true)}
                onMouseLeave={() => setShowTooltip(false)}
            >
                {/* Visual Cue - Vertical Bar */}
                <div className={`absolute left-0 top-0 bottom-0 w-0.5 opacity-40 group-hover:opacity-100 transition-opacity ${accentColor}`} />

                <button className={`mt-1 p-0.5 rounded hover:bg-[var(--wb-sunken)] transition-colors ${hasChildren ? "opacity-100" : "opacity-0"}`}>
                    {expanded ? <ChevronDown className="w-3 h-3 text-[var(--wb-faint)]" /> : <ChevronRight className="w-3 h-3 text-[var(--wb-faint)]" />}
                </button>

                <Icon className={`w-3.5 h-3.5 mt-1 flex-shrink-0 ${textColor}`} />

                <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-2 truncate">
                            <span className={`font-bold ${textColor}`}>
                                {type}
                            </span>
                            {node["Relation Name"] && (
                                <span className="text-[var(--wb-muted)] italic truncate">
                                    on {node["Relation Name"]}
                                </span>
                            )}
                            {/* Bottleneck Badges */}
                            {badges.map((badge, i) => (
                                <span
                                    key={i}
                                    className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${badge.color} ${badge.textColor} flex items-center gap-0.5`}
                                >
                                    <AlertTriangle className="w-2.5 h-2.5" />
                                    {badge.label}
                                </span>
                            ))}
                        </div>

                        {/* Cost & Rows - Heat Map */}
                        <div className="flex items-center gap-6 flex-shrink-0">
                            <div className="flex flex-col items-end">
                                <span className={`font-bold ${heat.text}`}>
                                    {costPercent.toFixed(1)}%
                                </span>
                                <div className="w-20 h-1 bg-[var(--wb-sunken)] rounded-full mt-1 overflow-hidden">
                                    <div
                                        className={`h-full ${heat.bar}`}
                                        style={{ width: `${Math.min(costPercent, 100)}%` }}
                                    />
                                </div>
                            </div>
                            <div className="w-16 text-right text-[var(--wb-muted)] font-bold">
                                {rows > 1000 ? `${(rows / 1000).toFixed(1)}k` : rows} <span className="text-[9px] opacity-50">rows</span>
                            </div>
                        </div>
                    </div>

                    {/* Filter condition */}
                    {node["Filter"] && (
                        <div className="mt-1 py-0.5 px-1.5 rounded bg-[var(--wb-sunken)] text-[10px] text-[var(--wb-muted)] border border-[var(--wb-border)] inline-block">
                            <span className="text-[var(--wb-negative)] font-bold mr-1">FILTER:</span>
                            {node["Filter"]}
                        </div>
                    )}
                    {node["Index Name"] && (
                        <div className="mt-1 py-0.5 px-1.5 rounded bg-[var(--wb-accent-weak)] text-[10px] text-[var(--wb-accent-text)] border border-transparent inline-block">
                            <span className="font-bold mr-1">INDEX:</span>
                            {node["Index Name"]}
                        </div>
                    )}
                </div>

                {/* Tooltip on hover */}
                {showTooltip && (
                    <div
                        className="absolute left-full top-0 ml-2 z-50 w-64 p-3 rounded-lg border bg-[var(--wb-surface)] border-[var(--wb-border)] text-[var(--wb-text)] shadow-[var(--wb-shadow-pop)] text-[10px] space-y-1.5"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="font-bold text-[var(--wb-text)] text-[11px] mb-2">{type}</div>

                        <div className="flex justify-between">
                            <span className="text-[var(--wb-muted)]">Cost</span>
                            <span className="text-[var(--wb-text)]">{startupCost?.toFixed(1)}..{cost?.toFixed(1)}</span>
                        </div>

                        <div className="flex justify-between">
                            <span className="text-[var(--wb-muted)]">Est. Rows</span>
                            <span className="text-[var(--wb-text)]">{rows?.toLocaleString()}</span>
                        </div>

                        {actualRows != null && (
                            <div className="flex justify-between">
                                <span className="text-[var(--wb-muted)]">Actual Rows</span>
                                <span className={actualRows > rows * 5 ? "text-[var(--wb-negative)] font-bold" : "text-[var(--wb-text)]"}>
                                    {actualRows.toLocaleString()}
                                    {rows > 0 && actualRows !== rows && (
                                        <span className="text-[var(--wb-faint)] ml-1">
                                            ({((actualRows / rows) * 100).toFixed(0)}%)
                                        </span>
                                    )}
                                </span>
                            </div>
                        )}

                        {rowsRemovedByFilter != null && rowsRemovedByFilter > 0 && (
                            <div className="flex justify-between">
                                <span className="text-[var(--wb-muted)]">Rows Removed</span>
                                <span className="text-[var(--wb-heat)]">{rowsRemovedByFilter.toLocaleString()}</span>
                            </div>
                        )}

                        {(sharedHit != null || sharedRead != null) && (
                            <div className="flex justify-between">
                                <span className="text-[var(--wb-muted)]">Buffers</span>
                                <span className="text-[var(--wb-text)]">
                                    {sharedHit || 0} hit / {sharedRead || 0} read
                                </span>
                            </div>
                        )}

                        {localHit != null && (
                            <div className="flex justify-between">
                                <span className="text-[var(--wb-muted)]">Local Buffers</span>
                                <span className="text-[var(--wb-text)]">{localHit} hit</span>
                            </div>
                        )}

                        {filterCond && (
                            <div className="pt-1.5 mt-1.5 border-t border-[var(--wb-border)]">
                                <span className="text-[var(--wb-muted)] block mb-0.5">Filter</span>
                                <code className="text-[var(--wb-text)] break-all">{filterCond}</code>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {hasChildren && expanded && (
                <div className="relative">
                    {/* Connection line */}
                    <div className="absolute left-[7px] top-0 bottom-0 w-px bg-[var(--wb-border)]" style={{ transform: `translateX(${depth * 16}px)` }} />
                    <div className="space-y-0.5">
                        {node.Plans.map((child: any, i: number) => (
                            <PlanNode
                                key={i}
                                node={child}
                                depth={depth + 1}
                                totalCost={effectiveTotalCost}
                            />
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
