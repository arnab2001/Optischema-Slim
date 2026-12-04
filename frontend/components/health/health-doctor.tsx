"use client";

import { useState, useEffect } from "react";
import { useAppStore } from "@/store/appStore";
import { useNavigate } from "react-router-dom";
import {
    Activity,
    RefreshCw,
    Database,
    Clock,
    Check,
    AlertTriangle,
    CheckCircle2,
    FileX,
    Settings,
    ChevronDown,
    ChevronUp,
    ShieldCheck,
    Zap,
    X,
    Clipboard,
    History,
    Info,
    ArrowRight
} from "lucide-react";
import { toast } from "sonner";
import { HealthScoreGauge } from "./health-score-gauge";
import { IssueCard } from "./issue-card";
import { DataCoverage } from "@/components/data-coverage";
import type { Visibility } from "@/lib/visibility";

interface Issue {
    type: "QUERY" | "CONFIG" | "SCHEMA" | "SYSTEM";
    severity: "CRITICAL" | "WARNING" | "INFO";
    title: string;
    description: string;
    action_payload: string;
}

interface TableBloatIssue {
    schema: string;
    table: string;
    dead_ratio: number;
    live_tuples: number;
    dead_tuples: number;
    last_autovacuum: string | null;
    vacuum_overdue: boolean;
    severity: "low" | "medium" | "high";
    recommendation: string;
}

interface IndexIssue {
    schema: string;
    table: string;
    index: string;
    scans: number;
    tuples_read: number;
    tuples_fetched: number;
    size: string;
    size_bytes: number;
    severity: string;
    recommendation: string;
}

interface ConfigIssue {
    setting: string;
    current_value: string;
    severity: "low" | "medium" | "high";
    issue: string;
    recommendation: string;
}

interface ScanResult {
    id?: number;
    health_score: number;
    issues: Issue[];
    scan_timestamp: string;
    score_breakdown?: string[];
    visibility?: Visibility | null;
    table_bloat: {
        checked: boolean;
        issues: TableBloatIssue[];
        total_tables_checked: number;
    };
    index_bloat: {
        checked: boolean;
        unused_indexes: IndexIssue[];
        total_unused: number;
    };
    config_issues: {
        checked: boolean;
        issues: ConfigIssue[];
        total_settings_checked: number;
    };
    top_queries: any[];
    summary: {
        total_bloated_tables: number;
        total_unused_indexes: number;
        total_config_issues: number;
    };
    error?: string;
}

export function HealthDoctor() {
    const { setSelectedQueryId } = useAppStore();
    const navigate = useNavigate();

    const [scanLimit, setScanLimit] = useState(50);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<ScanResult | null>(null);
    const [showSqlModal, setShowSqlModal] = useState<string | null>(null);
    const [showMethodology, setShowMethodology] = useState(false);
    const [copied, setCopied] = useState(false);

    // History State
    const [showHistory, setShowHistory] = useState(false);
    const [history, setHistory] = useState<ScanResult[]>([]);
    const [loadingHistory, setLoadingHistory] = useState(false);

    const apiUrl = import.meta.env.VITE_API_URL || "";

    const fetchLatest = async () => {
        try {
            const res = await fetch(`${apiUrl}/api/health/latest`);
            if (res.ok) {
                const data = await res.json();
                setResult(data);
            }
        } catch (e) {
            console.error("Failed to fetch latest health result", e);
        }
    };

    const fetchHistory = async () => {
        setLoadingHistory(true);
        try {
            const res = await fetch(`${apiUrl}/api/health/history?limit=10`);
            if (res.ok) {
                const data = await res.json();
                setHistory(data);
            }
        } catch (e) {
            toast.error("Failed to fetch history");
        } finally {
            setLoadingHistory(false);
        }
    };

    useEffect(() => {
        fetchLatest();
    }, []);

    useEffect(() => {
        if (showHistory) {
            fetchHistory();
        }
    }, [showHistory]);

    const runScan = async () => {
        setLoading(true);
        try {
            const res = await fetch(`${apiUrl}/api/health/scan`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ limit: scanLimit })
            });
            if (res.ok) {
                const data = await res.json();
                setResult(data);
                toast.success(`Health scan complete (${scanLimit} items analyzed)`);
            } else {
                toast.error("Failed to run health scan");
            }
        } catch (e) {
            toast.error("Network error running health scan");
        } finally {
            setLoading(false);
        }
    };

    const handleIssueAction = (issue: Issue) => {
        if (issue.type === "QUERY") {
            setSelectedQueryId(issue.action_payload);
            navigate("/dashboard");
        } else if (issue.type === "SCHEMA" || issue.type === "CONFIG") {
            setShowSqlModal(issue.action_payload);
        }
    };

    const copyToClipboard = () => {
        if (showSqlModal) {
            navigator.clipboard.writeText(showSqlModal);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
            toast.success("SQL copied to clipboard");
        }
    };

    const getHealthBgColor = (score: number) => {
        if (score >= 80) return "bg-[var(--wb-positive-weak)] border-transparent";
        if (score >= 50) return "bg-[var(--wb-heat-weak)] border-transparent";
        return "bg-[var(--wb-negative-weak)] border-transparent";
    };

    const getSeverityColor = (severity: string) => {
        switch (severity.toLowerCase()) {
            case "high": case "critical":
                return "text-[var(--wb-negative)] bg-[var(--wb-negative-weak)] border-transparent";
            case "medium": case "warning":
                return "text-[var(--wb-heat)] bg-[var(--wb-heat-weak)] border-transparent";
            default:
                return "text-[var(--wb-accent-text)] bg-[var(--wb-accent-weak)] border-transparent";
        }
    };

    const generateConfigSql = (setting: string, recommendation: string) => {
        let value = "/* appropriate_value */";
        if (setting === "work_mem") value = "'16MB'";
        else if (setting === "shared_buffers") value = "'1GB'";
        else if (setting === "autovacuum_vacuum_scale_factor") value = "0.05";

        return `-- Prescription: ${recommendation}\nALTER SYSTEM SET ${setting} = ${value};\nSELECT pg_reload_conf();`;
    };

    const cardClass = `rounded-xl border shadow-sm bg-[var(--wb-surface)] border-[var(--wb-border)]`;

    return (
        <div className="space-y-6">
            {/* Main Header & Gauge */}
            <div className={cardClass}>
                <div className="p-4 border-b flex items-center justify-between border-[var(--wb-border)]">
                    <div className="flex flex-col">
                        <h2 className="text-lg font-semibold flex items-center gap-2 text-[var(--wb-text)]">
                            <Activity className="w-5 h-5 text-[var(--wb-accent-text)]" />
                            Health Doctor
                        </h2>
                        {result?.scan_timestamp && (
                            <div className="text-xs flex items-center gap-1.5 mt-0.5 text-[var(--wb-muted)]">
                                <Clock className="w-3.5 h-3.5" />
                                <span>Last scan: {new Date(result.scan_timestamp).toLocaleString()}</span>
                            </div>
                        )}
                    </div>
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => setShowHistory(true)}
                            className="p-2 rounded-lg transition-colors hover:bg-[var(--wb-raised)] text-[var(--wb-muted)]"
                            title="View Scan History"
                        >
                            <History className="w-5 h-5" />
                        </button>
                        <button
                            onClick={runScan}
                            disabled={loading}
                            className="wb-primary px-4 py-2 text-sm gap-2"
                        >
                            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                            {loading ? "Diagnosing..." : "Run Diagnostic"}
                        </button>
                    </div>
                </div>

                <div className="p-4">
                    {!result && !loading ? (
                        <div className={`p-12 rounded-xl border border-dashed text-center flex flex-col items-center border-[var(--wb-border)] bg-[var(--wb-sunken)]`}>
                            <Database className="w-16 h-16 mb-4 opacity-20 text-[var(--wb-text)]" />
                            <h4 className={`text-lg font-semibold mb-2 text-[var(--wb-text)]`}>Initial Diagnosis Required</h4>
                            <p className={`text-sm mb-8 max-w-sm mx-auto text-[var(--wb-muted)]`}>
                                The AI Doctor needs a full system scan to identify bloat, connection issues, and configuration bottlenecks.
                            </p>
                        </div>
                    ) : result ? (
                        <div className="flex flex-col gap-6">
                            {/* Score & Recent Findings Header */}
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-4">
                                    <div className="relative group/gauge">
                                        <HealthScoreGauge score={result.health_score} loading={loading} compact />
                                        <button
                                            onMouseEnter={() => setShowMethodology(true)}
                                            onMouseLeave={() => setShowMethodology(false)}
                                            className="absolute -top-1 -right-1 p-1 rounded-full bg-[var(--wb-surface)] border border-[var(--wb-border)] opacity-0 group-hover/gauge:opacity-100 transition-opacity"
                                        >
                                            <Info className="w-2.5 h-2.5 text-[var(--wb-muted)]" />
                                        </button>
                                        {showMethodology && result.score_breakdown && (
                                            <div className="wb-popover absolute top-full left-0 mt-2 w-64 p-3 z-[100]">
                                                <p className="text-[10px] uppercase font-bold mb-2 border-b border-[var(--wb-border)] pb-1">Score Methodology</p>
                                                <ul className="space-y-1.5">
                                                    {result.score_breakdown.map((point, idx) => (
                                                        <li key={idx} className="text-[10px] leading-relaxed flex items-start gap-2">
                                                            <div className="mt-1 w-1 h-1 rounded-full bg-[var(--wb-negative)] flex-shrink-0" />
                                                            <span>{point}</span>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        )}
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h3 className="text-base font-bold text-[var(--wb-text)]">
                                                {result.health_score >= 80 ? "Peak Condition" : result.health_score >= 50 ? "Needs Attention" : "Critical State"}
                                            </h3>
                                            <span className={`text-[10px] uppercase font-bold px-1.5 py-0.5 rounded ${getHealthBgColor(result.health_score)}`}>
                                                {result.health_score} / 100
                                            </span>
                                        </div>
                                        <p className="text-xs text-[var(--wb-muted)]">
                                            PostgreSQL performance and schema audit
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-4">
                                    <div className="text-right">
                                        <h4 className="text-[10px] uppercase tracking-widest font-bold text-[var(--wb-muted)]">Total Findings</h4>
                                        <p className="text-lg font-mono font-bold text-[var(--wb-text)]">{result.issues?.length || 0}</p>
                                    </div>
                                    <div className="h-8 w-px bg-[var(--wb-border)]" />
                                    <select
                                        value={scanLimit}
                                        onChange={(e) => setScanLimit(Number(e.target.value))}
                                        className="wb-control text-xs font-bold py-1.5 pl-2 pr-6 appearance-none cursor-pointer"
                                    >
                                        <option value={50}>Top 50</option>
                                        <option value={100}>Top 100</option>
                                        <option value={500}>Top 500</option>
                                    </select>
                                </div>
                            </div>

                            <DataCoverage visibility={result.visibility} scope="score" onSwitched={() => setResult(null)} />

                            {/* Recent Findings (The Hero) */}
                            <div className="flex-1 overflow-visible">
                                {(!result.issues || result.issues.length === 0) ? (
                                    <div className={`h-[300px] flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--wb-border)] text-[var(--wb-muted)] bg-[var(--wb-sunken)]`}>
                                        <div className="flex items-center justify-center w-12 h-12 rounded-full bg-[var(--wb-positive-weak)] mb-4">
                                            <CheckCircle2 className="w-6 h-6 text-[var(--wb-positive)]" />
                                        </div>
                                        <p className="text-base font-semibold text-[var(--wb-text)]">System Healthy</p>
                                        <p className="text-xs mt-2 opacity-70">No priority issues requiring immediate attention.</p>
                                    </div>
                                ) : (
                                    <div className="space-y-3 max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
                                        {result.issues.map((issue: any, i: number) => {
                                            let extraData = null;
                                            if (issue.type === "QUERY") {
                                                extraData = result.top_queries?.find((q: any) => q.queryid === issue.action_payload);
                                            } else if (issue.type === "SCHEMA") {
                                                const lowerTitle = issue.title.toLowerCase();
                                                const lowerDesc = issue.description.toLowerCase();
                                                if (lowerTitle.includes("bloat") || lowerDesc.includes("bloat")) {
                                                    const list = result.table_bloat?.issues || [];
                                                    const matched = list.find((b: any) => issue.action_payload?.includes(b.table) || issue.description?.includes(b.table));
                                                    extraData = matched || (list.length > 0 ? list : null);
                                                } else if (lowerTitle.includes("index") || lowerDesc.includes("index")) {
                                                    const list = result.index_bloat?.unused_indexes || [];
                                                    const matched = list.find((idx: any) => issue.action_payload?.includes(idx.index) || issue.description?.includes(idx.index));
                                                    extraData = matched || (list.length > 0 ? list : null);
                                                }
                                            } else if (issue.type === "CONFIG") {
                                                const list = result.config_issues?.issues || [];
                                                const matched = list.find((c: any) => issue.action_payload?.includes(c.setting) || issue.description?.includes(c.setting));
                                                extraData = matched || (list.length > 0 ? list : null);
                                            }

                                            return (
                                                <IssueCard
                                                    key={i}
                                                    issue={issue}
                                                    extraData={extraData}
                                                    onAction={handleIssueAction}
                                                />
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    ) : null}
                </div>
            </div>

            {/* SQL Modal/History Drawer below */}

            {/* History Modal/Drawer */}
            {showHistory && (
                <div className="wb-palette-backdrop fixed inset-0 z-[50] flex justify-end">
                    <div className={`w-full max-w-md h-full shadow-[var(--wb-shadow-pop)] p-6 flex flex-col bg-[var(--wb-surface)] border-l border-[var(--wb-border)] animate-in slide-in-from-right duration-300`}>
                        <div className="flex items-center justify-between mb-6">
                            <h3 className="font-bold text-lg text-[var(--wb-text)]">Diagnostic History</h3>
                            <button onClick={() => setShowHistory(false)} className="p-2 rounded-full hover:bg-[var(--wb-raised)]">
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div className="flex-1 overflow-y-auto custom-scrollbar space-y-3">
                            {loadingHistory ? (
                                <div className="text-center py-10 opacity-50">Loading history...</div>
                            ) : history.length === 0 ? (
                                <div className="text-center py-10 opacity-50">No scan history available.</div>
                            ) : (
                                history.map((scan, idx) => (
                                    <div
                                        key={scan.id || idx}
                                        onClick={() => { setResult(scan); setShowHistory(false); }}
                                        className="p-4 rounded-xl border cursor-pointer hover:border-[var(--wb-border-strong)] transition-colors bg-[var(--wb-raised)] border-[var(--wb-border)]"
                                    >
                                        <div className="flex justify-between items-center mb-2">
                                            <span className={`font-bold ${scan.health_score >= 80 ? "text-[var(--wb-positive)]" : scan.health_score >= 50 ? "text-[var(--wb-heat)]" : "text-[var(--wb-negative)]"}`}>
                                                Score: {scan.health_score}
                                            </span>
                                            <span className="text-xs opacity-50">{new Date(scan.scan_timestamp).toLocaleDateString()}</span>
                                        </div>
                                        <div className="flex gap-2 text-[10px] opacity-60 uppercase font-bold">
                                            <span>{scan.issues.length} Issues</span>
                                            <span>•</span>
                                            <span>{scan.summary?.total_bloated_tables || 0} Bloat</span>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* SQL Modal */}
            {showSqlModal && (
                <div className="wb-palette-backdrop fixed inset-0 z-[100] flex items-center justify-center p-4">
                    <div className="w-full max-w-2xl rounded-2xl shadow-[var(--wb-shadow-pop)] overflow-hidden border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                        <div className="flex items-center justify-between p-5 border-b border-[var(--wb-border)]">
                            <div>
                                <h3 className="font-bold text-lg text-[var(--wb-text)]">Doctor&apos;s Prescription</h3>
                                <p className="text-xs text-[var(--wb-muted)]">Execute this SQL to resolve the identified issue</p>
                            </div>
                            <button onClick={() => setShowSqlModal(null)} className="p-2 rounded-full hover:bg-[var(--wb-raised)] transition-colors text-[var(--wb-muted)]">
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="p-6">
                            <div className="relative group">
                                <pre className="sql-block sql-code p-5 text-sm font-mono overflow-x-auto">
                                    {showSqlModal}
                                </pre>
                                <button
                                    onClick={copyToClipboard}
                                    className="wb-primary absolute top-4 right-4 p-2.5"
                                >
                                    {copied ? <Check className="w-4.5 h-4.5" /> : <Clipboard className="w-4.5 h-4.5" />}
                                </button>
                            </div>

                            <div className={`mt-6 p-4 rounded-xl flex items-start gap-4 bg-[var(--wb-heat-weak)]`}>
                                <AlertTriangle className="w-6 h-6 text-[var(--wb-heat)] flex-shrink-0" />
                                <p className={`text-xs leading-relaxed text-[var(--wb-text)]`}>
                                    <strong>Caution:</strong> This action modifies your database schema or configuration.
                                    Always test in a staging environment before running on production.
                                    Ensure you have a recent backup available.
                                </p>
                            </div>
                        </div>
                        <div className={`p-5 flex justify-end gap-3 bg-[var(--wb-raised)] border-t border-[var(--wb-border)]`}>
                            <button
                                onClick={() => setShowSqlModal(null)}
                                className="px-5 py-2 rounded-xl text-sm font-bold text-[var(--wb-muted)] hover:text-[var(--wb-text)]"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
