"use client";

import { useState, useRef, useEffect } from "react";
import { useCartStore } from "@/store/cartStore";
import {
    Database,
    RefreshCw,
    AlertTriangle,
    Info,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Trash2,
    Eye,
    ShieldCheck,
    TrendingDown,
    HardDrive,
    ShoppingCart,
    Check,
    ArrowRight,
    Clock,
    HelpCircle
} from "lucide-react";
import { toast } from "sonner";

// ── InfoTip: hover popover for explaining terminology ──
function InfoTip({ text }: { text: string }) {
    const [show, setShow] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setShow(false);
        };
        if (show) document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [show]);

    return (
        <div className="relative inline-flex" ref={ref}>
            <button
                onClick={(e) => { e.stopPropagation(); setShow(!show); }}
                onMouseEnter={() => setShow(true)}
                onMouseLeave={() => setShow(false)}
                className="text-[var(--wb-faint)] hover:text-[var(--wb-accent-text)] transition-colors"
            >
                <HelpCircle className="w-3 h-3" />
            </button>
            {show && (
                <div className="absolute z-50 bottom-full left-1/2 -translate-x-1/2 mb-2 px-3 py-2 rounded-lg text-xs leading-relaxed max-w-[260px] w-max shadow-lg border bg-[var(--wb-surface)] border-[var(--wb-border)] text-[var(--wb-text)]">
                    {text}
                    <div className="absolute top-full left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-[var(--wb-surface)] border-r border-b border-[var(--wb-border)]" />
                </div>
            )}
        </div>
    );
}

interface ScoreBreakdown {
    scan_score: number;
    cost_score: number;
    size_score: number;
    constraint_bonus: number;
}

interface IndexScore {
    schema_name: string;
    table_name: string;
    index_name: string;
    usefulness_score: number;
    recommended_stage: "active" | "monitoring" | "ready_to_disable" | "ready_to_drop";
    idx_scan: number;
    scan_rate_per_day: number;
    size_bytes: number;
    size_pretty: string;
    total_writes: number;
    write_overhead_ratio: number;
    is_primary_key: boolean;
    is_unique: boolean;
    backs_constraint: boolean;
    constraint_type: string | null;
    score_breakdown: ScoreBreakdown;
    confidence_note: string | null;
}

interface AnalysisResult {
    success: boolean;
    stats_age_days: number;
    stats_reliable: boolean;
    total_indexes: number;
    summary: {
        drop_candidates: number;
        disable_candidates: number;
        monitoring: number;
        healthy: number;
        total_reclaimable_bytes: number;
        total_reclaimable_pretty: string;
    };
    indexes: IndexScore[];
}

interface DecommissionEntry {
    id: number;
    database_name: string;
    schema_name: string;
    table_name: string;
    index_name: string;
    stage: string;
    usefulness_score: number;
    idx_scan_at_start: number;
    idx_scan_latest: number;
    size_bytes: number;
    started_at: string;
    stage_changed_at: string;
    notes: string;
}

type ViewMode = "analysis" | "tracking";

export function UnusedIndexes() {
    const { addItem, isInCart } = useCartStore();

    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<AnalysisResult | null>(null);
    const [tracking, setTracking] = useState<DecommissionEntry[]>([]);
    const [loadingTracking, setLoadingTracking] = useState(false);
    const [expandedIndex, setExpandedIndex] = useState<string | null>(null);
    const [filter, setFilter] = useState<"all" | "drop" | "disable" | "monitoring" | "active">("all");
    const [showStructural, setShowStructural] = useState(false);
    const [viewMode, setViewMode] = useState<ViewMode>("analysis");

    const [cacheAge, setCacheAge] = useState<number | null>(null);

    const apiUrl = import.meta.env.VITE_API_URL || "";

    // Auto-load cached results on mount
    useEffect(() => {
        fetchCached();
    }, []);

    const fetchCached = async () => {
        try {
            const res = await fetch(`${apiUrl}/api/health/unused-indexes`);
            const data = await res.json();
            if (data.success) {
                setResult(data);
                setCacheAge(data._cache_age_seconds ?? null);
            }
        } catch {
            // Silently fail — user can manually scan
        }
    };

    const runAnalysis = async (refresh = true) => {
        setLoading(true);
        try {
            const res = await fetch(`${apiUrl}/api/health/unused-indexes?refresh=${refresh}`);
            const data = await res.json();
            if (data.success) {
                setResult(data);
                setCacheAge(data._cache_age_seconds ?? null);
                toast.success(`Analyzed ${data.total_indexes} indexes`);
            } else {
                toast.error(data.error || "Analysis failed");
            }
        } catch (e) {
            toast.error("Failed to analyze indexes");
        } finally {
            setLoading(false);
        }
    };

    const fetchTracking = async () => {
        setLoadingTracking(true);
        try {
            const res = await fetch(`${apiUrl}/api/health/decommission/tracking`);
            const data = await res.json();
            if (data.success) {
                setTracking(data.entries);
            }
        } catch (e) {
            toast.error("Failed to fetch tracking data");
        } finally {
            setLoadingTracking(false);
        }
    };

    const startMonitoring = async (indexes: IndexScore[]) => {
        try {
            const res = await fetch(`${apiUrl}/api/health/decommission/start`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    indexes: indexes.map((i) => ({
                        schema_name: i.schema_name,
                        table_name: i.table_name,
                        index_name: i.index_name,
                        usefulness_score: i.usefulness_score,
                        idx_scan: i.idx_scan,
                        size_bytes: i.size_bytes,
                        write_overhead_ratio: i.write_overhead_ratio,
                        scan_rate_per_day: i.scan_rate_per_day,
                        is_primary_key: i.is_primary_key,
                        backs_constraint: i.backs_constraint,
                        constraint_type: i.constraint_type,
                    })),
                    database_name: "current", // Will be resolved server-side
                }),
            });
            const data = await res.json();
            if (data.success) {
                toast.success(`Started monitoring ${data.tracked} indexes`);
                if (data.skipped_constraints > 0) {
                    toast.info(`Skipped ${data.skipped_constraints} constraint-backed indexes`);
                }
                fetchTracking();
            }
        } catch (e) {
            toast.error("Failed to start monitoring");
        }
    };

    const updateStage = async (id: number, newStage: string, notes: string = "") => {
        try {
            const res = await fetch(`${apiUrl}/api/health/decommission/update-stage`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ decommission_id: id, new_stage: newStage, notes }),
            });
            const data = await res.json();
            if (data.success) {
                toast.success(`Stage updated to ${newStage}`);
                fetchTracking();
            }
        } catch (e) {
            toast.error("Failed to update stage");
        }
    };

    const refreshSnapshots = async () => {
        try {
            const res = await fetch(`${apiUrl}/api/health/decommission/refresh`, { method: "POST" });
            const data = await res.json();
            if (data.success) {
                toast.success(`Updated ${data.updated} indexes, ${data.escalated} auto-escalated`);
                fetchTracking();
            }
        } catch (e) {
            toast.error("Failed to refresh snapshots");
        }
    };

    const addToCart = (idx: IndexScore) => {
        const sql = `DROP INDEX IF EXISTS ${idx.schema_name}.${idx.index_name};`;
        if (!isInCart(sql)) {
            addItem({
                id: `drop-${idx.index_name}`,
                type: "drop",
                sql,
                description: `Drop unused index ${idx.index_name} on ${idx.table_name} (${idx.size_pretty}, score: ${idx.usefulness_score}/100)`,
                table: `${idx.schema_name}.${idx.table_name}`,
                estimatedImprovement: 0,
                source: "health",
            });
            toast.success(`Added DROP ${idx.index_name} to cart`);
        }
    };

    const getScoreColor = (score: number) => {
        if (score >= 70) return "text-[var(--wb-positive)]";
        if (score >= 40) return "text-[var(--wb-muted)]";
        if (score >= 10) return "text-[var(--wb-heat)]";
        return "text-[var(--wb-negative)]";
    };

    const getScoreStroke = (score: number) => {
        if (score >= 70) return "stroke-[var(--wb-positive)]";
        if (score >= 40) return "stroke-[var(--wb-muted)]";
        if (score >= 10) return "stroke-[var(--wb-heat)]";
        return "stroke-[var(--wb-negative)]";
    };

    const getStageBadge = (stage: string) => {
        const styles: Record<string, string> = {
            active: "bg-[var(--wb-positive-weak)] text-[var(--wb-positive)] border-transparent",
            monitoring: "bg-[var(--wb-accent-weak)] text-[var(--wb-accent-text)] border-transparent",
            ready_to_disable: "bg-[var(--wb-heat-weak)] text-[var(--wb-heat)] border-transparent",
            ready_to_drop: "bg-[var(--wb-negative-weak)] text-[var(--wb-negative)] border-transparent",
            dropped: "bg-[var(--wb-raised)] text-[var(--wb-muted)] border-[var(--wb-border)]",
        };
        const labels: Record<string, string> = {
            active: "Active",
            monitoring: "Monitoring",
            ready_to_disable: "Ready to Disable",
            ready_to_drop: "Ready to Drop",
            dropped: "Dropped",
        };
        return (
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${styles[stage] || styles.active}`}>
                {labels[stage] || stage}
            </span>
        );
    };

    const getStageIcon = (stage: string) => {
        switch (stage) {
            case "active": return <CheckCircle2 className="w-4 h-4 text-[var(--wb-positive)]" />;
            case "monitoring": return <Eye className="w-4 h-4 text-[var(--wb-accent-text)]" />;
            case "ready_to_disable": return <AlertTriangle className="w-4 h-4 text-[var(--wb-heat)]" />;
            case "ready_to_drop": return <Trash2 className="w-4 h-4 text-[var(--wb-negative)]" />;
            default: return <Info className="w-4 h-4 text-[var(--wb-faint)]" />;
        }
    };

    const isStructural = (idx: IndexScore) => idx.is_primary_key || idx.is_unique || idx.backs_constraint;
    const structuralCount = result?.indexes.filter(isStructural).length || 0;

    const filteredIndexes = result?.indexes.filter((idx) => {
        // Hide structural (PK/unique/FK) indexes unless toggled on
        if (!showStructural && isStructural(idx)) return false;

        if (filter === "all") return true;
        if (filter === "drop") return idx.recommended_stage === "ready_to_drop";
        if (filter === "disable") return idx.recommended_stage === "ready_to_disable";
        if (filter === "monitoring") return idx.recommended_stage === "monitoring";
        if (filter === "active") return idx.recommended_stage === "active";
        return true;
    }) || [];

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-xl font-bold flex items-center gap-2 text-[var(--wb-text)]">
                        Unused Index Detection
                        <InfoTip text="Scores every index 0-100 based on scan frequency, write overhead, size, and constraint importance. Primary keys and unique indexes are always safe. Non-structural indexes below 40 are candidates for staged decommissioning." />
                    </h2>
                    <p className="text-sm flex items-center gap-2 text-[var(--wb-muted)]">
                        Cost-benefit scoring with staged decommissioning
                        {cacheAge != null && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--wb-raised)] text-[var(--wb-muted)]">
                                <Clock className="w-2.5 h-2.5" />
                                cached {cacheAge < 60 ? `${cacheAge}s` : cacheAge < 3600 ? `${Math.floor(cacheAge / 60)}m` : `${Math.floor(cacheAge / 3600)}h`} ago
                            </span>
                        )}
                    </p>
                </div>
            </div>

            {/* View Mode Toggle */}
            <div className="p-1 rounded-lg flex gap-1 bg-[var(--wb-raised)]">
                <button
                    onClick={() => setViewMode("analysis")}
                    className={`flex-1 py-1.5 text-xs font-bold rounded-md transition-all ${
                        viewMode === "analysis"
                            ? "bg-[var(--wb-surface)] text-[var(--wb-text)] shadow-sm"
                            : "text-[var(--wb-muted)] hover:text-[var(--wb-text)]"
                    }`}
                >
                    Index Analysis
                </button>
                <button
                    onClick={() => { setViewMode("tracking"); fetchTracking(); }}
                    className={`flex-1 py-1.5 text-xs font-bold rounded-md transition-all ${
                        viewMode === "tracking"
                            ? "bg-[var(--wb-surface)] text-[var(--wb-text)] shadow-sm"
                            : "text-[var(--wb-muted)] hover:text-[var(--wb-text)]"
                    }`}
                >
                    Decommission Tracker
                </button>
            </div>

            {/* ═══ ANALYSIS VIEW ═══ */}
            {viewMode === "analysis" && (
                <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
                    {/* Run Analysis Button */}
                    {!result ? (
                        <button
                            onClick={() => runAnalysis(false)}
                            disabled={loading}
                            className="wb-primary w-full py-2.5 rounded-lg text-sm font-medium flex items-center justify-center gap-2"
                        >
                            {loading ? (
                                <><RefreshCw className="w-4 h-4 animate-spin" /> Scoring indexes...</>
                            ) : (
                                <><Database className="w-4 h-4" /> Analyze All Indexes</>
                            )}
                        </button>
                    ) : (
                        <button
                            onClick={() => runAnalysis(true)}
                            disabled={loading}
                            className="w-full py-2 rounded-lg text-xs font-medium flex items-center justify-center gap-2 border border-[var(--wb-border)] text-[var(--wb-muted)] hover:bg-[var(--wb-raised)] hover:text-[var(--wb-text)]"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                            Fresh Scan
                        </button>
                    )}

                    {/* Stats Warning */}
                    {result && !result.stats_reliable && (
                        <div className="p-3 rounded-lg text-xs flex items-start gap-2 bg-[var(--wb-heat-weak)] text-[var(--wb-heat)]">
                            <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                            <span>
                                Statistics are only <strong>{result.stats_age_days} days</strong> old.
                                Scores may be unreliable. Wait for at least 7 days of data before making drop decisions.
                            </span>
                        </div>
                    )}

                    {/* Summary Cards */}
                    {result && (
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                            <div className="p-3 rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                                <div className="flex items-center gap-2 mb-1">
                                    <Trash2 className="w-3.5 h-3.5 text-[var(--wb-negative)]" />
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--wb-muted)]">
                                        Drop
                                    </span>
                                    <InfoTip text="Score 0-9. Index has zero scans, high write cost, and no constraint backing. Safe to drop after monitoring period." />
                                </div>
                                <div className="text-xl font-bold text-[var(--wb-negative)]">{result.summary.drop_candidates}</div>
                            </div>
                            <div className="p-3 rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                                <div className="flex items-center gap-2 mb-1">
                                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--wb-heat)]" />
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--wb-muted)]">
                                        Disable
                                    </span>
                                    <InfoTip text="Score 10-39. Very low usage relative to write overhead. Consider disabling and monitoring before dropping." />
                                </div>
                                <div className="text-xl font-bold text-[var(--wb-heat)]">{result.summary.disable_candidates}</div>
                            </div>
                            <div className="p-3 rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                                <div className="flex items-center gap-2 mb-1">
                                    <Eye className="w-3.5 h-3.5 text-[var(--wb-accent-text)]" />
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--wb-muted)]">
                                        Monitor
                                    </span>
                                    <InfoTip text="Score 40-69. Low but non-zero usage. Watch for 14+ days before deciding — may be used by batch jobs or reporting queries." />
                                </div>
                                <div className="text-xl font-bold text-[var(--wb-accent-text)]">{result.summary.monitoring}</div>
                            </div>
                            <div className="p-3 rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                                <div className="flex items-center gap-2 mb-1">
                                    <HardDrive className="w-3.5 h-3.5 text-[var(--wb-heat)]" />
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--wb-muted)]">
                                        Reclaimable
                                    </span>
                                    <InfoTip text="Total disk space used by indexes in Drop + Disable categories. This space is freed when you drop these indexes." />
                                </div>
                                <div className="text-xl font-bold text-[var(--wb-heat)]">{result.summary.total_reclaimable_pretty}</div>
                            </div>
                        </div>
                    )}

                    {/* Filter Pills */}
                    {result && result.indexes.length > 0 && (
                        <div className="flex items-center gap-2 flex-wrap">
                            {(["all", "drop", "disable", "monitoring", "active"] as const).map((f) => {
                                // Counts exclude structural indexes in non-active filters
                                const nonStructural = result.indexes.filter((i) => !isStructural(i));
                                const counts: Record<string, number> = {
                                    all: showStructural ? result.total_indexes : nonStructural.length,
                                    drop: result.summary.drop_candidates,
                                    disable: result.summary.disable_candidates,
                                    monitoring: result.summary.monitoring,
                                    active: showStructural ? result.summary.healthy : result.summary.healthy - structuralCount,
                                };
                                return (
                                    <button
                                        key={f}
                                        onClick={() => setFilter(f)}
                                        className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
                                            filter === f
                                                ? "bg-[var(--wb-accent-weak)] text-[var(--wb-accent-text)]"
                                                : "bg-[var(--wb-raised)] text-[var(--wb-muted)] hover:text-[var(--wb-text)]"
                                        }`}
                                    >
                                        {f === "all" ? "All" : f.charAt(0).toUpperCase() + f.slice(1)} ({counts[f]})
                                    </button>
                                );
                            })}

                            {/* Structural toggle */}
                            <div className="ml-auto flex items-center gap-2">
                                <button
                                    onClick={() => setShowStructural(!showStructural)}
                                    className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-all ${
                                        showStructural
                                            ? "bg-[var(--wb-accent-weak)] text-[var(--wb-accent-text)]"
                                            : "bg-[var(--wb-raised)] text-[var(--wb-faint)] hover:text-[var(--wb-text)]"
                                    }`}
                                >
                                    <ShieldCheck className="w-3 h-3" />
                                    {showStructural ? "Hide" : "Show"} PKs & Constraints ({structuralCount})
                                </button>
                                <InfoTip text="Primary keys, unique constraints, and FK-backing indexes always show 0 scans because Postgres uses them internally for constraint enforcement, which isn't tracked by idx_scan. They're hidden by default since they can never be dropped." />
                            </div>
                        </div>
                    )}

                    {/* Batch Actions */}
                    {result && (result.summary.drop_candidates > 0 || result.summary.disable_candidates > 0) && (
                        <div className="flex gap-2">
                            <button
                                onClick={() => {
                                    const candidates = result.indexes.filter(
                                        (i) => i.recommended_stage === "ready_to_drop" || i.recommended_stage === "ready_to_disable"
                                    );
                                    startMonitoring(candidates);
                                }}
                                className="flex-1 py-2 rounded-lg text-xs font-medium border flex items-center justify-center gap-2 border-[var(--wb-border)] text-[var(--wb-accent-text)] hover:bg-[var(--wb-accent-weak)]"
                            >
                                <Eye className="w-3.5 h-3.5" />
                                Start Monitoring All Candidates ({result.summary.drop_candidates + result.summary.disable_candidates})
                            </button>
                        </div>
                    )}

                    {/* Index List */}
                    {filteredIndexes.length > 0 && (
                        <div className="rounded-xl border overflow-hidden bg-[var(--wb-surface)] border-[var(--wb-border)]">
                            <div className="divide-y divide-[var(--wb-border)]">
                                {filteredIndexes.map((idx) => {
                                    const isExpanded = expandedIndex === idx.index_name;
                                    const dropSql = `DROP INDEX IF EXISTS ${idx.schema_name}.${idx.index_name};`;
                                    const inCart = isInCart(dropSql);

                                    return (
                                        <div key={idx.index_name} className="p-3">
                                            {/* Row Header */}
                                            <div
                                                className="flex items-center gap-3 cursor-pointer"
                                                onClick={() => setExpandedIndex(isExpanded ? null : idx.index_name)}
                                            >
                                                {/* Score Circle */}
                                                <div className="relative w-10 h-10 flex-shrink-0">
                                                    <svg className="w-10 h-10 -rotate-90" viewBox="0 0 36 36">
                                                        <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3"
                                                            className="stroke-[var(--wb-border)]" />
                                                        <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="3"
                                                            strokeDasharray={`${idx.usefulness_score} ${100 - idx.usefulness_score}`}
                                                            strokeLinecap="round"
                                                            className={getScoreStroke(idx.usefulness_score)} />
                                                    </svg>
                                                    <span className={`absolute inset-0 flex items-center justify-center text-[10px] font-bold ${getScoreColor(idx.usefulness_score)}`}>
                                                        {Math.round(idx.usefulness_score)}
                                                    </span>
                                                </div>

                                                {/* Index Info */}
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-sm font-medium truncate text-[var(--wb-text)]">
                                                            {idx.index_name}
                                                        </span>
                                                        {idx.constraint_type && (
                                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[var(--wb-raised)] text-[var(--wb-muted)] border border-[var(--wb-border)]">
                                                                {idx.constraint_type}
                                                            </span>
                                                        )}
                                                        {getStageBadge(idx.recommended_stage)}
                                                    </div>
                                                    <div className="text-xs mt-0.5 text-[var(--wb-muted)]">
                                                        {idx.schema_name}.{idx.table_name} &middot; {idx.size_pretty} &middot; {idx.scan_rate_per_day} scans/day
                                                    </div>
                                                </div>

                                                {/* Quick Actions */}
                                                <div className="flex items-center gap-1.5 flex-shrink-0">
                                                    {idx.recommended_stage !== "active" && !idx.is_primary_key && (
                                                        <button
                                                            onClick={(e) => { e.stopPropagation(); addToCart(idx); }}
                                                            disabled={inCart}
                                                            className={`p-1.5 rounded-md text-xs ${
                                                                inCart
                                                                    ? "bg-[var(--wb-positive-weak)] text-[var(--wb-positive)]"
                                                                    : "bg-[var(--wb-raised)] text-[var(--wb-muted)] hover:text-[var(--wb-text)]"
                                                            }`}
                                                            title={inCart ? "In cart" : "Add DROP to cart"}
                                                        >
                                                            {inCart ? <Check className="w-3.5 h-3.5" /> : <ShoppingCart className="w-3.5 h-3.5" />}
                                                        </button>
                                                    )}
                                                    {isExpanded ? (
                                                        <ChevronUp className="w-4 h-4 text-[var(--wb-faint)]" />
                                                    ) : (
                                                        <ChevronDown className="w-4 h-4 text-[var(--wb-faint)]" />
                                                    )}
                                                </div>
                                            </div>

                                            {/* Expanded Details */}
                                            {isExpanded && (
                                                <div className="mt-3 ml-[52px] space-y-3">
                                                    {/* Score Breakdown */}
                                                    <div className="p-3 rounded-lg bg-[var(--wb-raised)]">
                                                        <p className="text-[10px] font-bold uppercase tracking-wider mb-2 flex items-center gap-1.5 text-[var(--wb-muted)]">
                                                            Score Breakdown
                                                            <InfoTip text="Usefulness score (0-100) = Scan Rate + Cost-Benefit + Size + Constraint. Higher = more useful. Indexes scoring 70+ are healthy, 40-69 need monitoring, below 40 are candidates for removal." />
                                                        </p>
                                                        <div className="grid grid-cols-4 gap-2 text-xs">
                                                            <div>
                                                                <div className="flex items-center gap-1 text-[var(--wb-muted)]">
                                                                    Scan Rate
                                                                    <InfoTip text="How often this index is used for queries (0-40 pts). Based on idx_scan / days since stats reset. Logarithmic scale: 1 scan/day = 20pts, 10/day = 30pts, 100/day = 40pts. Note: PKs show 0 scans because constraint enforcement doesn't count as a scan." />
                                                                </div>
                                                                <div className="font-bold text-[var(--wb-text)]">
                                                                    {idx.score_breakdown.scan_score}/40
                                                                </div>
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-1 text-[var(--wb-muted)]">
                                                                    Cost-Benefit
                                                                    <InfoTip text="Is this index earning its keep? (0-30 pts). Compares index scans vs table writes (INSERT+UPDATE+DELETE). An index with 0 scans on a write-heavy table = pure overhead. On a read-only table = free to keep." />
                                                                </div>
                                                                <div className="font-bold text-[var(--wb-text)]">
                                                                    {idx.score_breakdown.cost_score}/30
                                                                </div>
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-1 text-[var(--wb-muted)]">
                                                                    Size
                                                                    <InfoTip text="Penalty based on index size (0-10 pts). Smaller unused indexes are less harmful (less cache pollution, less write overhead). <1MB = 10pts, 10MB = 8pts, 100MB = 5pts, >1GB = 0pts." />
                                                                </div>
                                                                <div className="font-bold text-[var(--wb-text)]">
                                                                    {idx.score_breakdown.size_score}/10
                                                                </div>
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-1 text-[var(--wb-muted)]">
                                                                    Constraint
                                                                    <InfoTip text="Bonus for structural indexes (+20 pts). Primary keys, unique constraints, and FK-backing indexes are required for data integrity — they should never be dropped even with 0 scans. These indexes are always locked to 'Active' status." />
                                                                </div>
                                                                <div className={`font-bold ${idx.score_breakdown.constraint_bonus > 0 ? "text-[var(--wb-accent-text)]" : "text-[var(--wb-text)]"}`}>
                                                                    +{idx.score_breakdown.constraint_bonus}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Metrics */}
                                                    <div className="p-3 rounded-lg bg-[var(--wb-raised)]">
                                                        <p className="text-[10px] font-bold uppercase tracking-wider mb-2 text-[var(--wb-muted)]">
                                                            Raw Metrics
                                                        </p>
                                                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                                                            <div>
                                                                <div className="flex items-center gap-1 text-[var(--wb-muted)]">
                                                                    Total Scans
                                                                    <InfoTip text="pg_stat_user_indexes.idx_scan — counts explicit Index Scan / Index Only Scan plan nodes. Does NOT count constraint enforcement (PK uniqueness checks, FK lookups), so 0 is normal for primary keys." />
                                                                </div>
                                                                <div className="font-mono text-[var(--wb-text)]">
                                                                    {idx.idx_scan.toLocaleString()}
                                                                </div>
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-1 text-[var(--wb-muted)]">
                                                                    Table Writes
                                                                    <InfoTip text="Total INSERT + UPDATE + DELETE on this table since stats reset. Every write must update every index on the table — more indexes = slower writes." />
                                                                </div>
                                                                <div className="font-mono text-[var(--wb-text)]">
                                                                    {idx.total_writes.toLocaleString()}
                                                                </div>
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-1 text-[var(--wb-muted)]">
                                                                    Read/Write Ratio
                                                                    <InfoTip text="idx_scan / total_writes. Values >1 mean the index is read more than written (good). Values near 0 mean the index costs writes but rarely helps reads (bad). -1 means no writes (index is free)." />
                                                                </div>
                                                                <div className="font-mono text-[var(--wb-text)]">
                                                                    {idx.write_overhead_ratio === -1 ? "No writes" : idx.write_overhead_ratio.toFixed(4)}
                                                                </div>
                                                            </div>
                                                            <div>
                                                                <div className="text-[var(--wb-muted)]">Index Size</div>
                                                                <div className="font-mono text-[var(--wb-text)]">
                                                                    {idx.size_pretty}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {idx.confidence_note && (
                                                        <div className="p-2 rounded-lg text-xs flex items-start gap-2 bg-[var(--wb-heat-weak)] text-[var(--wb-heat)]">
                                                            <Clock className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                                                            {idx.confidence_note}
                                                        </div>
                                                    )}

                                                    {/* Actions */}
                                                    {idx.recommended_stage !== "active" && !idx.is_primary_key && (
                                                        <div className="flex gap-2">
                                                            <button
                                                                onClick={() => startMonitoring([idx])}
                                                                className="flex-1 py-1.5 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 border-[var(--wb-border)] text-[var(--wb-accent-text)] hover:bg-[var(--wb-accent-weak)]"
                                                            >
                                                                <Eye className="w-3.5 h-3.5" /> Start Monitoring
                                                            </button>
                                                            <button
                                                                onClick={() => addToCart(idx)}
                                                                disabled={inCart}
                                                                className={`flex-1 py-1.5 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 ${
                                                                    inCart
                                                                        ? "border-[var(--wb-border)] text-[var(--wb-positive)]"
                                                                        : "border-[var(--wb-border)] text-[var(--wb-negative)] hover:bg-[var(--wb-negative-weak)]"
                                                                }`}
                                                            >
                                                                {inCart ? <><Check className="w-3.5 h-3.5" /> In Cart</> : <><Trash2 className="w-3.5 h-3.5" /> Add DROP to Cart</>}
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Empty State */}
                    {!result && !loading && (
                        <div className="p-12 text-center rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                            <TrendingDown className="w-12 h-12 mx-auto mb-4 text-[var(--wb-faint)]" />
                            <h3 className="text-lg font-medium mb-1 text-[var(--wb-text)]">
                                Index Intelligence
                            </h3>
                            <p className="mb-1 text-sm text-[var(--wb-muted)]">
                                Score every index by cost-benefit ratio, scan rate, and write overhead.
                            </p>
                            <p className="text-xs text-[var(--wb-muted)]">
                                Identifies drop candidates, flags seasonal indexes, and prevents unsafe drops.
                            </p>
                        </div>
                    )}
                </div>
            )}

            {/* ═══ DECOMMISSION TRACKER VIEW ═══ */}
            {viewMode === "tracking" && (
                <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-300">
                    {/* Refresh Button */}
                    <div className="flex gap-2">
                        <button
                            onClick={fetchTracking}
                            disabled={loadingTracking}
                            className="flex-1 py-2 rounded-lg text-sm font-medium border flex items-center justify-center gap-2 border-[var(--wb-border)] text-[var(--wb-muted)] hover:bg-[var(--wb-raised)] hover:text-[var(--wb-text)]"
                        >
                            <RefreshCw className={`w-4 h-4 ${loadingTracking ? "animate-spin" : ""}`} /> Refresh
                        </button>
                        <button
                            onClick={refreshSnapshots}
                            className="flex-1 py-2 rounded-lg text-sm font-medium border flex items-center justify-center gap-2 border-[var(--wb-border)] text-[var(--wb-accent-text)] hover:bg-[var(--wb-accent-weak)]"
                        >
                            <Database className="w-4 h-4" /> Take Snapshot
                        </button>
                    </div>

                    {/* Workflow Explainer */}
                    <div className="p-3 rounded-lg text-xs space-y-2 bg-[var(--wb-accent-weak)] text-[var(--wb-text)]">
                        <div>
                            <strong>How decommissioning works:</strong>
                        </div>
                        <div className="flex items-center gap-1 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded bg-[var(--wb-surface)] text-[var(--wb-accent-text)] font-bold">Monitoring</span>
                            <ArrowRight className="w-3 h-3" />
                            <span className="px-1.5 py-0.5 rounded bg-[var(--wb-surface)] text-[var(--wb-heat)] font-bold">Ready to Disable</span>
                            <ArrowRight className="w-3 h-3" />
                            <span className="px-1.5 py-0.5 rounded bg-[var(--wb-surface)] text-[var(--wb-negative)] font-bold">Ready to Drop</span>
                            <ArrowRight className="w-3 h-3" />
                            <span className="px-1.5 py-0.5 rounded bg-[var(--wb-surface)] text-[var(--wb-muted)] font-bold">Dropped</span>
                        </div>
                        <div className="text-[var(--wb-muted)]">
                            Auto-escalation: after 14 days with 0 new scans, indexes move to the next stage.
                            If an index gains 10+ scans during monitoring, it de-escalates back to Active (false alarm).
                            Take snapshots regularly to track scan trends.
                        </div>
                    </div>

                    {/* Tracked Indexes */}
                    {tracking.length > 0 ? (
                        <div className="rounded-xl border overflow-hidden bg-[var(--wb-surface)] border-[var(--wb-border)]">
                            <div className="divide-y divide-[var(--wb-border)]">
                                {tracking.map((entry) => (
                                    <div key={entry.id} className="p-3">
                                        <div className="flex items-center gap-3">
                                            {getStageIcon(entry.stage)}
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-sm font-medium truncate text-[var(--wb-text)]">
                                                        {entry.index_name}
                                                    </span>
                                                    {getStageBadge(entry.stage)}
                                                </div>
                                                <div className="text-xs mt-0.5 text-[var(--wb-muted)]">
                                                    {entry.schema_name}.{entry.table_name} &middot;
                                                    Score: {entry.usefulness_score} &middot;
                                                    Scans at start: {entry.idx_scan_at_start}
                                                    {entry.notes && ` &middot; ${entry.notes}`}
                                                </div>
                                            </div>

                                            {/* Stage progression buttons */}
                                            <div className="flex items-center gap-1.5 flex-shrink-0">
                                                {entry.stage === "monitoring" && (
                                                    <button
                                                        onClick={() => updateStage(entry.id, "ready_to_disable", "Manually escalated")}
                                                        className="px-2 py-1 rounded text-[10px] font-bold bg-[var(--wb-heat-weak)] text-[var(--wb-heat)] hover:opacity-80"
                                                    >
                                                        Escalate
                                                    </button>
                                                )}
                                                {entry.stage === "ready_to_disable" && (
                                                    <button
                                                        onClick={() => updateStage(entry.id, "ready_to_drop", "Confirmed safe to drop")}
                                                        className="px-2 py-1 rounded text-[10px] font-bold bg-[var(--wb-negative-weak)] text-[var(--wb-negative)] hover:opacity-80"
                                                    >
                                                        Ready to Drop
                                                    </button>
                                                )}
                                                {entry.stage === "ready_to_drop" && (
                                                    <button
                                                        onClick={() => {
                                                            const sql = `DROP INDEX IF EXISTS ${entry.schema_name}.${entry.index_name};`;
                                                            if (!isInCart(sql)) {
                                                                addItem({
                                                                    id: `drop-${entry.index_name}`,
                                                                    type: "drop",
                                                                    sql,
                                                                    description: `Drop decommissioned index ${entry.index_name}`,
                                                                    table: `${entry.schema_name}.${entry.table_name}`,
                                                                    estimatedImprovement: 0,
                                                                    source: "health",
                                                                });
                                                                toast.success("Added to cart");
                                                            }
                                                        }}
                                                        className="px-2 py-1 rounded text-[10px] font-bold bg-[var(--wb-negative-weak)] text-[var(--wb-negative)] hover:opacity-80"
                                                    >
                                                        <ShoppingCart className="w-3 h-3 inline mr-1" />
                                                        Add DROP to Cart
                                                    </button>
                                                )}
                                                {/* De-escalate back to active */}
                                                {entry.stage !== "active" && entry.stage !== "dropped" && (
                                                    <button
                                                        onClick={() => updateStage(entry.id, "active", "Manually marked as active")}
                                                        className="px-2 py-1 rounded text-[10px] font-bold bg-[var(--wb-raised)] text-[var(--wb-muted)] hover:text-[var(--wb-text)]"
                                                    >
                                                        Keep
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="p-12 text-center rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                            <Eye className="w-12 h-12 mx-auto mb-4 text-[var(--wb-faint)]" />
                            <h3 className="text-lg font-medium mb-1 text-[var(--wb-text)]">
                                No Indexes Being Tracked
                            </h3>
                            <p className="text-[var(--wb-muted)]">
                                Run an analysis first, then start monitoring candidates.
                            </p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
