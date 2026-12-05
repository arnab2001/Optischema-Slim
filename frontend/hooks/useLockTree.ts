import { useEffect, useState } from "react";
import { queryMetricsApi } from "@/hooks/useQueryMetrics";
import { useConnectionStore } from "@/store/connectionStore";

export type LockSession = {
  pid: number;
  usename: string | null;
  application_name: string | null;
  client_addr: string | null;
  datname: string | null;
  state: string | null;
  query: string | null;
  transaction_age_seconds: number | null;
  query_age_seconds: number | null;
  waiting_seconds: number | null;
  locktype: string | null;
  mode: string | null;
  relation: string | null;
  transactionid: string | null;
  virtualxid: string | null;
  blocked_by: number[];
  backend_type?: string | null;
  unknown?: boolean;
  also_blocked_by?: number[];
  expanded_elsewhere?: boolean;
  deeper_waiting?: number;
  in_cycle?: boolean;
  cycle_pids?: number[];
  children: LockSession[];
};
export type LockGraphNode = Pick<LockSession,
  "pid" | "usename" | "application_name" | "client_addr" | "datname" | "state" |
  "backend_type" | "query" | "transaction_age_seconds" | "waiting_seconds" |
  "locktype" | "mode" | "relation" | "transactionid" | "virtualxid"
> & { unknown: boolean; root: boolean; in_cycle: boolean; blocks: number; blocked_total: number };
export type LockGraphEdge = {
  from: number;
  to: number;
  mode: string | null;
  locktype: string | null;
  target: string | null;
  in_cycle: boolean;
};
export type LockGraphData = { nodes: LockGraphNode[]; edges: LockGraphEdge[]; implied_edges?: number; truncated: number };
export type LockSummary = {
  blocked_sessions: number;
  root_blockers: number;
  longest_wait_seconds: number;
  idle_in_transaction_roots: number;
};
export type LockTree = {
  roots: LockSession[];
  graph: LockGraphData;
  summary: LockSummary;
  cycles: number[][];
  reads_all_sessions: boolean;
};

export function useLockTree(paused: boolean) {
  const connected = useConnectionStore(s => s.isConnected);
  const host = useConnectionStore(s => s.host);
  const database = useConnectionStore(s => s.database);
  const savedConnectionId = useConnectionStore(s => s.savedConnectionId);
  const [data, setData] = useState<LockTree | null>(null);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  useEffect(() => {
    setData(null);
    setError("");
    setUpdatedAt(null);
  }, [connected, host, database, savedConnectionId]);

  useEffect(() => {
    if (!connected || paused) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    async function refresh() {
      clearTimeout(timer);
      controller?.abort();
      if (document.hidden || disposed) return;
      const request = new AbortController();
      controller = request;
      try {
        const response = await fetch(`${queryMetricsApi}/api/locks/tree`, {signal: request.signal});
        const result = await response.json();
        if (!response.ok) throw new Error(result.detail || result.message || "Could not refresh lock tree.");
        if (disposed || request.signal.aborted) return;
        setData(result);
        setUpdatedAt(Date.now());
        setError("");
      } catch (err) {
        if (!disposed && !request.signal.aborted) {
          setData(null);
          setError(err instanceof Error ? err.message : "Could not refresh lock tree.");
        }
      } finally {
        if (!disposed && !request.signal.aborted && !document.hidden) timer = setTimeout(refresh, 3000);
      }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("optischema:refresh", refresh);
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("optischema:refresh", refresh);
    };
  }, [connected, host, database, savedConnectionId, paused]);

  return {data, error, updatedAt, connected};
}
