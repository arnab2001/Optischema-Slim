// Shared by Monitor and Tracked queries. Kept free of UI imports so Monitor
// doesn't pull the report charts into its chunk.
export const trackingApi = (import.meta.env.VITE_API_URL || "") + "/api/tracking";

export function trackingKey(query: {queryid: string; userid?: number; toplevel?: boolean | null}) {
  return JSON.stringify([query.queryid, query.userid, Boolean(query.toplevel)]);
}
