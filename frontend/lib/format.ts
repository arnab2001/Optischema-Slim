/** Human-scale durations. 51932673 ms reads as "14.4 h"; the exact value goes in a title. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms)) return "–";
  const abs = Math.abs(ms);
  if (abs < 1) return `${ms.toFixed(2)} ms`;
  if (abs < 1000) return `${ms.toFixed(abs < 10 ? 1 : 0)} ms`;
  if (abs < 60_000) return `${(ms / 1000).toFixed(abs < 10_000 ? 2 : 1)} s`;
  if (abs < 3_600_000) return `${(ms / 60_000).toFixed(1)} min`;
  return `${(ms / 3_600_000).toFixed(1)} h`;
}

export function formatCount(n: number): string {
  if (!Number.isFinite(n)) return "–";
  if (Math.abs(n) < 10_000) return n.toLocaleString();
  return new Intl.NumberFormat(undefined, {notation: "compact", maximumFractionDigits: 1}).format(n);
}

export const exactMs = (ms: number) => `${ms.toLocaleString(undefined, {maximumFractionDigits: 2})} ms`;

/** Share of a whole: 0.876 reads as "88%"; anything above zero but below 1% as "under 1%". */
export const formatShare = (share: number) => share > 0 && share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`;
