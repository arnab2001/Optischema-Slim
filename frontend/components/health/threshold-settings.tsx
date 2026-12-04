"use client";

import type * as React from "react";
import { useState, useEffect } from "react";
import { Settings, Shield, Activity, HardDrive, Search, Save, Loader2, Info } from "lucide-react";
import { toast } from "sonner";

interface HealthThresholds {
    bloat_min_size_mb: number;
    bloat_min_ratio_percent: number;
    index_unused_min_size_mb: number;
    query_slow_ms: number;
    query_high_impact_percent: number;
}

// Module scope on purpose: inline component definitions remount inputs on every
// keystroke and steal focus.
function Label({ children }: { children: React.ReactNode }) {
    return <label className="wb-eyebrow mb-1.5 block">{children}</label>;
}

function Input({ value, onChange, unit }: { value: number; onChange: (v: number) => void; unit: string }) {
    return (
        <div className="relative flex items-center">
            <input
                type="number"
                value={value}
                onChange={(e) => onChange(parseInt(e.target.value) || 0)}
                className="wb-control w-full pr-10 font-mono"
            />
            <span className="wb-faint pointer-events-none absolute right-3 font-mono text-2xs uppercase">{unit}</span>
        </div>
    );
}

function Slider({ value, onChange, min = 0, max = 100 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
    return (
        <div className="space-y-2">
            <input
                type="range"
                min={min}
                max={max}
                value={value}
                onChange={(e) => onChange(parseInt(e.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[var(--wb-sunken)] accent-[var(--wb-accent)]"
            />
            <div className="wb-faint flex justify-between font-mono text-2xs">
                <span>{min}%</span>
                <span className="font-semibold text-[var(--wb-accent-text)]">{value}%</span>
                <span>{max}%</span>
            </div>
        </div>
    );
}

export function ThresholdSettings() {
    const [config, setConfig] = useState<HealthThresholds>({
        bloat_min_size_mb: 100,
        bloat_min_ratio_percent: 20,
        index_unused_min_size_mb: 10,
        query_slow_ms: 100,
        query_high_impact_percent: 20
    });
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const apiUrl = import.meta.env.VITE_API_URL || "";

    useEffect(() => {
        fetchThresholds();
    }, []);

    const fetchThresholds = async () => {
        try {
            const res = await fetch(`${apiUrl}/api/health-thresholds`);
            if (res.ok) {
                const data = await res.json();
                setConfig(data);
            }
        } catch (e) {
            console.error("Failed to fetch thresholds:", e);
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            const res = await fetch(`${apiUrl}/api/health-thresholds`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(config),
            });
            if (res.ok) {
                toast.success("Health thresholds updated");
            } else {
                toast.error("Failed to update thresholds");
            }
        } catch (e) {
            toast.error("An error occurred while saving");
        } finally {
            setSaving(false);
        }
    };

    if (loading) return null;

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold flex items-center gap-2 text-[var(--wb-text)]">
                    <Activity className="w-5 h-5 text-[var(--wb-accent-text)]" />
                    Health Thresholds
                </h2>
                <div className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-widest bg-[var(--wb-raised)] text-[var(--wb-muted)]">
                    Diagnostic Profile
                </div>
            </div>

            {/* Storage Section */}
            <div className="p-5 rounded-xl border space-y-6 bg-[var(--wb-surface)] border-[var(--wb-border)]">
                <div className="flex items-center gap-2 border-b pb-3 border-[var(--wb-border)]">
                    <HardDrive className="w-4 h-4 text-[var(--wb-faint)]" />
                    <span className="text-xs font-bold uppercase tracking-widest text-[var(--wb-muted)]">Storage & Bloat</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <Label>Min Table Size to Alert</Label>
                        <Input
                            value={config.bloat_min_size_mb}
                            onChange={(v) => setConfig({ ...config, bloat_min_size_mb: v })}
                            unit="MB"
                        />
                        <p className="text-[10px] text-[var(--wb-faint)] leading-relaxed italic">
                            Ignore bloat on small tables. Recommended: 100MB+ for production.
                        </p>
                    </div>

                    <div className="space-y-4">
                        <Label>Min Bloat Ratio</Label>
                        <Slider
                            value={config.bloat_min_ratio_percent}
                            onChange={(v) => setConfig({ ...config, bloat_min_ratio_percent: v })}
                        />
                        <p className="text-[10px] text-[var(--wb-faint)] leading-relaxed italic">
                            Alert when dead tuples exceed this percentage of total tuples.
                        </p>
                    </div>
                </div>

                <div className="pt-2">
                    <Label>Min Unused Index Size</Label>
                    <div className="flex gap-4 items-center">
                        <div className="w-32">
                            <Input
                                value={config.index_unused_min_size_mb}
                                onChange={(v) => setConfig({ ...config, index_unused_min_size_mb: v })}
                                unit="MB"
                            />
                        </div>
                        <p className="text-[10px] text-[var(--wb-faint)] flex-1 italic">
                            Don't flag indexes smaller than this (e.g., PKs on empty tables).
                        </p>
                    </div>
                </div>
            </div>

            {/* Performance Section */}
            <div className="p-5 rounded-xl border space-y-6 bg-[var(--wb-surface)] border-[var(--wb-border)]">
                <div className="flex items-center gap-2 border-b pb-3 border-[var(--wb-border)]">
                    <Search className="w-4 h-4 text-[var(--wb-faint)]" />
                    <span className="text-xs font-bold uppercase tracking-widest text-[var(--wb-muted)]">Query Performance</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                        <Label>Slow Query Threshold</Label>
                        <Input
                            value={config.query_slow_ms}
                            onChange={(v) => setConfig({ ...config, query_slow_ms: v })}
                            unit="MS"
                        />
                        <p className="text-[10px] text-[var(--wb-faint)] leading-relaxed italic">
                            Queries taking longer than this are flagged as "Slow".
                        </p>
                    </div>

                    <div className="space-y-4">
                        <Label>High Impact Threshold</Label>
                        <Slider
                            value={config.query_high_impact_percent}
                            onChange={(v) => setConfig({ ...config, query_high_impact_percent: v })}
                        />
                        <p className="text-[10px] text-[var(--wb-faint)] leading-relaxed italic">
                            Flag queries consuming more than this % of total DB execution time.
                        </p>
                    </div>
                </div>
            </div>

            {/* Context Note */}
            <div className="p-4 rounded-lg flex gap-3 bg-[var(--wb-accent-weak)]">
                <Info className="w-4 h-4 text-[var(--wb-accent-text)] shrink-0 mt-0.5" />
                <p className="text-[11px] leading-relaxed text-[var(--wb-muted)]">
                    <span className="font-bold">Pro-tip:</span> These thresholds only affect the <span className="text-[var(--wb-accent-text)] font-bold">Health Doctor</span> scan results. Real-time metrics on the main dashboard will still show all raw data, but the health score and automated triage will follow these "Profile" rules.
                </p>
            </div>

            <button
                onClick={handleSave}
                disabled={saving}
                className="wb-primary w-full py-3 font-bold justify-center gap-2"
            >
                {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                    <Save className="w-4 h-4" />
                )}
                Save Diagnostic Profile
            </button>
        </div>
    );
}
