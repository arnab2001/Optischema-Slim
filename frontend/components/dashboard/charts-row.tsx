"use client";

import { useAppStore } from "@/store/appStore";
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    PieChart,
    Pie,
    Cell,
    Legend
} from "recharts";
import { formatDuration } from "@/lib/format";
import { calculateDashboardStats, QueryMetric } from "@/lib/dashboard-math";
import { useMemo } from "react";
import { chartTheme, tooltipStyle } from "@/lib/chart-theme";

interface ChartsRowProps {
    metrics: QueryMetric[];
}

export function ChartsRow({ metrics }: ChartsRowProps) {
    const { theme } = useAppStore();
    const isDark = theme === "dark";

    const stats = useMemo(() => calculateDashboardStats(metrics), [metrics]);
    const t = chartTheme(isDark);

    const cardClass = "wb-rule min-w-0 rounded-lg border bg-[var(--wb-surface)] p-3";

    const textClass = isDark ? "text-slate-400" : "text-slate-500";
    const titleClass = "wb-eyebrow mb-3";

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {/* Chart A: Latency Buckets */}
            <div className={cardClass}>
                <h3 className={titleClass}>Queries by mean execution time</h3>
                <div className="h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={stats.latencyHistogram}>
                            <CartesianGrid strokeDasharray="3 3" stroke={t.grid} vertical={false} />
                            <XAxis
                                dataKey="label"
                                stroke={t.axis}
                                fontSize={10}
                                tickLine={false}
                                axisLine={false}
                            />
                            <YAxis
                                stroke={t.axis}
                                fontSize={10}
                                tickLine={false}
                                axisLine={false}
                            />
                            <Tooltip
                                cursor={{ fill: t.cursor }}
                                contentStyle={tooltipStyle(isDark)}
                            />
                            <Bar dataKey="count" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                                {stats.latencyHistogram.map((entry, index) => (
                                    <Cell key={`cell-${index}`} fill={entry.fill} />
                                ))}
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </div>

            {/* Chart B: Load Split */}
            <div className={cardClass}>
                <h3 className={titleClass}>Sampled calls by statement type</h3>
                <div className="h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                            <Pie
                                data={stats.loadSplit}
                                cx="50%"
                                cy="50%"
                                innerRadius={40}
                                outerRadius={70}
                                paddingAngle={2}
                                stroke="none"
                                isAnimationActive={false}
                                dataKey="value"
                            >
                                {stats.loadSplit.map((entry, index) => (
                                    <Cell key={`cell-${index}`} fill={entry.fill} />
                                ))}
                            </Pie>
                            <Tooltip
                                contentStyle={tooltipStyle(isDark)}
                            />
                            <Legend
                                verticalAlign="bottom"
                                height={36}
                                iconType="circle"
                                formatter={(value) => <span className={`text-xs ${textClass}`}>{value}</span>}
                            />
                        </PieChart>
                    </ResponsiveContainer>
                </div>
            </div>

            {/* Chart C: Time Consumed */}
            <div className={cardClass}>
                <h3 className={titleClass}>Sampled time by first relation (estimate)</h3>
                <div className="h-48 w-full overflow-y-auto pr-2">
                    {stats.timeConsumed.length > 0 ? (
                        <div className="space-y-3">
                            {(() => {
                                const maxVal = Math.max(...stats.timeConsumed.map(d => d.value));
                                return stats.timeConsumed.map((item, i) => (
                                    <div key={i} className="w-full">
                                        <div className="flex justify-between text-xs mb-1">
                                            <span className={`font-medium ${isDark ? "text-slate-300" : "text-slate-700"}`}>
                                                {item.name}
                                            </span>
                                            <span className={`font-mono ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                                                {formatDuration(item.value)}
                                            </span>
                                        </div>
                                        <div className={`w-full h-2 rounded-full ${isDark ? "bg-slate-700" : "bg-slate-100"}`}>
                                            <div
                                                className="h-full rounded-full bg-[var(--wb-heat-bar)] transition-[width] duration-300"
                                                style={{ width: `${(item.value / maxVal) * 100}%` }}
                                            />
                                        </div>
                                    </div>
                                ));
                            })()}
                        </div>
                    ) : (
                        <div className="h-full flex items-center justify-center text-xs text-slate-500">
                            No table data available
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
