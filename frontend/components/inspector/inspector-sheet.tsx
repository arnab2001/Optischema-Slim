"use client";

import { useAppStore } from "@/store/appStore";
import { X, Copy, ExternalLink, Code, BarChart3, Zap, Info, Play, ShoppingCart, Check } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { SqlCode } from "@/components/ui/sql-code";
import { exactMs, formatCount, formatDuration } from "@/lib/format";
import { PlanNode } from "./plan-node";
import { VerificationCard } from "./verification-card";
import { HypoPGHint } from "@/components/hypopg-hint";
import { useCartStore } from "@/store/cartStore";

interface QueryMetric {
    queryid: string;
    query: string;
    calls: number;
    total_time: number;
    mean_time: number;
    rows: number;
}

interface InspectorSheetProps {
    query: QueryMetric | null;
    isOpen: boolean;
    onClose: () => void;
    shareUrl?: string;
    onCloseFocus: () => void;
}

type Tab = "sql" | "plan";

// ── Plan Summary Bar ─────────────────────────────────────────────────────────

interface CostBreakdown {
    scan: number;
    join: number;
    sort: number;
    aggregate: number;
    other: number;
}

function walkPlan(node: any, totals: CostBreakdown, bottleneck: { type: string; table: string; cost: number }) {
    const type: string = node["Node Type"] || "";
    const cost = node["Total Cost"] || 0;
    const childrenCost = (node.Plans || []).reduce((s: number, c: any) => s + (c["Total Cost"] || 0), 0);
    // Exclusive cost = this node's cost minus what children contributed
    const exclusive = Math.max(0, cost - childrenCost);

    if (type.includes("Scan") || type.includes("Index")) totals.scan += exclusive;
    else if (type.includes("Join")) totals.join += exclusive;
    else if (type.includes("Sort")) totals.sort += exclusive;
    else if (type.includes("Aggregate") || type.includes("Group")) totals.aggregate += exclusive;
    else totals.other += exclusive;

    if (cost > bottleneck.cost) {
        bottleneck.type = type;
        bottleneck.table = node["Relation Name"] || "";
        bottleneck.cost = cost;
    }

    for (const child of node.Plans || []) {
        walkPlan(child, totals, bottleneck);
    }
}

function PlanSummaryBar({ plan, analysisResult }: { plan: any; analysisResult: any }) {
    const totalCost = plan["Total Cost"] || 1;
    const totals: CostBreakdown = { scan: 0, join: 0, sort: 0, aggregate: 0, other: 0 };
    const bottleneck = { type: "", table: "", cost: 0 };
    walkPlan(plan, totals, bottleneck);

    const pct = (val: number) => totalCost > 0 ? ((val / totalCost) * 100).toFixed(0) : "0";
    const hasSuggestion = analysisResult?.suggestion?.sql;

    return (
        <div className="px-4 py-3 border-b border-[var(--wb-border)] bg-[var(--wb-raised)] space-y-2">
            {/* Cost Breakdown */}
            <div className="flex items-center gap-3 text-[10px] font-mono">
                <span className="text-[var(--wb-faint)] uppercase font-bold tracking-wider">Cost</span>
                <div className="flex-1 h-2 rounded-full overflow-hidden flex bg-[var(--wb-sunken)]">
                    {totals.scan > 0 && <div className="bg-[var(--wb-accent)] h-full" style={{ width: `${pct(totals.scan)}%` }} title={`Scan: ${pct(totals.scan)}%`} />}
                    {totals.join > 0 && <div className="bg-[var(--wb-heat-bar)] h-full" style={{ width: `${pct(totals.join)}%` }} title={`Join: ${pct(totals.join)}%`} />}
                    {totals.sort > 0 && <div className="bg-[var(--wb-muted)] h-full" style={{ width: `${pct(totals.sort)}%` }} title={`Sort: ${pct(totals.sort)}%`} />}
                    {totals.aggregate > 0 && <div className="bg-[var(--wb-faint)] h-full" style={{ width: `${pct(totals.aggregate)}%` }} title={`Aggregate: ${pct(totals.aggregate)}%`} />}
                    {totals.other > 0 && <div className="bg-[var(--wb-border-strong)] h-full" style={{ width: `${pct(totals.other)}%` }} title={`Other: ${pct(totals.other)}%`} />}
                </div>
                <span className="text-[var(--wb-muted)] tabular-nums">{totalCost.toFixed(0)}</span>
            </div>

            {/* Breakdown Labels */}
            <div className="flex items-center gap-4 text-[10px] font-mono text-[var(--wb-muted)]">
                {totals.scan > 0 && <span><span className="text-[var(--wb-accent-text)] font-bold">{pct(totals.scan)}%</span> scan</span>}
                {totals.join > 0 && <span><span className="text-[var(--wb-heat)] font-bold">{pct(totals.join)}%</span> join</span>}
                {totals.sort > 0 && <span><span className="text-[var(--wb-text)] font-bold">{pct(totals.sort)}%</span> sort</span>}
                {totals.aggregate > 0 && <span><span className="text-[var(--wb-text)] font-bold">{pct(totals.aggregate)}%</span> agg</span>}
            </div>

            {/* Bottleneck Highlight */}
            {bottleneck.type && (
                <div className="flex items-center justify-between">
                    <div className="text-[10px] text-[var(--wb-muted)]">
                        Top bottleneck: <span className="text-[var(--wb-negative)] font-bold">{bottleneck.type}</span>
                        {bottleneck.table && <span className="text-[var(--wb-faint)]"> on {bottleneck.table}</span>}
                    </div>
                    {hasSuggestion && (
                        <InspectorCartButton analysisResult={analysisResult} query={null} />
                    )}
                </div>
            )}
        </div>
    );
}

function InspectorCartButton({ analysisResult, query }: { analysisResult: any; query: QueryMetric | null }) {
    const { addItem } = useCartStore();
    const sql = analysisResult?.suggestion?.sql;
    const inCart = useCartStore((s) => sql ? s.isInCart(sql) : false);

    if (!sql) return null;

    const category = analysisResult?.analysis_type || analysisResult?.suggestion?.category || "INDEX";

    return (
        <button
            onClick={() => {
                if (!inCart && sql) {
                    const wi = analysisResult?.workload_impact;
                    const impactNote = wi && wi.tested_queries > 0
                        ? ` | Workload: ${wi.improved} improved, ${wi.regressed} regressed, ${wi.neutral} neutral`
                        : '';
                    addItem({
                        id: crypto.randomUUID(),
                        type: category === "INDEX" ? "index" : category === "REWRITE" ? "rewrite" : "drop",
                        sql,
                        description: `${analysisResult?.suggestion?.reasoning?.slice(0, 100) || "Query optimization"}${impactNote}`,
                        table: "",
                        estimatedImprovement: analysisResult?.simulation?.improvement_percent,
                        source: "analysis",
                    });
                }
            }}
            className={inCart ? "wb-row-action cursor-default text-[var(--wb-muted)] hover:bg-transparent" : "wb-row-action"}
        >
            {inCart ? <Check className="w-3 h-3" /> : <ShoppingCart className="w-3 h-3" />}
            {inCart ? "In Cart" : "Add to Cart"}
        </button>
    );
}

/** What the planner check actually established about a suggestion. */
const VERIFICATION: Record<string, { label: string; tone: string; meaning: string }> = {
    verified: { label: "Planner uses it", tone: "positive", meaning: "HypoPG created the index virtually and the planner chose it at a lower cost." },
    failed: { label: "Planner ignores it", tone: "negative", meaning: "HypoPG created the index virtually and the planner did not use it." },
    unverified: { label: "Not tested", tone: "heat", meaning: "HypoPG is not installed on this server, so the index was not tried." },
    estimated: { label: "Estimated", tone: "heat", meaning: "Rewrite compared by EXPLAIN cost estimates; nothing was executed." },
    advisory: { label: "Advice only", tone: "neutral", meaning: "No index or rewrite to test. Review the reasoning yourself." },
};

export function InspectorSheet({ query, isOpen, onClose, shareUrl, onCloseFocus }: InspectorSheetProps) {
    // The sheet is portalled outside the app shell, so it carries the theme class itself.
    const isDark = useAppStore((state) => state.theme) === "dark";
    const [activeTab, setActiveTab] = useState<Tab>("sql");
    const [analyzing, setAnalyzing] = useState(false);
    const [analysisResult, setAnalysisResult] = useState<any>(null);
    const [analysisError, setAnalysisError] = useState<{
        message: string;
        suggestion?: string;
        statement_type?: string;
    } | null>(null);
    const [verifying, setVerifying] = useState(false);
    const [verificationResult, setVerificationResult] = useState<any>(null);

    const apiUrl = import.meta.env.VITE_API_URL || "";

    // Auto-load cached analysis when query changes (hits backend cache, no LLM cost)
    useEffect(() => {
        setAnalysisError(null);
        setVerificationResult(null);
        setActiveTab("sql");

        if (query?.query) {
            // Try to load cached result only (cache_only=true means no LLM call, no cost)
            setAnalysisResult(null);
            (async () => {
                try {
                    const res = await fetch(`${apiUrl}/api/analysis/analyze`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ query: query.query, cache_only: true }),
                    });
                    if (res.ok) {
                        const data = await res.json();
                        if (data._cached && !data._no_result) {
                            setAnalysisResult(data);
                        }
                    }
                } catch {
                    // Silently fail — user can click Analyze manually
                }
            })();
        } else {
            setAnalysisResult(null);
        }
    }, [query?.queryid]);

    const copyToClipboard = async (text: string, label: string) => {
        try {
            await navigator.clipboard.writeText(text);
            toast.success(`${label} copied to clipboard`);
        } catch {
            toast.error(`Could not copy ${label.toLowerCase()}.`);
        }
    };

    const formatSQL = (sql: string) => {
        // Basic SQL formatting
        const keywords = ["SELECT", "FROM", "WHERE", "JOIN", "LEFT JOIN", "RIGHT JOIN", "INNER JOIN", "ON", "AND", "OR", "ORDER BY", "GROUP BY", "HAVING", "LIMIT", "OFFSET", "INSERT INTO", "VALUES", "UPDATE", "SET", "DELETE FROM"];
        let formatted = sql;
        keywords.forEach(kw => {
            formatted = formatted.replace(new RegExp(`\\b${kw}\\b`, "gi"), `\n${kw}`);
        });
        return formatted.trim();
    };

    const runAnalysis = async (refresh = false) => {
        if (!query) return;

        setAnalyzing(true);
        setAnalysisError(null);
        if (refresh) setAnalysisResult(null);

        try {
            const res = await fetch(`${apiUrl}/api/analysis/analyze`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query: query.query, refresh }),
            });

            if (res.ok) {
                const data = await res.json();
                setAnalysisResult(data);
                toast.success(data._cached ? "Loaded from cache" : "Analysis complete");
            } else {
                const errorData = await res.json().catch(() => ({ detail: "Analysis failed" }));
                const detail = errorData.detail || {};

                // Handle structured error response
                if (typeof detail === "object" && detail.message) {
                    setAnalysisError({
                        message: detail.message,
                        suggestion: detail.suggestion,
                        statement_type: detail.statement_type
                    });
                } else {
                    setAnalysisError({
                        message: typeof detail === "string" ? detail : "Analysis failed",
                        suggestion: "Please check your query syntax and try again."
                    });
                }
            }
        } catch (e) {
            setAnalysisError({
                message: "Failed to analyze query",
                suggestion: "Please check your network connection and try again."
            });
        } finally {
            setAnalyzing(false);
        }
    };

    const verifyImpact = async () => {
        if (!query || !analysisResult?.suggestion?.sql) return;

        setVerifying(true);
        setVerificationResult(null);

        try {
            const res = await fetch(`${apiUrl}/api/analysis/verify`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    query: query.query,
                    sql: analysisResult.suggestion.sql
                }),
            });

            if (res.ok) {
                const data = await res.json();
                setVerificationResult(data);
                if (data.error) {
                    toast.error("Simulation failed");
                } else {
                    toast.success("Simulation complete");
                }
            } else {
                toast.error("Verification request failed");
            }
        } catch (e) {
            toast.error("Network error during verification");
        } finally {
            setVerifying(false);
        }
    };

    if (!isOpen || !query) return null;

    const tabs = [
        { id: "sql" as Tab, label: "SQL", icon: Code },
        { id: "plan" as Tab, label: "Plan", icon: BarChart3 },
    ];

    return (
        <Dialog.Root open={isOpen} onOpenChange={open => { if (!open) onClose(); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(8_10_12/.4)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-150" />
            <Dialog.Content aria-describedby={undefined}
                onCloseAutoFocus={event => { event.preventDefault(); onCloseFocus(); }}
                className={`workbench fixed right-0 top-0 z-50 flex h-dvh w-full max-w-2xl flex-col border-l wb-rule shadow-[var(--wb-shadow-pop)] data-[state=open]:animate-in data-[state=open]:slide-in-from-right-8 data-[state=open]:fade-in-0 data-[state=open]:duration-200 data-[state=open]:ease-out ${isDark ? "dark" : ""}`}>
                <div className="wb-rule flex shrink-0 items-center justify-between gap-2 border-b bg-[var(--wb-surface)] p-3 sm:px-5 sm:py-4">
                    <div className="min-w-0">
                        <p className="wb-eyebrow">Query inspector</p>
                        <Dialog.Title className="mt-0.5 truncate font-mono text-[13px] font-medium">queryid {query.queryid}</Dialog.Title>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                        <button type="button" onClick={() => copyToClipboard(query.queryid, "ID")} className="wb-icon-control" title="Copy Query ID">
                            <Copy className="size-4" aria-hidden="true" />
                        </button>
                        {shareUrl && <button type="button" onClick={() => copyToClipboard(shareUrl, "Link")} className="wb-icon-control" title="Copy link">
                            <ExternalLink className="size-4" aria-hidden="true" />
                        </button>}
                        <button type="button" onClick={onClose} className="wb-icon-control" aria-label="Close query inspector">
                            <X className="size-4" aria-hidden="true" />
                        </button>
                    </div>
                </div>
                <div className="wb-rule flex shrink-0 gap-1 border-b bg-[var(--wb-surface)] px-3 sm:px-5" role="tablist">
                    {tabs.map(({id, label, icon: Icon}) => (
                        <button key={id} type="button" role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
                            className={`relative -mb-px flex h-10 items-center gap-1.5 border-b-2 px-2.5 text-[13px] font-medium transition-colors ${activeTab === id
                                ? "border-[var(--wb-accent)] text-[var(--wb-text)]" : "border-transparent text-[var(--wb-muted)] hover:text-[var(--wb-text)]"}`}>
                            <Icon className="size-3.5" aria-hidden="true" />{label}
                        </button>
                    ))}
                </div>

                <div className="min-h-0 flex-1 overflow-auto p-3 sm:p-5">
                    {activeTab === "sql" && (
                        <div className="space-y-4">
                            {/* SQL Block */}
                            <div className="sql-block overflow-hidden">
                                <div className="flex items-center justify-between border-b wb-rule px-3 py-1.5">
                                    <span className="wb-eyebrow">Normalized statement</span>
                                    <button type="button" onClick={() => copyToClipboard(query.query, "SQL")}
                                        className="wb-row-action">
                                        <Copy className="size-3" aria-hidden="true" /> Copy
                                    </button>
                                </div>
                                <SqlCode sql={formatSQL(query.query)} className="max-h-80 overflow-y-auto p-3" />
                            </div>

                            {/* Quick Stats */}
                            <dl className="grid grid-cols-3 divide-x divide-[var(--wb-border)] rounded-lg border wb-rule bg-[var(--wb-surface)]">
                                {[
                                    {label: "Calls", value: formatCount(query.calls), title: query.calls.toLocaleString() + " calls", tone: ""},
                                    {label: "Mean / call", value: formatDuration(query.mean_time), title: exactMs(query.mean_time),
                                        tone: query.mean_time > 500 ? "text-[var(--wb-heat)]" : ""},
                                    {label: "Total time", value: formatDuration(query.total_time), title: exactMs(query.total_time), tone: ""},
                                ].map(stat => (
                                    <div key={stat.label} className="px-3.5 py-2.5" title={stat.title}>
                                        <dt className="wb-eyebrow">{stat.label}</dt>
                                        <dd className={`mt-0.5 font-mono text-lg font-medium tabular-nums tracking-tight ${stat.tone}`}>{stat.value}</dd>
                                    </div>
                                ))}
                            </dl>

                            {/* Statement Type Badge (if unsupported) */}
                            {analysisError?.statement_type && (
                                <div className="px-3 py-2 rounded-lg bg-[var(--wb-heat-weak)] text-[var(--wb-heat)]">
                                    <div className="flex items-center gap-2">
                                        <Info className="w-4 h-4" />
                                        <span className="text-sm font-medium">
                                            {analysisError.statement_type} Statement
                                        </span>
                                    </div>
                                </div>
                            )}

                            {/* Analyze Button */}
                            <button
                                onClick={() => runAnalysis()}
                                disabled={analyzing}
                                className={`wb-primary h-9 w-full justify-center ${analysisError ? "!bg-[var(--wb-heat-bar)] hover:!brightness-95" : ""}`}
                            >
                                {analyzing ? (
                                    <>
                                        <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                        Analyzing...
                                    </>
                                ) : (
                                    <>
                                        <Zap className="w-4 h-4" />
                                        {analysisError ? "Retry Analysis" : "Analyze Query"}
                                    </>
                                )}
                            </button>

                            {/* Analysis Error Display */}
                            {analysisError && (
                                <div className="mt-4 p-4 rounded-lg bg-[var(--wb-negative-weak)]">
                                    <div className="flex items-start gap-3">
                                        <div className="flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[var(--wb-negative)]">
                                            <X className="w-3 h-3" />
                                        </div>
                                        <div className="flex-1 space-y-2">
                                            <p className="text-sm font-medium text-[var(--wb-negative)]">
                                                {analysisError.message}
                                            </p>
                                            {analysisError.suggestion && (
                                                <div className="flex items-start gap-2 p-2 rounded bg-[var(--wb-surface)]">
                                                    <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-[var(--wb-muted)]" />
                                                    <p className="text-xs text-[var(--wb-muted)]">
                                                        {analysisError.suggestion}
                                                    </p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Analysis Result */}
                            {analysisResult && (
                                <div className="mt-6 p-4 rounded-lg border bg-[var(--wb-raised)] border-[var(--wb-border)]">
                                    <div className="flex items-center gap-2 mb-3">
                                        <span className="wb-pill shrink-0 whitespace-nowrap" data-tone={VERIFICATION[analysisResult.verification_status]?.tone ?? "neutral"}
>
                                            {VERIFICATION[analysisResult.verification_status]?.label ?? analysisResult.verification_status}
                                        </span>
                                        {analysisResult.verification_status === "unverified" && analysisResult.message && (
                                            <span className="wb-muted text-xs">{analysisResult.message}</span>
                                        )}
                                        {analysisResult._cached && (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--wb-raised)] text-[var(--wb-muted)]">
                                                cached {analysisResult._cache_age_seconds != null
                                                    ? analysisResult._cache_age_seconds < 60
                                                        ? `${analysisResult._cache_age_seconds}s ago`
                                                        : `${Math.floor(analysisResult._cache_age_seconds / 60)}m ago`
                                                    : ""}
                                            </span>
                                        )}
                                        {analysisResult._cached && (
                                            <button
                                                onClick={() => runAnalysis(true)}
                                                disabled={analyzing}
                                                className="whitespace-nowrap text-[10px] font-medium px-2 py-0.5 rounded-full transition-colors text-[var(--wb-accent-text)] hover:bg-[var(--wb-accent-weak)]"
                                            >
                                                Re-analyze
                                            </button>
                                        )}
                                        <details className="relative">
                                            <summary className="wb-icon-control size-6 list-none" aria-label="What the status means">
                                                <Info className="size-3.5" aria-hidden="true" />
                                            </summary>
                                            <dl className="absolute left-0 top-7 z-50 w-80 space-y-1.5 rounded-lg border wb-rule bg-[var(--wb-surface)] p-3 text-xs shadow-[var(--wb-shadow-pop)]">
                                                {Object.entries(VERIFICATION).map(([key, v]) => (
                                                    <div key={key} className="flex gap-2">
                                                        <dt className="wb-pill shrink-0" data-tone={v.tone}>{v.label}</dt>
                                                        <dd className="wb-muted">{v.meaning}</dd>
                                                    </div>
                                                ))}
                                            </dl>
                                        </details>
                                        <span className="text-sm text-[var(--wb-muted)]">
                                            {analysisResult.analysis_type}
                                        </span>
                                    </div>
                                    {analysisResult.verification_status === "unverified" && (
                                        <div className="mb-3 rounded-md border border-[var(--wb-border)] bg-[var(--wb-surface)] p-3">
                                            <HypoPGHint />
                                        </div>
                                    )}

                                    <p className="text-sm text-[var(--wb-text)]">
                                        {analysisResult.suggestion?.reasoning}
                                    </p>

                                    {/* Confidence Score & Factors */}
                                    {analysisResult.confidence_score != null && (
                                        <div className="mt-3 space-y-2">
                                            <div className="flex items-center gap-2">
                                                <div className="flex-1 h-1.5 bg-[var(--wb-sunken)] rounded-full overflow-hidden">
                                                    <div
                                                        className={`h-full rounded-full ${
                                                            analysisResult.confidence_score >= 80 ? 'bg-[var(--wb-accent)]' :
                                                            analysisResult.confidence_score >= 50 ? 'bg-[var(--wb-heat-bar)]' : 'bg-[var(--wb-negative)]'
                                                        }`}
                                                        style={{ width: `${analysisResult.confidence_score}%` }}
                                                    />
                                                </div>
                                                <span className={`text-[10px] font-bold ${
                                                    analysisResult.confidence_score >= 80 ? 'text-[var(--wb-accent-text)]' :
                                                    analysisResult.confidence_score >= 50 ? 'text-[var(--wb-heat)]' : 'text-[var(--wb-negative)]'
                                                }`}>
                                                    {analysisResult.confidence_score >= 80 ? 'High' :
                                                     analysisResult.confidence_score >= 50 ? 'Medium' : 'Low'} Confidence ({analysisResult.confidence_score}%)
                                                </span>
                                            </div>

                                            {analysisResult.confidence_factors && analysisResult.confidence_factors.length > 0 && (
                                                <details className="group">
                                                    <summary className="wb-link text-xs cursor-pointer font-medium">
                                                        Why this recommendation?
                                                    </summary>
                                                    <ul className="mt-1.5 space-y-1 text-xs text-[var(--wb-muted)]">
                                                        {analysisResult.confidence_factors.map((factor: string, i: number) => (
                                                            <li key={i} className="flex items-start gap-1.5">
                                                                <span className="text-[var(--wb-faint)] mt-0.5 flex-shrink-0">&#x2713;</span>
                                                                {factor}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </details>
                                            )}
                                        </div>
                                    )}

                                    {analysisResult.simulation?.improvement_percent != null && (
                                        <div className="mt-4 grid grid-cols-3 gap-4">
                                            <div className="text-center">
                                                <div className="text-xs text-[var(--wb-muted)]">Original</div>
                                                <div className="font-mono text-[var(--wb-text)]">
                                                    {analysisResult.simulation.original_cost?.toFixed(0)}
                                                </div>
                                            </div>
                                            <div className="text-center">
                                                <div className="text-xs text-[var(--wb-muted)]">New</div>
                                                <div className="font-mono text-[var(--wb-positive)]">
                                                    {analysisResult.simulation.new_cost?.toFixed(0)}
                                                </div>
                                            </div>
                                            <div className="text-center">
                                                <div className="text-xs text-[var(--wb-muted)]">Improvement</div>
                                                <div className="font-bold text-[var(--wb-positive)]">
                                                    {analysisResult.simulation.improvement_percent}%
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {analysisResult.suggestion?.sql && (
                                        <div className="mt-4">
                                            <div className="sql-block overflow-hidden">
                                                <div className="flex items-center justify-between border-b wb-rule px-3 py-1.5">
                                                    <span className="wb-eyebrow">Suggested SQL</span>
                                                    <div className="flex items-center gap-2">
                                                        <InspectorCartButton analysisResult={analysisResult} query={query} />
                                                        <button type="button" onClick={() => copyToClipboard(analysisResult.suggestion.sql, "SQL")} className="wb-row-action">
                                                            <Copy className="size-3" aria-hidden="true" /> Copy
                                                        </button>
                                                    </div>
                                                </div>
                                                <SqlCode sql={analysisResult.suggestion.sql} className="p-3" />
                                            </div>
                                        </div>
                                    )}

                                    {/* Verification Result Display */}
                                    {verificationResult && (
                                        <VerificationCard result={verificationResult} />
                                    )}

                                    {/* Evaluation Action Bar */}
                                    <div className="flex items-center justify-between mt-4 pt-4 border-t border-[var(--wb-border)]">
                                        <span className="wb-faint text-xs">
                                            {["verified", "failed"].includes(analysisResult.verification_status) ? "Tested with HypoPG virtual indexes" : ""}
                                        </span>
                                        {/* Hide if already verified automatically */}
                                        {analysisResult.verification_status !== "unverified" && !(analysisResult.verification_status === "verified" && !verificationResult) && (
                                            <button
                                                onClick={verifyImpact}
                                                disabled={verifying}
                                                className="wb-primary text-xs"
                                            >
                                                {verifying ? (
                                                    <>
                                                        <div className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                                        Verifying...
                                                    </>
                                                ) : (
                                                    <>
                                                        <Play className="w-3 h-3 fill-current" />
                                                        Verify Impact
                                                    </>
                                                )}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === "plan" && (
                        <div className="p-0 h-full">
                            {analysisResult?.original_plan ? (
                                <div className="h-full overflow-auto border-t border-[var(--wb-border)] bg-[var(--wb-sunken)]">
                                    {/* Plan Summary Bar */}
                                    <PlanSummaryBar plan={analysisResult.original_plan} analysisResult={analysisResult} />

                                    <div className="p-4">
                                        <div className="flex items-center justify-between mb-4">
                                            <h3 className="wb-eyebrow">Execution Plan</h3>
                                            <div className="flex items-center gap-4 text-[10px] font-mono text-[var(--wb-muted)]">
                                                <div className="flex items-center gap-1.5"><div className="w-1.5 h-1.5 rounded-full bg-[var(--wb-faint)]" /> 0-10%</div>
                                                <div className="flex items-center gap-1.5"><div className="w-1.5 h-1.5 rounded-full bg-[var(--wb-heat-bar)] opacity-50" /> 10-30%</div>
                                                <div className="flex items-center gap-1.5"><div className="w-1.5 h-1.5 rounded-full bg-[var(--wb-heat-bar)]" /> 30-60%</div>
                                                <div className="flex items-center gap-1.5"><div className="w-1.5 h-1.5 rounded-full bg-[var(--wb-negative)]" /> 60%+</div>
                                            </div>
                                        </div>
                                        <PlanNode node={analysisResult.original_plan} />
                                    </div>
                                </div>
                            ) : (
                                <div className="text-center py-12 text-[var(--wb-muted)]">
                                    <BarChart3 className="w-12 h-12 mx-auto mb-4 opacity-30" />
                                    {analyzing ? (
                                        <p>Analyzing query plan...</p>
                                    ) : (
                                        <>
                                            <p>No execution plan available</p>
                                            <p className="text-sm mt-1">Run "Analyze Query" to generate a plan</p>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
    );
}
