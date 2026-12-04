import { useState } from "react";
import {
    AlertTriangle,
    Database,
    Settings,
    Activity,
    ArrowRight,
    Eye,
    Play,
    ChevronDown,
    ChevronUp,
    Clipboard,
    Check,
    ArrowUpRight,
    Terminal,
    Info,
    ShoppingCart
} from "lucide-react";
import { useCartStore } from "@/store/cartStore";
import { toast } from "sonner";

interface Issue {
    type: "QUERY" | "CONFIG" | "SCHEMA" | "SYSTEM";
    severity: "CRITICAL" | "WARNING" | "INFO";
    title: string;
    description: string;
    action_payload: string;
}

interface IssueCardProps {
    issue: Issue;
    extraData?: any;
    onAction: (issue: Issue) => void;
}

function IssueCartButton({ idxObj }: { idxObj: any }) {
    const { addItem } = useCartStore();
    const sql = idxObj.recommendation || `DROP INDEX CONCURRENTLY ${idxObj.schema}.${idxObj.index}`;
    const inCart = useCartStore((s) => s.isInCart(sql));

    return (
        <button
            onClick={() => {
                if (!inCart) {
                    addItem({
                        id: crypto.randomUUID(),
                        type: "drop",
                        sql,
                        description: `Drop unused index ${idxObj.index}`,
                        table: idxObj.table || "",
                        estimatedImprovement: undefined,
                        source: "health",
                    });
                }
            }}
            className={`p-1 transition-colors ${
                inCart ? "text-[var(--wb-accent-text)] cursor-default" : "text-[var(--wb-faint)] hover:text-[var(--wb-accent-text)]"
            }`}
            title={inCart ? "Already in cart" : "Add to Cart"}
        >
            {inCart ? <Check className="w-3.5 h-3.5" /> : <ShoppingCart className="w-3.5 h-3.5" />}
        </button>
    );
}

export function IssueCard({ issue, extraData, onAction }: IssueCardProps) {
    const [isExpanded, setIsExpanded] = useState(false);
    const [showFullSql, setShowFullSql] = useState(false);
    const [copied, setCopied] = useState(false);

    const formatBytes = (bytes: number) => {
        if (bytes === 0) return "0 B";
        const k = 1024;
        const dm = bytes < k * 100 ? 2 : 1;
        const sizes = ["B", "KB", "MB", "GB", "TB"];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
    };

    const handleCopy = (text: string, label: string) => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        toast.success(`${label} copied to clipboard`);
        setTimeout(() => setCopied(false), 2000);
    };

    // Icon & Color mapping
    const getIcon = () => {
        switch (issue.type) {
            case "QUERY": return Activity;
            case "CONFIG": return Settings;
            case "SCHEMA": return Database;
            default: return AlertTriangle;
        }
    };

    const getStatusColor = () => {
        switch (issue.severity) {
            case "CRITICAL": return "text-[var(--wb-negative)]";
            case "WARNING": return "text-[var(--wb-heat)]";
            case "INFO": return "text-[var(--wb-accent-text)]";
            default: return "text-[var(--wb-muted)]";
        }
    };

    const getStatusBg = () => {
        switch (issue.severity) {
            case "CRITICAL": return "bg-[var(--wb-negative-weak)]";
            case "WARNING": return "bg-[var(--wb-heat-weak)]";
            case "INFO": return "bg-[var(--wb-accent-weak)]";
            default: return "bg-[var(--wb-raised)]";
        }
    };

    const Icon = getIcon();
    const statusColor = getStatusColor();
    const statusBg = getStatusBg();

    const renderTitle = () => {
        const parts = issue.title.split("'");
        if (parts.length >= 3) {
            return (
                <>
                    {parts[0]}
                    <span className="font-mono bg-[var(--wb-raised)] px-1.5 py-0.5 rounded text-[var(--wb-accent-text)]">
                        {parts[1]}
                    </span>
                    {parts.slice(2).join("'")}
                </>
            );
        }
        return issue.title;
    };

    return (
        <div className="group rounded-xl border transition-colors duration-200 overflow-hidden bg-[var(--wb-surface)] border-[var(--wb-border)] hover:border-[var(--wb-border-strong)]">
            <div className="flex items-center gap-3 p-3 transition-colors hover:bg-[var(--wb-raised)] cursor-pointer" onClick={() => setIsExpanded(!isExpanded)}>
                {/* Icon Box */}
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${statusBg} ${statusColor}`}>
                    <Icon className="w-4.5 h-4.5" />
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                        <h4 className="text-sm font-bold truncate text-[var(--wb-text)]">
                            {renderTitle()}
                        </h4>
                        {issue.severity === "CRITICAL" && (
                            <span className="text-[9px] font-black bg-[var(--wb-negative-weak)] text-[var(--wb-negative)] px-1.5 py-0.5 rounded-sm tracking-tighter">CRITICAL</span>
                        )}
                    </div>
                    <p className="text-[11px] truncate text-[var(--wb-muted)]">
                        {issue.description}
                    </p>
                </div>

                {/* Expansion Toggle */}
                <div className="flex items-center">
                    <div className={`p-1.5 rounded-lg transition-colors text-[var(--wb-faint)] group-hover:text-[var(--wb-text)]`}>
                        {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </div>
                </div>
            </div>

            {/* Expanded Content */}
            {isExpanded && (
                <div className={`bg-[var(--wb-sunken)] border-t border-[var(--wb-border)] animate-in slide-in-from-top-2 duration-200`}>
                    <div className="p-4 space-y-4">

                        {/* 1. High Impact Query */}
                        {issue.type === "QUERY" && extraData && (
                            <>
                                {/* Top Row: Evidence */}
                                <div className="grid grid-cols-3 gap-4">
                                    <div className="bg-[var(--wb-surface)] p-2 rounded border border-[var(--wb-border)]">
                                        <span className="text-[10px] uppercase font-bold tracking-wider block mb-1 text-[var(--wb-muted)]">Call Count</span>
                                        <span className={`text-sm font-mono font-bold tabular-nums text-[var(--wb-text)]`}>
                                            {extraData.calls?.toLocaleString()}
                                            <span className="text-[10px] ml-1.5 font-normal text-[var(--wb-faint)]">{extraData.calls > 1000 ? "(Spam?)" : ""}</span>
                                        </span>
                                    </div>
                                    <div className="bg-[var(--wb-surface)] p-2 rounded border border-[var(--wb-border)]">
                                        <span className="text-[10px] uppercase font-bold tracking-wider block mb-1 text-[var(--wb-muted)]">Mean Time</span>
                                        <span className={`text-sm font-mono font-bold tabular-nums ${extraData.mean_exec_time > 100 ? "text-[var(--wb-negative)]" : "text-[var(--wb-text)]"}`}>
                                            {extraData.mean_exec_time?.toFixed(1)}ms
                                            {extraData.mean_exec_time > 100 ? <span className="text-[10px] ml-1.5 font-normal text-[var(--wb-faint)]">(Slow)</span> : ""}
                                        </span>
                                    </div>
                                    <div className="bg-[var(--wb-surface)] p-2 rounded border border-[var(--wb-border)]">
                                        <span className="text-[10px] uppercase font-bold tracking-wider block mb-1 text-[var(--wb-muted)]">Rows</span>
                                        <span className={`text-sm font-mono font-bold tabular-nums text-[var(--wb-text)]`}>
                                            {extraData.rows?.toLocaleString()}
                                            <span className="text-[10px] ml-1.5 font-normal text-[var(--wb-faint)]">{extraData.rows > 1000 ? "(Bulk?)" : ""}</span>
                                        </span>
                                    </div>
                                </div>

                                {/* Middle Row: The Code */}
                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[10px] uppercase font-bold tracking-widest text-[var(--wb-muted)]">SQL Snippet</span>
                                        <button
                                            onClick={() => setShowFullSql(!showFullSql)}
                                            className="wb-link text-[10px] font-bold"
                                        >
                                            {showFullSql ? "Show Less" : "Show Full"}
                                        </button>
                                    </div>
                                    <div className="relative group/code">
                                        <pre className={`sql-block sql-code font-mono text-[11px] p-3 transition-all duration-300 overflow-x-auto whitespace-pre-wrap ${showFullSql ? "max-h-[300px]" : "max-h-24"}`}>
                                            {extraData.query}
                                        </pre>
                                        <button
                                            onClick={() => handleCopy(extraData.query, "SQL")}
                                            className="absolute top-2 right-2 p-1.5 bg-[var(--wb-raised)] hover:bg-[var(--wb-surface)] text-[var(--wb-muted)] rounded opacity-0 group-hover/code:opacity-100 transition-opacity"
                                        >
                                            <Clipboard className="w-3 h-3" />
                                        </button>
                                    </div>
                                </div>

                                {/* Bottom Row: Actions */}
                                <div className="flex items-center gap-3 mt-4">
                                    <button
                                        onClick={() => onAction(issue)}
                                        className="wb-primary flex-1 justify-center gap-2 py-2 px-4 text-xs font-bold"
                                    >
                                        <Activity className="w-3.5 h-3.5" />
                                        Analyze Plan
                                        <ArrowUpRight className="w-3 h-3" />
                                    </button>
                                    <button
                                        onClick={() => handleCopy(issue.action_payload, "Query ID")}
                                        className="wb-control py-2 px-4 text-xs font-bold gap-2"
                                    >
                                        <Terminal className="w-3.5 h-3.5" />
                                        Copy QID
                                    </button>
                                </div>
                            </>
                        )}

                        {/* 2. Table Bloat */}
                        {issue.type === "SCHEMA" && issue.title.toLowerCase().includes("bloat") && extraData && (
                            <>
                                {Array.isArray(extraData) ? (
                                    <div className="space-y-3">
                                        <span className="text-[10px] uppercase font-bold tracking-widest text-[var(--wb-muted)]">Tables with High Bloat</span>
                                        <div className="rounded-lg border overflow-hidden border-[var(--wb-border)]">
                                            <table className="w-full text-[11px] font-mono">
                                                <thead className="bg-[var(--wb-raised)] text-[var(--wb-muted)] border-b border-[var(--wb-border)]">
                                                    <tr>
                                                        <th className="px-3 py-2 text-left font-bold">Table</th>
                                                        <th className="px-3 py-2 text-right font-bold">Dead Ratio</th>
                                                        <th className="px-3 py-2 text-right font-bold">Wasted</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-[var(--wb-border)]">
                                                    {extraData.map((b, idx) => (
                                                        <tr key={idx} className="bg-[var(--wb-surface)] hover:bg-[var(--wb-raised)] transition-colors">
                                                            <td className={`px-3 py-2 font-bold text-[var(--wb-accent-text)]`}>{b.table}</td>
                                                            <td className={`px-3 py-2 text-right font-bold ${b.dead_ratio > 30 ? "text-[var(--wb-negative)]" : "text-[var(--wb-text)]"}`}>{b.dead_ratio}%</td>
                                                            <td className="px-3 py-2 text-right text-[var(--wb-muted)]">{formatBytes(b.total_bytes * (b.dead_ratio / 100))}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        {/* Single Table View (existing) */}
                                        <div className="space-y-2">
                                            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--wb-muted)]">
                                                <span>Tuples Distribution</span>
                                                <div className="flex gap-3">
                                                    <div className="flex items-center gap-1.5"><div className="w-1.5 h-1.5 rounded-full bg-[var(--wb-border-strong)]" /> Live</div>
                                                    <div className="flex items-center gap-1.5"><div className="w-1.5 h-1.5 rounded-full bg-[var(--wb-negative)]" /> Dead (Bloat)</div>
                                                </div>
                                            </div>
                                            <div className={`w-full h-2.5 rounded-full overflow-hidden flex ring-1 bg-[var(--wb-sunken)] ring-[var(--wb-border)]`}>
                                                <div style={{ width: `${100 - extraData.dead_ratio}%` }} className="bg-[var(--wb-border-strong)] transition-all duration-1000" />
                                                <div style={{ width: `${extraData.dead_ratio}%` }} className="bg-[var(--wb-negative)] transition-all duration-1000" />
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-3 gap-4 text-[11px] font-mono">
                                            <div className="bg-[var(--wb-surface)] border-[var(--wb-border)] p-2.5 rounded border">
                                                <span className="text-[var(--wb-muted)] block text-[9px] uppercase font-bold tracking-wider mb-1">Wasted Space</span>
                                                <span className="text-[var(--wb-negative)] font-bold text-sm">
                                                    {extraData.total_bytes ? formatBytes(extraData.total_bytes * (extraData.dead_ratio / 100)) : "Checking..."}
                                                </span>
                                            </div>
                                            <div className="bg-[var(--wb-surface)] border-[var(--wb-border)] p-2.5 rounded border">
                                                <span className="text-[var(--wb-muted)] block text-[9px] uppercase font-bold tracking-wider mb-1">Dead Tuples</span>
                                                <span className={`text-[var(--wb-text)] font-bold text-sm`}>{extraData.dead_tuples?.toLocaleString()} <span className="text-[10px] opacity-50 font-normal">({extraData.dead_ratio}%)</span></span>
                                            </div>
                                            <div className="bg-[var(--wb-surface)] border-[var(--wb-border)] p-2.5 rounded border">
                                                <span className="text-[var(--wb-muted)] block text-[9px] uppercase font-bold tracking-wider mb-1">Last Vacuum</span>
                                                <span className="text-[var(--wb-heat)] font-bold text-sm">{extraData.last_autovacuum ? "3 days ago" : "Never"}</span>
                                            </div>
                                        </div>

                                        <div className="space-y-1.5">
                                            <span className="text-[10px] uppercase font-bold tracking-widest text-[var(--wb-muted)]">Recommended Fix</span>
                                            <div className="flex items-center gap-3 rounded-lg p-2.5 border group/fix bg-[var(--wb-surface)] border-[var(--wb-border)]">
                                                <code className={`text-[11px] font-mono flex-1 truncate text-[var(--wb-accent-text)]`}>
                                                    {extraData.recommendation}
                                                </code>
                                                <button
                                                    onClick={() => handleCopy(extraData.recommendation, "Fix SQL")}
                                                    className="h-7 w-7 flex items-center justify-center rounded transition-colors bg-[var(--wb-raised)] hover:bg-[var(--wb-sunken)] text-[var(--wb-muted)]"
                                                >
                                                    <Clipboard className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                    </>
                                )}
                            </>
                        )}

                        {/* 3. Unused Indexes */}
                        {issue.type === "SCHEMA" && issue.title.toLowerCase().includes("index") && extraData && (
                            <div className="space-y-3">
                                <span className="text-[10px] uppercase font-bold tracking-widest text-[var(--wb-muted)]">Unused Index Candidates</span>
                                <div className="rounded-lg border overflow-hidden border-[var(--wb-border)]">
                                    <table className="w-full text-[11px] font-mono">
                                        <thead className="bg-[var(--wb-raised)] text-[var(--wb-muted)] border-b border-[var(--wb-border)]">
                                            <tr>
                                                <th className="px-3 py-2 text-left font-bold">Index Name</th>
                                                <th className="px-3 py-2 text-right font-bold">Size</th>
                                                <th className="px-3 py-2 text-right font-bold">Scans</th>
                                                <th className="px-3 py-2 w-10"></th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[var(--wb-border)]">
                                            {(Array.isArray(extraData) ? extraData : [extraData]).map((idxObj, idx) => (
                                                <tr key={idx} className="bg-[var(--wb-surface)] hover:bg-[var(--wb-raised)] transition-colors">
                                                    <td className={`px-3 py-2 font-bold truncate max-w-[140px] text-[var(--wb-accent-text)]`}>{idxObj.index}</td>
                                                    <td className={`px-3 py-2 text-right text-[var(--wb-text)]`}>{idxObj.size}</td>
                                                    <td className={`px-3 py-2 text-right font-bold text-[var(--wb-negative)]`}>{idxObj.scans}</td>
                                                    <td className="px-3 py-2 text-center">
                                                        <div className="flex items-center gap-1 justify-center">
                                                            <IssueCartButton idxObj={idxObj} />
                                                            <button
                                                                onClick={() => handleCopy(idxObj.recommendation || `DROP INDEX CONCURRENTLY ${idxObj.schema}.${idxObj.index}`, "Drop SQL")}
                                                                className={`p-1 transition-colors text-[var(--wb-faint)] hover:text-[var(--wb-negative)]`}
                                                                title="Copy DROP SQL"
                                                            >
                                                                <Clipboard className="w-3.5 h-3.5" />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {/* 4. Config Issue */}
                        {issue.type === "CONFIG" && extraData && (
                            <div className="space-y-4">
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="bg-[var(--wb-negative-weak)] border-transparent p-3 rounded-lg border">
                                        <span className={`text-[9px] uppercase font-black tracking-tighter mb-1 block text-[var(--wb-negative)] opacity-80`}>Current Value</span>
                                        <span className={`text-lg font-mono font-black tabular-nums text-[var(--wb-negative)]`}>
                                            {Array.isArray(extraData) ? extraData[0].current_value : extraData.current_value}
                                        </span>
                                    </div>
                                    <div className="bg-[var(--wb-accent-weak)] border-transparent p-3 rounded-lg border">
                                        <span className={`text-[9px] uppercase font-black tracking-tighter mb-1 block text-[var(--wb-accent-text)] opacity-80`}>Recommended</span>
                                        <span className={`text-lg font-mono font-black tabular-nums text-[var(--wb-accent-text)]`}>
                                            {Array.isArray(extraData) ? 'Optimized' : (extraData.setting === 'work_mem' ? '16MB+' : extraData.setting === 'shared_buffers' ? '1GB+' : 'Optimized')}
                                        </span>
                                    </div>
                                </div>

                                <div className="bg-[var(--wb-raised)] border-[var(--wb-border)] p-3 rounded-lg border">
                                    <div className="flex items-start gap-2">
                                        <Info className={`w-4 h-4 mt-0.5 flex-shrink-0 text-[var(--wb-accent-text)]`} />
                                        <p className="text-[11px] leading-relaxed text-[var(--wb-muted)]">
                                            <span className={`font-bold uppercase text-[9px] mr-1.5 text-[var(--wb-accent-text)]`}>Context:</span>
                                            {Array.isArray(extraData)
                                                ? "Multiple configuration issues detected. Review the specific settings for optimal performance."
                                                : (extraData.setting === 'work_mem'
                                                    ? "Your workload involves heavy sorting; 4MB causes disk spills which drastically increase query latency."
                                                    : extraData.recommendation)
                                            }
                                        </p>
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <span className="text-[10px] uppercase font-bold tracking-widest text-[var(--wb-muted)]">Apply Configuration Fix</span>
                                    <div className="flex items-center gap-3 rounded-lg p-2.5 border group/fix bg-[var(--wb-surface)] border-[var(--wb-border)]">
                                        <code className={`text-[11px] font-mono flex-1 truncate text-[var(--wb-accent-text)]`}>
                                            {Array.isArray(extraData)
                                                ? "/* Multiple fixes needed */"
                                                : `ALTER SYSTEM SET ${extraData.setting} = ...; SELECT pg_reload_conf();`
                                            }
                                        </code>
                                        <button
                                            onClick={() => {
                                                const setting = Array.isArray(extraData) ? "config" : extraData.setting;
                                                const val = Array.isArray(extraData) ? "" : (extraData.setting === 'work_mem' ? '16MB' : '1GB');
                                                handleCopy(`ALTER SYSTEM SET ${setting} = '${val}'; SELECT pg_reload_conf();`, "Fix SQL");
                                            }}
                                            className="p-1.5 rounded transition-colors bg-[var(--wb-raised)] hover:bg-[var(--wb-sunken)] text-[var(--wb-muted)]"
                                        >
                                            <Clipboard className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* AI Reasoning (if triage data available) */}
                        {extraData?.reasoning && (
                            <details className="group">
                                <summary className="wb-link text-xs cursor-pointer font-medium">
                                    AI Analysis
                                </summary>
                                <div className={`mt-1.5 p-2.5 rounded-lg text-xs leading-relaxed bg-[var(--wb-raised)] text-[var(--wb-muted)]`}>
                                    {extraData.reasoning}
                                    {extraData.confidence_factors && extraData.confidence_factors.length > 0 && (
                                        <ul className="mt-2 space-y-1">
                                            {extraData.confidence_factors.map((factor: string, i: number) => (
                                                <li key={i} className="flex items-start gap-1.5">
                                                    <span className="text-[var(--wb-faint)] mt-0.5 flex-shrink-0">&#x2713;</span>
                                                    {factor}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            </details>
                        )}

                        {/* Fallback for other issues */}
                        {!extraData && (
                            <p className={`text-xs leading-relaxed text-[var(--wb-muted)]`}>
                                {issue.description}
                            </p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
