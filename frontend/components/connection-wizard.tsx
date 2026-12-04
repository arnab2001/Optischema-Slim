"use client";

import type * as React from "react";
import { useEffect, useId, useMemo, useState } from "react";
import { useConnectionStore } from "@/store/connectionStore";
import { AlertCircle, ArrowRight, Check, Loader2 } from "lucide-react";

interface ConnectionWizardProps {
  onConnect: () => void;
}

type Fields = { host: string; port: string; database: string; user: string; password: string; ssl: boolean };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const isRds = (host: string) => /\.rds\.amazonaws\.com(\.cn)?$/i.test(host.trim());

const withScheme = (raw: string) => {
  const trimmed = raw.trim();
  return !trimmed || /^postgres(ql)?:\/\//i.test(trimmed) ? trimmed : `postgresql://${trimmed}`;
};

/** Parse a postgres URL into form fields. Returns null when it carries options the fields can't hold. */
function parseUrl(raw: string): Fields | null {
  try {
    const url = new URL(withScheme(raw).replace(/^postgres(ql)?:/i, "http:"));
    const params = [...url.searchParams.keys()];
    if (params.some(key => key !== "sslmode")) return null;
    const sslmode = url.searchParams.get("sslmode");
    return {
      host: url.hostname,
      port: url.port || "5432",
      database: decodeURIComponent(url.pathname.replace(/^\//, "")) || "postgres",
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      ssl: !!sslmode && sslmode !== "disable" && sslmode !== "allow" && sslmode !== "prefer",
    };
  } catch {
    return null;
  }
}

function buildUrl(f: Fields) {
  const auth = `${encodeURIComponent(f.user)}${f.password ? `:${encodeURIComponent(f.password)}` : ""}`;
  const url = `postgresql://${auth}@${f.host.trim()}:${f.port.trim() || "5432"}/${encodeURIComponent(f.database.trim() || "postgres")}`;
  return f.ssl || isRds(f.host) ? `${url}?sslmode=require` : url;
}

function Field({ id, label, className = "", ...input }: { id: string; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-[var(--wb-muted)]">{label}</label>
      <input id={id} className="wb-control w-full" autoComplete="off" spellCheck={false} {...input} />
    </div>
  );
}

function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-2.5 text-sm ${disabled ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden="true" className="relative h-4 w-7 shrink-0 rounded-full bg-[var(--wb-border-strong)] transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-3 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-[var(--wb-accent)] peer-checked:after:translate-x-3 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--wb-accent)]/40" />
      {label}
    </label>
  );
}

export function ConnectionWizard({ onConnect }: ConnectionWizardProps) {
  const { setConnected, setConnectionString, setConnectionStatus, setErrorMessage, inContainer } = useConnectionStore();
  const uid = useId();

  // Developers almost always have a URL (from .env, a secret, or a port-forward), so it comes first.
  const [mode, setMode] = useState<"url" | "fields">("url");
  const [url, setUrl] = useState("");
  const [fields, setFields] = useState<Fields>({ host: "", port: "5432", database: "", user: "", password: "", ssl: false });
  const set = (patch: Partial<Fields>) => setFields(current => ({ ...current, ...patch }));

  const [save, setSave] = useState(false);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);

  // The fields a URL resolves to. Null when the URL carries options we would lose by saving it as fields.
  const parsed = useMemo(() => (mode === "url" ? (url.trim() ? parseUrl(url) : null) : fields), [mode, url, fields]);
  // A raw % (often zsh's no-newline marker pasted along with a secret) makes the password wrong silently.
  const badEscape = mode === "url" && url.includes("@") && /%(?![0-9a-f]{2})/i.test(url.slice(0, url.lastIndexOf("@")));
  const host = parsed?.host ?? "";
  const loopbackInContainer = inContainer && LOOPBACK.has(host.toLowerCase());
  const canSave = !!parsed && !!parsed.host;

  useEffect(() => {
    if (isRds(fields.host)) set({ ssl: true });
  }, [fields.host]);

  useEffect(() => {
    if (!name && host && !LOOPBACK.has(host)) setName(host.split(".")[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host]);

  useEffect(() => setError(null), [url, fields]);

  // Pasting a full URL into the host field is a common slip; treat it as the URL it is.
  const onHostPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text");
    const fromUrl = /^postgres(ql)?:\/\//i.test(text.trim()) && parseUrl(text);
    if (fromUrl) {
      event.preventDefault();
      setFields(fromUrl);
    }
  };

  const useDockerHost = () => {
    if (mode === "fields") set({ host: "host.docker.internal" });
    else setUrl(current => current.replace(/@(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i, "@host.docker.internal"));
  };

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setSaveNote(null);
    setErrorMessage(null);
    setConnectionStatus("connecting");
    const connectionString = mode === "url" ? withScheme(url) : buildUrl(fields);
    const apiUrl = import.meta.env.VITE_API_URL || "";

    try {
      const res = await fetch(`${apiUrl}/api/connection/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connection_string: connectionString }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const detail = data.detail ?? data.message ?? data.error;
        throw new Error(typeof detail === "object" && detail ? detail.message ?? JSON.stringify(detail) : detail || res.statusText || "Failed to connect");
      }

      setConnectionString(connectionString);
      // The server may have moved a "postgres" connection to the workload's database.
      await useConnectionStore.getState().syncStatus();
      const liveDatabase = useConnectionStore.getState().database;

      if (save && parsed) {
        const saveRes = await fetch(`${apiUrl}/api/connection/save`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim() || parsed.host, host: parsed.host, port: parsed.port, database: liveDatabase ?? parsed.database,
            username: parsed.user, password: parsed.password, ssl: parsed.ssl || isRds(parsed.host),
          }),
        }).catch(() => null);
        if (saveRes && !saveRes.ok) {
          const body = await saveRes.json().catch(() => ({}));
          setSaveNote(typeof body.detail === "object" ? body.detail?.message : body.detail || "The connection works but was not saved.");
        }
      }
      onConnect();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to connect";
      setConnected(false);
      setConnectionStatus("error");
      setError(message);
      setErrorMessage(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="wb-surface w-full overflow-hidden">
      <div className="wb-rule border-b px-4 py-4 sm:px-5">
        <h2 className="text-base font-semibold tracking-tight">Connect to PostgreSQL</h2>
        <p className="wb-muted mt-1 text-sm">The address is resolved from the OptiSchema server, not your browser.</p>
      </div>

      <form onSubmit={handleConnect} className="space-y-4 p-4 sm:px-5">
        <div role="tablist" aria-label="Connection input" className="flex gap-4 border-b wb-rule text-[13px]">
          {([["url", "Connection URL"], ["fields", "Individual fields"]] as const).map(([value, label]) => (
            <button key={value} type="button" role="tab" aria-selected={mode === value}
              onClick={() => {
                // Carry what was typed across so switching never loses input.
                if (value === "fields" && url.trim()) { const p = parseUrl(url); if (p) setFields(p); }
                if (value === "url" && fields.host) setUrl(buildUrl(fields));
                setMode(value);
              }}
              className={`-mb-px border-b-2 pb-2 font-medium transition-colors ${mode === value ? "border-[var(--wb-accent)] text-[var(--wb-text)]" : "border-transparent text-[var(--wb-muted)] hover:text-[var(--wb-text)]"}`}>
              {label}
            </button>
          ))}
        </div>

        {mode === "url" ? (
          <div>
            <label htmlFor={`${uid}-url`} className="mb-1 block text-xs font-medium text-[var(--wb-muted)]">Connection URL</label>
            <input id={`${uid}-url`} value={url} onChange={e => setUrl(e.target.value)} required autoFocus
              autoComplete="off" spellCheck={false}
              placeholder="postgresql://user:password@host:5432/database"
              className="wb-control w-full font-mono text-[13px]" />
            {badEscape ? <p className="wb-caution mt-1.5 text-xs">
              This URL has a <code className="wb-mono">%</code> that isn't a valid escape. In a URL, a literal % in the password
              must be written as <code className="wb-mono">%25</code>. If you copied it from a terminal, a trailing % is the shell's
              no-newline marker, not part of the password. The Individual fields tab encodes it for you.
            </p> : url.trim() && !parsed && <p className="wb-faint mt-1.5 text-xs">Extra URL options are kept for this session. Use individual fields to save it.</p>}
          </div>
        ) : (
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <Field id={`${uid}-host`} label="Host" value={fields.host} required autoFocus placeholder="db.internal or 10.0.0.12"
              onChange={e => set({ host: e.target.value })} onPaste={onHostPaste} />
            <Field id={`${uid}-port`} label="Port" value={fields.port} inputMode="numeric" placeholder="5432" onChange={e => set({ port: e.target.value })} />
            <Field id={`${uid}-db`} label="Database" className="col-span-2" value={fields.database} required placeholder="app_production"
              onChange={e => set({ database: e.target.value })} />
            <Field id={`${uid}-user`} label="User" value={fields.user} required placeholder="optischema_monitor" className="col-span-2 sm:col-span-1"
              onChange={e => set({ user: e.target.value })} />
            <Field id={`${uid}-pw`} label="Password" type="password" value={fields.password} className="col-span-2 sm:col-span-1"
              onChange={e => set({ password: e.target.value })} />
            <div className="col-span-2">
              <Toggle label={isRds(fields.host) ? "Require TLS (required for RDS)" : "Require TLS"} checked={fields.ssl || isRds(fields.host)}
                disabled={isRds(fields.host)} onChange={ssl => set({ ssl })} />
            </div>
          </div>
        )}

        {loopbackInContainer && !error && (
          <div className="flex items-start gap-2 rounded-lg bg-[var(--wb-raised)] p-3 text-[13px]">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--wb-accent-text)]" aria-hidden="true" />
            <p className="wb-muted">
              OptiSchema runs in a container, so <code className="wb-mono">localhost</code> is the container itself.
              For a database or port-forward on this machine, use <code className="wb-mono">host.docker.internal</code>.{" "}
              <button type="button" onClick={useDockerHost} className="wb-link font-medium">Use it</button>
            </p>
          </div>
        )}

        <div className="space-y-2">
          <Toggle label="Save for quick switching" checked={save && canSave} disabled={!canSave} onChange={setSave} />
          {save && canSave && <Field id={`${uid}-name`} label="Name" value={name} placeholder="orders staging" onChange={e => setName(e.target.value)} />}
          <p className="wb-faint text-xs">{save && canSave ? "Saved credentials are encrypted on the OptiSchema server." : "Credentials stay in memory until OptiSchema restarts."}</p>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-lg bg-[var(--wb-negative-weak)] p-3 text-sm text-[var(--wb-negative)]">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{error}{loopbackInContainer && <>{" "}<button type="button" onClick={useDockerHost} className="font-medium underline underline-offset-2">Use host.docker.internal</button></>}</span>
          </div>
        )}
        {saveNote && <p className="wb-caution text-xs">{saveNote}</p>}

        <button type="submit" disabled={loading} className="wb-primary h-9 w-full justify-center">
          {loading ? <><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Connecting…</>
            : <>{save && canSave ? <Check className="size-4" aria-hidden="true" /> : null}{save && canSave ? "Connect and save" : "Connect"} <ArrowRight className="size-4" aria-hidden="true" /></>}
        </button>
        <p className="wb-faint text-center text-xs">Use a dedicated role with <code className="wb-mono">pg_read_all_stats</code>. OptiSchema does not need write access to your tables.</p>
      </form>
    </div>
  );
}
