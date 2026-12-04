"use client";

import { Save, Zap, Clock, Trash2 } from "lucide-react";
import { useState, useEffect } from "react";

interface SavedOptimization {
    id: string;
    query: string;
    suggestion: string;
    sql?: string;
    createdAt: string;
    tier: "verified" | "estimated" | "advisory";
}

export default function SavedPage() {
    const [saved, setSaved] = useState<SavedOptimization[]>([]);
    const [loading, setLoading] = useState(true);

    const apiUrl = import.meta.env.VITE_API_URL || "";

    useEffect(() => {
        fetchSaved();
    }, []);

    const fetchSaved = async () => {
        try {
            const res = await fetch(`${apiUrl}/api/optimizations/saved`);
            if (res.ok) {
                const data = await res.json();
                setSaved(data);
            }
        } catch (e) {
            console.error("Failed to fetch saved optimizations:", e);
        } finally {
            setLoading(false);
        }
    };

    const deleteSaved = async (id: string) => {
        try {
            await fetch(`${apiUrl}/api/optimizations/saved/${id}`, { method: "DELETE" });
            setSaved(saved.filter(s => s.id !== id));
        } catch (e) {
            console.error("Failed to delete:", e);
        }
    };

    const getTierBadge = (tier: string) => {
        switch (tier) {
            case "verified":
                return <span className="wb-pill" data-tone="positive">Verified</span>;
            case "estimated":
                return <span className="wb-pill" data-tone="heat">Estimated</span>;
            default:
                return <span className="wb-pill">Advisory</span>;
        }
    };

    return (
        <>
            <div className="space-y-6">
                <div className="flex items-center justify-between">
                    <h1 className="text-2xl font-bold text-[var(--wb-text)]">
                        <Save className="inline-block w-6 h-6 mr-2 -mt-1" />
                        Saved Optimizations
                    </h1>
                </div>

                {loading ? (
                    <div className="flex justify-center py-12">
                        <div className="w-6 h-6 border-2 border-[var(--wb-faint)] border-t-transparent rounded-full animate-spin" />
                    </div>
                ) : saved.length === 0 ? (
                    <div className="text-center py-12 rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]">
                        <Zap className="w-12 h-12 mx-auto mb-4 text-[var(--wb-faint)] opacity-60" />
                        <p className="text-[var(--wb-muted)]">
                            No saved optimizations yet
                        </p>
                        <p className="text-sm mt-1 text-[var(--wb-muted)]">
                            Analyze queries and save the results to view them here
                        </p>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {saved.map((opt) => (
                            <div
                                key={opt.id}
                                className="p-4 rounded-xl border bg-[var(--wb-surface)] border-[var(--wb-border)]"
                            >
                                <div className="flex items-start justify-between mb-3">
                                    <div className="flex items-center gap-2">
                                        {getTierBadge(opt.tier)}
                                        <span className="text-xs text-[var(--wb-muted)]">
                                            <Clock className="inline-block w-3 h-3 mr-1" />
                                            {new Date(opt.createdAt).toLocaleDateString()}
                                        </span>
                                    </div>
                                    <button
                                        onClick={() => deleteSaved(opt.id)}
                                        className="p-1.5 text-[var(--wb-negative)] hover:bg-[var(--wb-negative-weak)] rounded"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>

                                <pre className="sql-block p-3 text-xs font-mono mb-3 overflow-x-auto text-[var(--wb-text)]">
                                    {opt.query.substring(0, 200)}...
                                </pre>

                                <p className="text-sm text-[var(--wb-muted)]">
                                    {opt.suggestion}
                                </p>

                                {opt.sql && (
                                    <pre className="sql-block mt-3 p-3 text-xs font-mono text-[var(--wb-text)]">
                                        {opt.sql}
                                    </pre>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </>
    );
}
