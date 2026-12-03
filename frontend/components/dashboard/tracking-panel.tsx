import { OutcomeReport } from "./outcome-report";
import { useEffect, useState } from "react";

const base = (import.meta.env.VITE_API_URL || "") + "/api/tracking";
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

function Investigation({id, baselineReady}: {id: number; baselineReady: boolean}) {
  const [times, setTimes] = useState(empty);
  const [saved, setSaved] = useState<Change | null>(null);
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const [warmup, setWarmup] = useState(0);
  const [suggestion, setSuggestion] = useState<SuggestedWindows | null>(null);
  const path = base + "/" + id;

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

  return <>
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
      <p role="status">{message}</p>
    </div>
    {saved?.before_start != null && <OutcomeReport key={revision} id={id} revision={revision}/>}
  </>;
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
        const response = await fetch(base + "/" + id + "/status", {signal: controller.signal});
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
      const response = await fetch(base + "/" + id + "/state", {method: "PUT",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({enabled: status?.state === "Paused"})});
      if (!response.ok) throw Error();
      const next = await fetch(base + "/" + id + "/status");
      if (!next.ok) throw Error();
      setStatus(await next.json());
    } catch { setError("Could not change collection. Check the connection and retry."); }
    finally { setChanging(false); }
  }
  return <div role="status" className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
    <div className="flex items-center justify-between gap-2">
      <strong>{status?.state ?? "Checking collection"}</strong>
      {status && <button className="underline" disabled={changing} onClick={toggle}>
        {status.state === "Paused" ? "Resume collection" : "Stop collection"}
      </button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {status && <p>{status.detail}</p>}
    {status?.last_sample != null && <p>Last sample {new Date(status.last_sample * 1000).toLocaleString()}</p>}
  </div>;
}

function TrackedInvestigation({id}: {id: number}) {
  const [baselineReady, setBaselineReady] = useState(false);
  return <div className="space-y-4">
    <Collection id={id} onReadiness={setBaselineReady}/>
    <Investigation id={id} baselineReady={baselineReady}/>
  </div>;
}

export function TrackingPanel({target, targetLabel, previews, onTracks}: {
  target: string; targetLabel: string; previews: Map<string,string>; onTracks: (selection: {target: string; tracks: Track[]}) => void;
}) {
  const storageKey = "optischema:investigation:" + target;
  const [tracks, setTracks] = useState<Track[]>([]);
  const [selected, setSelected] = useState(() => Number(localStorage.getItem(storageKey)));
  const [error, setError] = useState("");
  useEffect(() => {
    let generation = 0;
    const controller = new AbortController();
    async function load(event?: Event) {
      const requested = (event as CustomEvent | undefined)?.detail;
      const current = ++generation;
      try {
        const res = await fetch(base, {signal: controller.signal});
        if (!res.ok) throw Error();
        const data = await res.json();
        if (controller.signal.aborted || current !== generation) return;
        const next: Track[] = data.target === target ? data.tracks : [];
        setTracks(next);
        onTracks({target, tracks: next});
        setSelected(old => next.some(t => t.id === requested) ? requested :
          next.some(t => t.id === old) ? old : next[0]?.id ?? 0);
        setError(data.target === target ? "" : "The active database changed. Refresh the query list.");
        if (requested && next.some(t => t.id === requested)) {
          document.getElementById("tracked-queries")?.focus();
        }
      } catch { if (!controller.signal.aborted && generation === current) setError("Could not load tracked queries. Refresh to retry."); }
    }
    load();
    window.addEventListener("tracking-updated", load);
    return () => { controller.abort(); window.removeEventListener("tracking-updated", load); };
  }, [target, onTracks]);
  useEffect(() => { if (selected) localStorage.setItem(storageKey, String(selected)); }, [selected, storageKey]);
  return <section id="tracked-queries" tabIndex={-1} className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
    <header>
      <h2 className="font-semibold text-lg">Tracked queries</h2>
      <p className="break-all text-slate-600 dark:text-slate-300">{targetLabel}</p>
    </header>
    {error && <p role="alert">{error}</p>}
    {tracks.length ? <><label className="block">Investigation
      <select value={selected} onChange={e => setSelected(Number(e.target.value))}
        className="mt-1 block w-full max-w-lg rounded-md border bg-transparent p-2">{tracks.map(t => <option key={t.id} value={t.id}>
          {previews.get(trackingKey(t)) || "Query"} · {t.queryid.slice(-8)} · {t.userid}{t.toplevel ? "" : " · nested"}
        </option>)}</select></label>
      {selected > 0 && <TrackedInvestigation key={selected} id={selected}/>}</> :
      <p>Choose Track query in the list to begin collecting a baseline.</p>}
  </section>;
}

export function trackingKey(query: {queryid: string; userid?: number; toplevel?: boolean | null}) {
  return JSON.stringify([query.queryid, query.userid, Boolean(query.toplevel)]);
}
