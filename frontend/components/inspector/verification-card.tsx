"use client";

import { ArrowRight, AlertTriangle, CheckCircle, Info, Zap } from "lucide-react";

interface VerificationResult {
    can_simulate: boolean;
    cost_before: number;
    cost_after: number;
    improvement_percent: number;
    index_used: boolean;
    error?: string;
}

interface VerificationCardProps {
    result: VerificationResult;
}

export function VerificationCard({ result }: VerificationCardProps) {
    if (result.error) {
        return (
            <div className="mt-4 p-4 rounded-lg flex items-start gap-3 bg-[var(--wb-negative-weak)]">
                <AlertTriangle className="w-4 h-4 mt-0.5 text-[var(--wb-negative)]" />
                <div className="flex-1">
                    <p className="text-xs font-bold uppercase mb-1 text-[var(--wb-negative)]">Simulation Error</p>
                    <p className="text-sm text-[var(--wb-text)]">{result.error}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="wb-surface mt-4 p-4 animate-in fade-in slide-in-from-top-2 duration-300">
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-[var(--wb-accent-text)]" />
                    <span className="text-xs font-bold uppercase tracking-widest text-[var(--wb-muted)]">
                        Sandbox Result
                    </span>
                </div>
                <span className="wb-pill" data-tone={result.index_used ? "positive" : "heat"}>
                    {result.index_used ? "Index Used" : "Index Ignored"}
                </span>
            </div>

            <div className="flex items-center justify-between gap-6">
                <div className="flex items-center gap-4 flex-1">
                    <div className="space-y-1">
                        <div className="text-[10px] uppercase font-semibold text-[var(--wb-muted)]">Baseline</div>
                        <div className="text-sm font-mono font-medium text-[var(--wb-muted)]">
                            {result.cost_before.toFixed(1)}
                        </div>
                    </div>

                    <ArrowRight className="w-4 h-4 text-[var(--wb-faint)]" />

                    <div className="space-y-1">
                        <div className="text-[10px] uppercase font-semibold text-[var(--wb-muted)]">Simulated</div>
                        <div className="text-sm font-mono font-bold text-[var(--wb-text)]">
                            {result.cost_after.toFixed(1)}
                        </div>
                    </div>
                </div>

                <div className="text-right">
                    <div className="text-[10px] uppercase font-bold mb-1 text-[var(--wb-muted)]">Improvement</div>
                    <div className={`text-2xl font-black ${result.improvement_percent > 0 ? "text-[var(--wb-positive)]" : "text-[var(--wb-faint)]"}`}>
                        {result.improvement_percent > 0 ? "▼" : ""} {result.improvement_percent.toFixed(1)}%
                    </div>
                </div>
            </div>

            {!result.index_used && (
                <div className="mt-4 p-3 rounded-lg flex items-start gap-2 bg-[var(--wb-heat-weak)]">
                    <Info className="w-3.5 h-3.5 mt-0.5 text-[var(--wb-heat)]" />
                    <p className="text-[11px] leading-relaxed text-[var(--wb-text)]">
                        The planner ignored this index. This usually means the table is too small for an index to be faster than a sequential scan, or the query is already optimal.
                    </p>
                </div>
            )}
        </div>
    );
}
