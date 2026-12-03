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

function localTime(seconds: number) {
  const date = new Date(seconds * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 23);
}

function Investigation({id}: {id: number}) {
  const [times, setTimes] = useState(empty);
  const [reference, setReference] = useState("");
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    fetch(base + "/" + id + "/change").then(async res => {
      if (!res.ok) throw Error();
      const data = await res.json();
      if (!active) return;
      if (data) {
        setReference(data.reference);
        setTimes(Object.fromEntries(keys.map(k => [k, localTime(data[k])])) as WindowValues);
      }
      setReady(true);
    }).catch(() => active && setMessage("Could not load this investigation. Refresh to retry."));
    return () => { active = false; };
  }, [id]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const values = Object.fromEntries(keys.map(k => [k, new Date(times[k]).getTime() / 1000]));
    if (!(values.before_start < values.before_end && values.before_end <= values.deployed &&
        values.deployed <= values.after_start && values.after_start < values.after_end)) {
      setMessage("Choose a baseline before deployment and a comparison after deployment, each with a positive duration.");
      return;
    }
    try {
      const res = await fetch(base + "/" + id + "/change", {method: "PUT",
        headers: {"Content-Type": "application/json"}, body: JSON.stringify({...values, reference})});
      if (!res.ok) throw Error();
      setMessage("Deployment and windows saved.");
      setRevision(n => n + 1);
    } catch { setMessage("Could not save. Check the connection and retry."); }
  }
  return <><form onSubmit={save} className="space-y-3">
    <label className="block">Deployment reference <input required maxLength={200} value={reference}
      onChange={e => setReference(e.target.value)} placeholder="Migration or commit" className="border rounded p-1 bg-transparent"/></label>
    <p>Times in {Intl.DateTimeFormat().resolvedOptions().timeZone}. Leave a gap after deployment to exclude warmup.</p>
    <div className="flex flex-wrap gap-3">{keys.map(k => <label key={k}>{fields[k]}
      <input className="block border rounded p-1 bg-transparent" type="datetime-local" step="0.001" required value={times[k]}
        onChange={e => setTimes({...times, [k]: e.target.value})}/></label>)}</div>
    {keys.every(k => times[k]) && <p>Baseline {times.before_start} – {times.before_end} · Deployment {times.deployed} · Comparison {times.after_start} – {times.after_end}</p>}
    <button disabled={!ready} className="rounded px-3 py-1 bg-blue-700 text-white">Save windows</button>
    <p role="status">{message}</p>
  </form><OutcomeReport id={id} revision={revision}/></>;
}

export function TrackingPanel({target}: {target: string}) {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function load(event?: Event) {
      try {
        const res = await fetch(base);
        if (!res.ok) throw Error();
        const data = await res.json();
        if (active && data.target === target) {
          setTracks(data.tracks);
          const requested = (event as CustomEvent | undefined)?.detail;
          setSelected(old => data.tracks.some((t: Track) => t.id === requested) ? requested : data.tracks.some((t: Track) => t.id === old) ? old : data.tracks[0]?.id || 0);
          setError("");
        }
      } catch { if (active) setError("Could not load tracked queries. Refresh to retry."); }
    }
    load();
    window.addEventListener("tracking-updated", load);
    return () => { active = false; window.removeEventListener("tracking-updated", load); };
  }, [target]);
  return <section className="border rounded-xl p-4 space-y-3 text-sm">
    <h2 className="font-semibold text-lg">Tracked queries</h2>
    {error && <p role="alert">{error}</p>}
    {tracks.length ? <><label>Investigation <select value={selected} onChange={e => setSelected(Number(e.target.value))}
      className="bg-transparent border p-1 rounded">{tracks.map(t => <option key={t.id} value={t.id}>
        {t.queryid} · role {t.userid} · {t.toplevel ? "top-level" : "nested"}
      </option>)}</select></label>
      {selected > 0 && <Investigation key={selected} id={selected}/>}</> :
      <p>Choose Track query in the list to begin collecting a baseline.</p>}
  </section>;
}
