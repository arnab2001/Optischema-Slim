import { OutcomeReport } from "./outcome-report";
import { useEffect, useRef, useState } from "react";

export const trackingApi = (import.meta.env.VITE_API_URL || "") + "/api/tracking";
const fields = {
  before_start: "Baseline starts", before_end: "Baseline ends", deployed: "Deployed at",
  after_start: "Comparison starts", after_end: "Comparison ends",
};
type TimeKey = keyof typeof fields;
const keys = Object.keys(fields) as TimeKey[];
type WindowValues = Record<TimeKey, string>;
const empty: WindowValues = { before_start: "", before_end: "", deployed: "", after_start: "", after_end: "" };
type Track = {id: number; queryid: string; userid: number; toplevel: boolean};

function utcTime(seconds: number) {
  return new Date(seconds * 1000).toISOString().slice(0, 23);
}

type Change = {reference: string} & Partial<Record<TimeKey, number | null>>;
type SuggestedWindows = {windows: Omit<Record<TimeKey, number>, "deployed"> | null; detail: string | null};

function Investigation({id}: {id: number}) {
  const [baselineReady, setBaselineReady] = useState(false);
  const [times, setTimes] = useState(empty);
  const [saved, setSaved] = useState<Change | null>(null);
  const focusReport = useRef(false);
  const hasReport = saved?.before_start != null;
  useEffect(() => {
    if (!hasReport || !focusReport.current) return;
    focusReport.current = false;
    document.getElementById("observed-outcome")?.focus();
  }, [hasReport]);
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const [warmup, setWarmup] = useState(0);
  const [suggestion, setSuggestion] = useState<SuggestedWindows | null>(null);
  const path = trackingApi + "/" + id;

  function loadChange(data: Change) {
    setSaved(data);
    setReference(data.reference);
    setTimes({ ...empty, ...Object.fromEntries(keys.flatMap(key =>
      data[key] == null ? [] : [[key, utcTime(data[key])]])) });
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch(path + "/change", {signal: controller.signal}).then(async res => {
      if (!res.ok) throw Error();
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (data) loadChange(data);
      setReady(true);
    }).catch(() => {
      if (!controller.signal.aborted) setMessage("Could not load this investigation. Refresh to retry.");
    });
    return () => controller.abort();
  }, [path]);

  useEffect(() => {
    if (!saved?.deployed || saved.before_start != null) return;
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const response = await fetch(path + "/suggestions?warmup=" + warmup, {signal: controller.signal});
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!controller.signal.aborted) setSuggestion(data);
      } catch {
        if (!controller.signal.aborted) setSuggestion({windows: null, detail: "Could not check comparison samples."});
      }
    }
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [path, saved?.deployed, saved?.before_start, warmup]);

  async function persist(endpoint: string, method: string, change: Change) {
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch(path + endpoint, {method,
        headers: {"Content-Type": "application/json"}, body: JSON.stringify(change)});
      const data = await response.json();
      if (!response.ok) {
        setMessage(typeof data.message === "string" ? data.message : "Could not save. Check the reference and windows.");
        return;
      }
      focusReport.current = !hasReport && data.before_start != null;
      loadChange(data);
      setRevision(n => n + 1);
      setMessage(data.before_start == null ? "Deployment saved." : "Deployment and windows saved.");
    } catch { setMessage("Could not save. Check the connection and retry."); }
    finally { setSaving(false); }
  }

  function saveManual(event: React.FormEvent) {
    event.preventDefault();
    const values = Object.fromEntries(keys.map(key => {
      const original = saved?.[key];
      return [key, original != null && utcTime(original) === times[key]
        ? original : Date.parse(times[key] + "Z") / 1000];
    })) as Record<TimeKey, number>;
    if (!(values.before_start < values.before_end && values.before_end <= values.deployed &&
        values.deployed <= values.after_start && values.after_start < values.after_end)) {
      setMessage("Choose a baseline before deployment and a comparison after deployment, each with a positive duration.");
      return;
    }
    void persist("/change", "PUT", {...values, reference});
  }

  const editor = (
    <div className="space-y-3">
      <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
        e.preventDefault();
        void persist("/deployment", "POST", {reference});
      }}>
        <label className="block grow">Deployment reference
          <input required disabled={!ready} maxLength={200} value={reference}
            onChange={e => setReference(e.target.value)} placeholder="Migration, commit or PR"
            className="mt-1 block w-full rounded-md border bg-transparent p-2"/>
        </label>
        <button disabled={!ready || saving || (!saved && !baselineReady)} className="rounded-md bg-blue-700 px-3 py-2 text-white disabled:opacity-50">
          {saved ? "Update reference" : "Mark deployment"}
        </button>
      </form>
      {!saved && !baselineReady && <p>Wait for a usable baseline before marking a deployment.</p>}
      {saved?.deployed != null && <p>Marked {utcTime(saved.deployed).replace("T", " ")} UTC</p>}
      {saved && saved.before_start == null && <>
        <label className="block">Warmup seconds
          <input type="number" min="0" max="86400" value={warmup}
            onChange={e => {
              setSuggestion(null);
              setWarmup(Math.min(86400, Math.max(0, Number(e.target.value))));
            }} className="ml-2 w-24 rounded border bg-transparent p-1"/>
        </label>
        {suggestion?.windows ? <button type="button" disabled={saving} className="underline"
          onClick={() => void persist("/change", "PUT", {reference, deployed: saved.deployed, ...suggestion.windows})}>
          Use suggested windows
        </button> : <p role="status">{suggestion?.detail ?? "Checking comparison samples…"}</p>}
      </>}
      <details>
        <summary className="cursor-pointer">Edit timestamps and windows</summary>
        <form onSubmit={saveManual} className="mt-3 space-y-3">
          <p>Enter timestamps in UTC.</p>
          <div className="flex flex-wrap gap-3">{keys.map(key => <label key={key}>{fields[key]}
            <input className="block min-w-0 max-w-full rounded border bg-transparent p-1" type="datetime-local"
              step="0.001" required disabled={!ready} value={times[key]}
              onChange={e => setTimes({...times, [key]: e.target.value})}/></label>)}</div>
          <button disabled={!ready || saving} className="rounded-md bg-blue-700 px-3 py-2 text-white disabled:opacity-50">Save windows</button>
        </form>
      </details>
    </div>
  );

  if (!ready) return <p role="status">{message || "Loading investigation…"}</p>;
  return <div className="space-y-4">
    {hasReport && <OutcomeReport id={id} revision={revision}/>}
    <p role="status" className={message ? "" : "sr-only"}>{message}</p>
    <Collection id={id} onReadiness={setBaselineReady}/>
    {hasReport ? <details className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <summary className="cursor-pointer font-medium">Edit deployment</summary>
      <div className="mt-3">{editor}</div>
    </details> : editor}
  </div>;
}

type CollectionStatus = {state: string; detail: string; last_sample: number | null};

function Collection({id, onReadiness}: {id: number; onReadiness: (ready: boolean) => void}) {
  const [status, setStatus] = useState<CollectionStatus | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      clearTimeout(timer);
      if (document.hidden || controller.signal.aborted) return;
      try {
        const response = await fetch(trackingApi + "/" + id + "/status", {signal: controller.signal});
        if (!response.ok) throw Error();
        setStatus(await response.json());
      } catch {
        if (!controller.signal.aborted) setStatus({state: "Unavailable",
          detail: "Check the selected database connection.", last_sample: null});
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 5000);
      }
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [id]);
  useEffect(() => { onReadiness(status?.state === "Ready"); }, [status, onReadiness]);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState("");
  async function toggle() {
    setChanging(true);
    setError("");
    try {
      const response = await fetch(trackingApi + "/" + id + "/state", {method: "PUT",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({enabled: status?.state === "Paused"})});
      if (!response.ok) throw Error();
      const next = await fetch(trackingApi + "/" + id + "/status");
      if (!next.ok) throw Error();
      setStatus(await next.json());
    } catch { setError("Could not change collection. Check the connection and retry."); }
    finally { setChanging(false); }
  }
  return <section className="space-y-1 rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
    <h2 className="font-medium">Current collection</h2>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p role="status">{status?.state ?? "Checking collection…"}</p>
      {status && <button className="underline" disabled={changing} onClick={toggle}>
        {status.state === "Paused" ? "Resume collection" : "Stop collection"}
      </button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {status && <p>{status.detail}</p>}
    {status?.last_sample != null && <p>Last sample {new Date(status.last_sample * 1000).toLocaleString()}</p>}
  </section>;
}

export function TrackingPanel({target, targetLabel, previews, requestedId}: {
  target: string; targetLabel: string; previews: Map<string,string>; requestedId?: number;
}) {
  const storageKey = "optischema:investigation:" + target;
  const [tracks, setTracks] = useState<Track[]>([]);
  const [selected, setSelected] = useState(() => Number(localStorage.getItem(storageKey)));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      try {
        const response = await fetch(trackingApi, {signal: controller.signal});
        if (!response.ok) throw Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (data.target !== target) {
          setTracks([]);
          setError("The active database changed. Refresh this page.");
          return;
        }
        const next: Track[] = data.tracks;
        const requested = next.find(track => track.id === requestedId);
        setTracks(next);
        setSelected(old => requested?.id ?? next.find(track => track.id === old)?.id ?? next[0]?.id ?? 0);
        setError("");
        if (requested) document.getElementById("tracked-queries")?.focus();
      } catch {
        if (!controller.signal.aborted) setError("Could not load tracked queries. Refresh to retry.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [target, requestedId]);
  useEffect(() => { if (selected) localStorage.setItem(storageKey, String(selected)); }, [selected, storageKey]);
  const selectedTrack = tracks.find(track => track.id === selected);
  const preview = selectedTrack ? previews.get(trackingKey(selectedTrack)) : undefined;
  return <section id="tracked-queries" tabIndex={-1} className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
    <header>
      <h1 className="font-semibold text-lg">Tracked queries</h1>
      <p className="break-all text-slate-600 dark:text-slate-300">{targetLabel}</p>
    </header>
    {error && <p role="alert">{error}</p>}
    {loading && !tracks.length && <p role="status">Loading tracked queries…</p>}
    {tracks.length ? <><label className="block">Investigation
      <select value={selected} onChange={e => setSelected(Number(e.target.value))}
        className="mt-1 block w-full max-w-lg rounded-md border bg-transparent p-2">{tracks.map(t => <option key={t.id} value={t.id}>
          {previews.get(trackingKey(t)) || "Query"} · {t.queryid.slice(-8)} · {t.userid}{t.toplevel ? "" : " · nested"}
        </option>)}</select></label>
      {selectedTrack && <p className="break-words rounded-md bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800">
        {preview ? <code>{preview}</code> : <>Query ID <code>{selectedTrack.queryid}</code> · Role <code>{selectedTrack.userid}</code></>}
      </p>}
      {selectedTrack && <Investigation key={selected} id={selected}/>}</> :
      !loading && !error && <p>Choose Track query in Monitor to begin collecting a baseline.</p>}
  </section>;
}

export function trackingKey(query: {queryid: string; userid?: number; toplevel?: boolean | null}) {
  return JSON.stringify([query.queryid, query.userid, Boolean(query.toplevel)]);
}
