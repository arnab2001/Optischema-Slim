"use client";

import { useState, useEffect } from "react";
import {
    Database,
    RefreshCw,
    AlertTriangle,
    Info,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Package,
    FileWarning,
    Sparkles,
    Clock,
    Zap,
    Shield,
    TrendingUp
} from "lucide-react";
import { toast } from "sonner";

interface SchemaIssue {
    severity: "P0" | "P1" | "P2";
    type: string;
    table: string;
    message: string;
    impact: string;
    recommendation: string;
    metadata: Record<string, any>;
}

interface SchemaHealthResult {
    success: boolean;
    summary: {
        total_tables: number;
        tables_with_issues: number;
        p0_count: number;
        p1_count: number;
        p2_count: number;
        skipped_tables?: number;
    };
    issues: SchemaIssue[];
    skipped?: { table: string; reason: string }[];
    error?: string;
    _cached?: boolean;
    _cache_age_seconds?: number;
}

interface AIPriority {
    priority: number;
    title: string;
    description: string;
    impact: "high" | "medium" | "low";
    effort: "quick" | "moderate" | "significant";
}

interface AISummaryData {
    overall_grade: string;
    one_liner: string;
    priorities: AIPriority[];
    quick_wins: string[];
    risks: string[];
}

interface AISummaryResult {
    success: boolean;
    summary?: AISummaryData;
    error?: string;
    _cached?: boolean;
    _cache_age_seconds?: number;
}

export function SchemaHealth() {
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<SchemaHealthResult | null>(null);
    const [expandedIssues, setExpandedIssues] = useState<Set<number>>(new Set());

    const [aiLoading, setAiLoading] = useState(false);
    const [aiSummary, setAiSummary] = useState<AISummaryResult | null>(null);
    const [aiExpanded, setAiExpanded] = useState(true);

    const apiUrl = import.meta.env.VITE_API_URL || "";

    // Auto-load cached schema results on mount (AI summary loaded only after schema data exists)
    useEffect(() => {
        fetchCached();
    }, []);

    const fetchCached = async () => {
        try {
            const res = await fetch(`${apiUrl}/api/health/schema`);
            const data = await res.json();
            if (data.success) {
                setResult(data);
                // Only try loading cached AI summary if schema data exists
                fetchAiSummary(false);
            }
        } catch {
            // Silently fail — user can manually scan
        }
    };

    const runAnalysis = async (refresh = true) => {
        setLoading(true);
        try {
            const res = await fetch(`${apiUrl}/api/health/schema?refresh=${refresh}`);
            const data = await res.json();
            if (data.success) {
                setResult(data);
                toast.success("Schema analysis complete");
            } else {
                toast.error(data.error || "Schema analysis failed");
            }
        } catch (e) {
            toast.error("Failed to analyze schema");
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    const fetchAiSummary = async (refresh = false) => {
        setAiLoading(true);
        try {
            const res = await fetch(`${apiUrl}/api/health/schema/ai-summary?refresh=${refresh}`);
            const data = await res.json();
            if (data.success && data.summary && data.summary.overall_grade) {
                // Normalize LLM output — ensure arrays always exist
                data.summary.priorities = Array.isArray(data.summary.priorities) ? data.summary.priorities : [];
                data.summary.quick_wins = Array.isArray(data.summary.quick_wins) ? data.summary.quick_wins : [];
                data.summary.risks = Array.isArray(data.summary.risks) ? data.summary.risks : [];
                data.summary.one_liner = data.summary.one_liner || "";
                setAiSummary(data);
            } else if (data.success && data.summary && !data.summary.overall_grade) {
                // Stale/malformed cache entry — ignore it, user can regenerate
                console.warn("AI summary missing expected structure, ignoring cached result");
            }
        } catch {
            // Silently fail
        } finally {
            setAiLoading(false);
        }
    };

    const toggleIssue = (index: number) => {
        const newExpanded = new Set(expandedIssues);
        if (newExpanded.has(index)) {
            newExpanded.delete(index);
        } else {
            newExpanded.add(index);
        }
        setExpandedIssues(newExpanded);
    };

    const getSeverityColor = (severity: string) => {
        switch (severity) {
            case "P0": return "text-[var(--wb-negative)] bg-[var(--wb-negative-weak)] border-transparent";
            case "P1": return "text-[var(--wb-heat)] bg-[var(--wb-heat-weak)] border-transparent";
            case "P2": return "text-[var(--wb-heat)] bg-[var(--wb-raised)] border-[var(--wb-border)]";
            default: return "text-[var(--wb-muted)] bg-[var(--wb-raised)] border-[var(--wb-border)]";
        }
    };

    const getSeverityIcon = (severity: string) => {
        switch (severity) {
            case "P0": return <AlertTriangle className="w-4 h-4" />;
            case "P1": return <FileWarning className="w-4 h-4" />;
            case "P2": return <Info className="w-4 h-4" />;
            default: return <Info className="w-4 h-4" />;
        }
    };

    const getTypeLabel = (type: string) => {
        return type.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    };

    const getGradeColor = (grade: string) => {
        switch (grade) {
            case "A": return "text-[var(--wb-positive)] bg-[var(--wb-positive-weak)] border-transparent";
            case "B": return "text-[var(--wb-accent-text)] bg-[var(--wb-accent-weak)] border-transparent";
            case "C": return "text-[var(--wb-heat)] bg-[var(--wb-raised)] border-[var(--wb-border)]";
            case "D": return "text-[var(--wb-heat)] bg-[var(--wb-heat-weak)] border-transparent";
            case "F": return "text-[var(--wb-negative)] bg-[var(--wb-negative-weak)] border-transparent";
            default: return "text-[var(--wb-muted)] bg-[var(--wb-raised)] border-[var(--wb-border)]";
        }
    };

    const getImpactColor = (impact: string) => {
        switch (impact) {
            case "high": return "text-[var(--wb-negative)] bg-[var(--wb-negative-weak)]";
            case "medium": return "text-[var(--wb-heat)] bg-[var(--wb-heat-weak)]";
            case "low": return "text-[var(--wb-muted)] bg-[var(--wb-raised)]";
            default: return "text-[var(--wb-faint)] bg-[var(--wb-raised)]";
        }
    };

    const getEffortLabel = (effort: string) => {
        switch (effort) {
            case "quick": return { label: "Quick", color: "text-[var(--wb-muted)]" };
            case "moderate": return { label: "Moderate", color: "text-[var(--wb-muted)]" };
            case "significant": return { label: "Significant", color: "text-[var(--wb-heat)]" };
            default: return { label: effort, color: "text-[var(--wb-faint)]" };
        }
    };

    const formatCacheAge = (seconds: number) => {
        if (seconds < 60) return `${seconds}s ago`;
        if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
        return `${Math.floor(seconds / 3600)}h ago`;
    };

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-xl font-bold text-[var(--wb-text)]">
                        Schema Health
                    </h2>
                    <p className="text-sm flex items-center gap-2 text-[var(--wb-muted)]">
                        Detect schema design issues that impact performance
                        {result?._cached && result._cache_age_seconds != null && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--wb-raised)] text-[var(--wb-muted)]">
                                <Clock className="w-2.5 h-2.5" />
                                cached {formatCacheAge(result._cache_age_seconds)}
                            </span>
                        )}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    {result && (
                        <button
                            onClick={() => runAnalysis(true)}
                            disabled={loading}
                            className="px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 border border-[var(--wb-border)] text-[var(--wb-muted)] hover:bg-[var(--wb-raised)] hover:text-[var(--wb-text)]"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                            Fresh Scan
                        </button>
                    )}
                    {!result && (
                        <button
                            onClick={() => runAnalysis(false)}
                            disabled={loading}
                            className="wb-primary px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2"
                        >
                            {loading ? (
                                <><RefreshCw className="w-4 h-4 animate-spin" /> Analyzing...</>
                            ) : (
                                <><Database className="w-4 h-4" /> Run Analysis</>
                            )}
                        </button>
                    )}
                </div>
            </div>

            {/* ── AI Summary Card ─────────────────────────────────────────── */}
            {aiSummary?.success && aiSummary.summary && (
                <div className="rounded-xl border overflow-hidden bg-[var(--wb-surface)] border-[var(--wb-border)]">
                    {/* AI Summary Header */}
                    <div
                        className="p-4 flex items-center justify-between cursor-pointer"
                        onClick={() => setAiExpanded(!aiExpanded)}
                    >
                        <div className="flex items-center gap-3">
                            <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-xl font-black border-2 ${getGradeColor(aiSummary.summary.overall_grade)}`}>
                                {aiSummary.summary.overall_grade}
                            </div>
                            <div>
                                <div className="flex items-center gap-2">
                                    <Sparkles className="w-4 h-4 text-[var(--wb-accent-text)]" />
                                    <span className="text-sm font-bold text-[var(--wb-text)]">
                                        AI Assessment
                                    </span>
                                    {aiSummary._cached && aiSummary._cache_age_seconds != null && (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--wb-raised)] text-[var(--wb-muted)]">
                                            <Clock className="w-2.5 h-2.5" />
                                            {formatCacheAge(aiSummary._cache_age_seconds)}
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs mt-0.5 text-[var(--wb-muted)]">
                                    {aiSummary.summary.one_liner}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={(e) => { e.stopPropagation(); fetchAiSummary(true); }}
                                disabled={aiLoading}
                                className="p-1.5 rounded-md hover:bg-[var(--wb-raised)] text-[var(--wb-muted)]"
                                title="Refresh AI summary"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${aiLoading ? "animate-spin" : ""}`} />
                            </button>
                            {aiExpanded ? (
                                <ChevronUp className="w-4 h-4 text-[var(--wb-faint)]" />
                            ) : (
                                <ChevronDown className="w-4 h-4 text-[var(--wb-faint)]" />
                            )}
                        </div>
                    </div>

                    {/* AI Summary Body */}
                    {aiExpanded && (
                        <div className="px-4 pb-4 space-y-4 border-t border-[var(--wb-border)]">
                            {/* Priorities */}
                            {aiSummary.summary.priorities.length > 0 && (
                                <div className="pt-4">
                                    <h4 className="text-xs font-bold uppercase tracking-wider mb-3 text-[var(--wb-muted)]">
                                        Top Priorities
                                    </h4>
                                    <div className="space-y-2">
                                        {aiSummary.summary.priorities.map((p, i) => {
                                            const effort = getEffortLabel(p.effort);
                                            return (
                                                <div key={i} className="p-3 rounded-lg bg-[var(--wb-raised)]">
                                                    <div className="flex items-start gap-3">
                                                        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black flex-shrink-0 ${
                                                            i === 0 ? "bg-[var(--wb-negative-weak)] text-[var(--wb-negative)]" :
                                                            i === 1 ? "bg-[var(--wb-heat-weak)] text-[var(--wb-heat)]" :
                                                            "bg-[var(--wb-sunken)] text-[var(--wb-muted)]"
                                                        }`}>
                                                            {p.priority}
                                                        </div>
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <span className="text-sm font-medium text-[var(--wb-text)]">
                                                                    {p.title}
                                                                </span>
                                                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${getImpactColor(p.impact)}`}>
                                                                    {p.impact}
                                                                </span>
                                                                <span className={`text-[9px] font-medium ${effort.color}`}>
                                                                    {effort.label}
                                                                </span>
                                                            </div>
                                                            <p className="text-xs mt-1 text-[var(--wb-muted)]">
                                                                {p.description}
                                                            </p>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Quick Wins & Risks side by side */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {aiSummary.summary.quick_wins.length > 0 && (
                                    <div className="p-3 rounded-lg bg-[var(--wb-positive-weak)]">
                                        <div className="flex items-center gap-1.5 mb-2">
                                            <Zap className="w-3.5 h-3.5 text-[var(--wb-positive)]" />
                                            <span className="text-xs font-bold text-[var(--wb-positive)]">
                                                Quick Wins
                                            </span>
                                        </div>
                                        <ul className="space-y-1.5">
                                            {aiSummary.summary.quick_wins.map((win, i) => (
                                                <li key={i} className="text-xs flex items-start gap-1.5 text-[var(--wb-positive)]">
                                                    <TrendingUp className="w-3 h-3 flex-shrink-0 mt-0.5" />
                                                    {win}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}

                                {aiSummary.summary.risks.length > 0 && (
                                    <div className="p-3 rounded-lg bg-[var(--wb-negative-weak)]">
                                        <div className="flex items-center gap-1.5 mb-2">
                                            <Shield className="w-3.5 h-3.5 text-[var(--wb-negative)]" />
                                            <span className="text-xs font-bold text-[var(--wb-negative)]">
                                                Risks to Watch
                                            </span>
                                        </div>
                                        <ul className="space-y-1.5">
                                            {aiSummary.summary.risks.map((risk, i) => (
                                                <li key={i} className="text-xs flex items-start gap-1.5 text-[var(--wb-negative)]">
                                                    <AlertTriangle className="w-3 h-3 flex-shrink-0 mt-0.5" />
                                                    {risk}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* AI Summary Loading State */}
            {aiLoading && !aiSummary && (
                <div className="p-6 rounded-xl border flex items-center justify-center gap-3 bg-[var(--wb-surface)] border-[var(--wb-border)]">
                    <RefreshCw className="w-4 h-4 animate-spin text-[var(--wb-faint)]" />
                    <span className="text-sm text-[var(--wb-muted)]">
                        Generating AI assessment...
                    </span>
                </div>
            )}

            {/* Generate AI Summary Button (when schema data exists but no AI summary) */}
            {result && !aiSummary && !aiLoading && (
                <button
                    onClick={() => fetchAiSummary(true)}
                    className="w-full py-3 rounded-xl border text-sm font-medium flex items-center justify-center gap-2 transition-colors border-[var(--wb-border)] bg-[var(--wb-surface)] text-[var(--wb-accent-text)] hover:bg-[var(--wb-accent-weak)]"
                >
                    <Sparkles className="w-4 h-4" />
                    Generate AI Assessment
                </button>
            )}

            {/* Summary Cards */}
            {result && (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div className="p-4 rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                        <div className="flex items-center gap-2 mb-2">
                            <Package className="w-4 h-4 text-[var(--wb-faint)]" />
                            <span className="text-xs font-bold uppercase tracking-wider text-[var(--wb-muted)]">
                                Tables
                            </span>
                        </div>
                        <div className="text-2xl font-bold text-[var(--wb-text)]">
                            {result.summary.total_tables}
                        </div>
                        <div className="text-xs mt-1 text-[var(--wb-muted)]">
                            {result.summary.tables_with_issues} with issues
                        </div>
                        {result.skipped && result.skipped.length > 0 && (
                            <div
                                className="text-xs mt-1 text-[var(--wb-amber)]"
                                title={`Locked by another session, not checked: ${result.skipped.map(s => s.table).join(", ")}`}
                            >
                                {result.skipped.length} skipped (locked)
                            </div>
                        )}
                    </div>

                    <div className="p-4 rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                        <div className="flex items-center gap-2 mb-2">
                            <AlertTriangle className="w-4 h-4 text-[var(--wb-negative)]" />
                            <span className="text-xs font-bold uppercase tracking-wider text-[var(--wb-muted)]">
                                Critical (P0)
                            </span>
                        </div>
                        <div className="text-2xl font-bold text-[var(--wb-negative)]">{result.summary.p0_count}</div>
                        <div className="text-xs mt-1 text-[var(--wb-muted)]">
                            Requires immediate attention
                        </div>
                    </div>

                    <div className="p-4 rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                        <div className="flex items-center gap-2 mb-2">
                            <FileWarning className="w-4 h-4 text-[var(--wb-heat)]" />
                            <span className="text-xs font-bold uppercase tracking-wider text-[var(--wb-muted)]">
                                High (P1)
                            </span>
                        </div>
                        <div className="text-2xl font-bold text-[var(--wb-heat)]">{result.summary.p1_count}</div>
                        <div className="text-xs mt-1 text-[var(--wb-muted)]">
                            Optimization opportunities
                        </div>
                    </div>

                    <div className="p-4 rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                        <div className="flex items-center gap-2 mb-2">
                            <Info className="w-4 h-4 text-[var(--wb-heat)]" />
                            <span className="text-xs font-bold uppercase tracking-wider text-[var(--wb-muted)]">
                                Medium (P2)
                            </span>
                        </div>
                        <div className="text-2xl font-bold text-[var(--wb-heat)]">{result.summary.p2_count}</div>
                        <div className="text-xs mt-1 text-[var(--wb-muted)]">
                            Consider reviewing
                        </div>
                    </div>
                </div>
            )}

            {/* Issues List */}
            {result && result.issues.length > 0 && (
                <div className="rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                    <div className="p-4 border-b border-[var(--wb-border)]">
                        <h3 className="text-sm font-bold text-[var(--wb-text)]">
                            Detected Issues ({result.issues.length})
                        </h3>
                    </div>
                    <div className="divide-y divide-[var(--wb-border)]">
                        {result.issues.map((issue, index) => {
                            const isExpanded = expandedIssues.has(index);
                            return (
                                <div key={index} className="p-4">
                                    {/* Issue Header */}
                                    <div
                                        className="flex items-start gap-3 cursor-pointer"
                                        onClick={() => toggleIssue(index)}
                                    >
                                        <div className={`px-2 py-1 rounded text-xs font-bold flex items-center gap-1 ${getSeverityColor(issue.severity)}`}>
                                            {getSeverityIcon(issue.severity)}
                                            {issue.severity}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="flex-1">
                                                    <h4 className="text-sm font-medium text-[var(--wb-text)]">
                                                        {issue.message}
                                                    </h4>
                                                    <p className="text-xs mt-1 text-[var(--wb-muted)]">
                                                        {getTypeLabel(issue.type)} &middot; {issue.table}
                                                    </p>
                                                </div>
                                                {isExpanded ? (
                                                    <ChevronUp className="w-4 h-4 text-[var(--wb-faint)] flex-shrink-0" />
                                                ) : (
                                                    <ChevronDown className="w-4 h-4 text-[var(--wb-faint)] flex-shrink-0" />
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Issue Details (Expanded) */}
                                    {isExpanded && (
                                        <div className="mt-4 ml-8 space-y-3">
                                            <div className="p-3 rounded-lg bg-[var(--wb-raised)]">
                                                <p className="text-xs font-bold uppercase tracking-wider mb-1 text-[var(--wb-muted)]">
                                                    Impact
                                                </p>
                                                <p className="text-sm text-[var(--wb-text)]">
                                                    {issue.impact}
                                                </p>
                                            </div>

                                            <div className="p-3 rounded-lg bg-[var(--wb-accent-weak)]">
                                                <p className="text-xs font-bold uppercase tracking-wider mb-1 text-[var(--wb-accent-text)]">
                                                    Recommendation
                                                </p>
                                                <p className="text-sm text-[var(--wb-text)]">
                                                    {issue.recommendation}
                                                </p>
                                            </div>

                                            {Object.keys(issue.metadata).length > 0 && (
                                                <details className="text-xs text-[var(--wb-muted)]">
                                                    <summary className="cursor-pointer hover:text-[var(--wb-accent-text)]">
                                                        Technical Details
                                                    </summary>
                                                    <pre className="wb-mono mt-2 p-2 rounded text-xs overflow-x-auto bg-[var(--wb-sunken)]">
                                                        {JSON.stringify(issue.metadata, null, 2)}
                                                    </pre>
                                                </details>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* No Issues State */}
            {result && result.issues.length === 0 && (
                <div className="p-12 text-center rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                    <CheckCircle2 className="w-12 h-12 mx-auto mb-4 text-[var(--wb-positive)]" />
                    <h3 className="text-lg font-medium mb-1 text-[var(--wb-text)]">
                        Schema Looks Good!
                    </h3>
                    <p className="text-[var(--wb-muted)]">
                        No critical schema design issues detected across {result.summary.total_tables} tables.
                    </p>
                </div>
            )}

            {/* Empty State */}
            {!result && !loading && (
                <div className="p-12 text-center rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                    <Database className="w-12 h-12 mx-auto mb-4 text-[var(--wb-faint)]" />
                    <h3 className="text-lg font-medium mb-1 text-[var(--wb-text)]">
                        Ready to Analyze
                    </h3>
                    <p className="mb-4 text-[var(--wb-muted)]">
                        Click "Run Analysis" to scan your database schema for design issues.
                    </p>
                </div>
            )}
        </div>
    );
}
