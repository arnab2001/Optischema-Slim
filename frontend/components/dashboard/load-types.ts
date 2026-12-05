export const dimensions = [
  ["waits", "Waits"], ["sql", "SQL"], ["hosts", "Hosts"], ["users", "Users"],
  ["session_types", "Session types"], ["applications", "Applications"], ["databases", "Databases"],
] as const;
export type Dimension = typeof dimensions[number][0];
export const dimensionLabel = (dimension: Dimension) => dimensions.find(([key]) => key === dimension)![1];
export type LoadFilter = { dimension: Dimension; value: string; label: string } | null;
export type LoadSeries = { key: string; label: string; text?: string; wait_class?: string };
export type LoadBucket = { start: number; samples: number; aas: Record<string, number> | null; peak: number | null };
export type Load = {
  target: string; interval_seconds: number; max_connections: number | null; reads_all_sessions: boolean | null;
  series: LoadSeries[]; buckets: LoadBucket[]; latest: Record<string, number>; latest_at: number | null; total_aas: number;
};
export type TopRow = {
  key: string; label: string; text?: string; query_id?: string | null; aas: number; by_wait_class: Record<string, number>;
  calls_per_sec?: number | null; rows_per_sec?: number | null; avg_latency_ms?: number | null;
};
export type TopLoad = { rows: TopRow[]; ticks: number; rates_available: boolean; rates_note: string | null };
export const waitColors: Record<string, string> = {
  CPU: "#29975d", IO: "#3984cf", Lock: "#d64b50", LWLock: "#d48830", IPC: "#9966cc",
  Client: "#808891", Timeout: "#269e9c", Activity: "#85946c", BufferPin: "#aa8292", Extension: "#8a8bb0",
};
const palette = ["#3984cf", "#29975d", "#d48830", "#9966cc", "#d64b50", "#269e9c", "#b576a3", "#7f8f38"];
export const waitColor = (name: string) => waitColors[name] ?? "#889694";
export function seriesColor(series: LoadSeries, index: number, all: LoadSeries[]) {
  if (series.key === "other") return "#808891";
  if (!series.wait_class) return palette[index % palette.length];
  const peers = all.filter(s => s.wait_class === series.wait_class);
  const shade = peers.findIndex(s => s.key === series.key);
  const base = waitColor(series.wait_class);
  if (shade <= 0) return base;
  const amount = (shade % 2 ? 1 : -1) * Math.ceil(shade / 2) * 22;
  return "#" + [1, 3, 5].map(offset => Math.max(0, Math.min(255, parseInt(base.slice(offset, offset + 2), 16) + amount)).toString(16).padStart(2, "0")).join("");
}
