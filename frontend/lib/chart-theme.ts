/**
 * Chart colours, mirrored from workbench.css tokens (SVG attributes can't read CSS vars
 * reliably across recharts' rendering paths).
 *
 * heat ramp:  ordered, hotter = slower. Used for anything measured in time cost.
 * accent:     interaction + "after" in before/after comparisons.
 * baseline:   neutral. "Before" is context, not a judgement.
 */
export const heatRamp = ["#9aa3ae", "#f0c987", "#e39a35", "#c8551f"] as const;

export function chartTheme(isDark: boolean) {
  return isDark ? {
    grid: "#23272d", axis: "#6b7380", cursor: "rgba(255,255,255,0.04)",
    tooltipBg: "#1a1d21", tooltipBorder: "#343a42", text: "#e7e9ec",
    accent: "#5fa0da", accentSoft: "#2c68a8", baseline: "#8b939e", positive: "#57d3a3", heat: "#efb25a", negative: "#f2837a",
  } : {
    grid: "#e9ecef", axis: "#868e99", cursor: "rgba(16,24,40,0.04)",
    tooltipBg: "#ffffff", tooltipBorder: "#e3e6ea", text: "#121417",
    accent: "#2c68a8", accentSoft: "#87b9e3", baseline: "#6b7380", positive: "#047857", heat: "#a85a06", negative: "#c2362f",
  };
}

export function tooltipStyle(isDark: boolean) {
  const t = chartTheme(isDark);
  return {
    backgroundColor: t.tooltipBg,
    border: `1px solid ${t.tooltipBorder}`,
    borderRadius: 8,
    color: t.text,
    fontSize: 12,
    boxShadow: "0 8px 24px -8px rgba(0,0,0,.25)",
    padding: "6px 10px",
  };
}
