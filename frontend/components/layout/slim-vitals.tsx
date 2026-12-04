"use client";

import { useAppStore } from "@/store/appStore";
import { useConnectionStore } from "@/store/connectionStore";
import { useEffect, useState } from "react";
import type * as React from "react";

interface MetricStatus {
    value: number | null;
    status: "ok" | "insufficient_data" | "disabled";
}

interface Vitals {
    qps: MetricStatus;
    cache_hit_ratio: MetricStatus;
    active_connections: MetricStatus;
    max_connections: MetricStatus;
}

export function SlimVitals() {
    const { isConnected } = useConnectionStore();
    const { isLiveMode } = useAppStore();
    const [vitals, setVitals] = useState<Vitals | null>(null);

    const fetchData = async () => {
        if (!isConnected) return;
        const apiUrl = import.meta.env.VITE_API_URL || "";
        try {
            const res = await fetch(`${apiUrl}/api/metrics/vitals`);
            if (res.ok) {
                const data = await res.json();
                setVitals(data);
            }
        } catch (e) {
            console.error("Failed to fetch slim vitals:", e);
        }
    };

    useEffect(() => {
        fetchData();

        // Listen for refresh events
        const handleRefresh = () => fetchData();
        window.addEventListener("optischema:refresh", handleRefresh);

        let interval: NodeJS.Timeout | null = null;
        if (isLiveMode && isConnected) {
            interval = setInterval(fetchData, 30000);
        }

        return () => {
            window.removeEventListener("optischema:refresh", handleRefresh);
            if (interval) clearInterval(interval);
        };
    }, [isConnected, isLiveMode]);

    if (!isConnected || !vitals) return null;

    // Tone follows the token meanings: positive = healthy, heat = watch it, negative = act.
    const cacheTone = (val: number | null) =>
        val === null ? "wb-faint" : val >= 99 ? "text-[var(--wb-positive)]" : val >= 90 ? "text-[var(--wb-heat)]" : "text-[var(--wb-negative)]";
    const connTone = (active: number, max: number) => {
        const percent = (active / max) * 100;
        return percent > 80 ? "text-[var(--wb-negative)]" : percent > 50 ? "text-[var(--wb-heat)]" : "";
    };
    const qps = vitals.qps.status === "ok" && vitals.qps.value != null ? vitals.qps.value.toFixed(1) : "–";
    const cache = vitals.cache_hit_ratio.value;
    const active = vitals.active_connections.value ?? 0;
    const max = vitals.max_connections.value ?? 100;

    const cell = (label: string, value: React.ReactNode, title: string, tone = "") => (
        <div className="flex items-baseline gap-1.5 px-3 first:pl-0 last:pr-0" title={title}>
            <span className="wb-faint text-2xs uppercase tracking-wide">{label}</span>
            <span className={`font-mono text-xs font-medium tabular-nums ${tone}`}>{value}</span>
        </div>
    );

    return (
        <div className="mr-1 hidden items-center divide-x divide-[var(--wb-border)] lg:flex" aria-label="Database vitals">
            {cell("qps", qps, "Average queries per second since statistics reset or server start.")}
            {cell("cache", cache == null ? "–" : `${cache.toFixed(1)}%`, "Shared buffer cache hit ratio. Below 99% means reads are going to disk.", cacheTone(cache))}
            {cell("conn", <>{active}<span className="wb-faint">/{max}</span></>, "Active connections out of max_connections.", connTone(active, max))}
        </div>
    );
}
