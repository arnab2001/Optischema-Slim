import { useCallback, useEffect, useRef, useState } from "react";
import { useConnectionStore } from "@/store/connectionStore";
import { useAppStore } from "@/store/appStore";
import type { QueryMetric } from "@/lib/dashboard-math";
import type { Visibility } from "@/components/data-coverage";

export const queryMetricsApi = import.meta.env.VITE_API_URL || "";

type Metrics = {
  metrics: QueryMetric[];
  totalCount: number;
  target: string;
  targetLabel: string;
  notice: string;
  visibility: Visibility | null;
  lastSuccess: Date | null;
  refreshFailed: boolean;
};
const empty: Metrics = { metrics: [], totalCount: 0, target: "", targetLabel: "", notice: "", visibility: null, lastSuccess: null, refreshFailed: false };

export function useQueryMetrics(sampleSize = 50, includeSystem = false) {
  const isConnected = useConnectionStore(state => state.isConnected);
  const isLiveMode = useAppStore(state => state.isLiveMode);
  const [data, setData] = useState(empty);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (!isConnected) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    useAppStore.getState().beginRefresh();
    try {
      const params = new URLSearchParams({
        sample_size: String(sampleSize),
        include_system: String(includeSystem),
      });
      const response = await fetch(queryMetricsApi + "/api/metrics/?" + params, {signal: controller.signal});
      if (!response.ok) throw new Error("Could not fetch query metrics.");
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (result.metrics_available === false) {
        setData(current => ({
          ...(result.target && current.target === result.target ? current : empty),
          target: result.target || "",
          targetLabel: result.target_label || "",
          notice: result.notice || "Query statistics are unavailable.",
          refreshFailed: true,
        }));
        return;
      }
      setData({
        metrics: result.metrics || [],
        totalCount: result.total_count || 0,
        target: result.target || "",
        targetLabel: result.target_label || "",
        notice: result.notice || "",
        visibility: result.visibility || null,
        lastSuccess: new Date(),
        refreshFailed: false,
      });
    } catch {
      if (!controller.signal.aborted) setData(current => ({...current, notice: "Could not refresh query metrics. Refresh to retry.", refreshFailed: true}));
    } finally {
      useAppStore.getState().endRefresh();
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [isConnected, sampleSize, includeSystem]);

  useEffect(() => {
    if (!isConnected) {
      setData(empty);
      setLoading(false);
      return;
    }
    void refresh();
    window.addEventListener("optischema:refresh", refresh);
    const timer = isLiveMode && isConnected ? setInterval(refresh, 30000) : undefined;
    return () => {
      request.current?.abort();
      window.removeEventListener("optischema:refresh", refresh);
      clearInterval(timer);
    };
  }, [refresh, isLiveMode, isConnected]);

  return {...(isConnected ? data : empty), loading: isConnected && loading, refresh};
}
