import { useCallback, useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useConnectionStore } from "@/store/connectionStore";

interface ExtensionDetail {
  name: string;
  available: boolean;
  enabled: boolean;
  preload_missing?: boolean;
  readable?: boolean;
  remediation?: string | null;
}

interface Readiness {
  extensions: ExtensionDetail[];
  target_verified: boolean;
}

export function ExtensionCheck({ onBack }: { onBack?: () => void }) {
  const observationOnly = useConnectionStore((state) => state.observationOnly);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [checking, setChecking] = useState(true);
  const [enabling, setEnabling] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const apiUrl = import.meta.env.VITE_API_URL || "";

  const checkExtensions = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/api/connection/extension/status`);
      if (!res.ok) throw new Error();
      const data: Readiness = await res.json();
      if (!data.extensions.length) throw new Error();
      setReadiness(data);
    } catch {
      setReadiness(null);
      setError("Could not check database setup. Check the connection and try again.");
    } finally {
      setChecking(false);
    }
  }, [apiUrl]);

  useEffect(() => {
    void checkExtensions();
  }, [checkExtensions]);

  async function enable(name: string) {
    setEnabling(name);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/api/connection/extension/enable/${name}`, { method: "POST" });
      if (!res.ok) {
        setError(`Could not enable ${name}. Ask your database administrator to enable it, then check again.`);
        return;
      }
      await checkExtensions();
    } catch {
      setError("Could not reach OptiSchema. Check the connection and try again.");
    } finally {
      setEnabling(null);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold">Database setup</h2>
      {checking ? <p role="status" className="mt-2 text-sm text-slate-600">Checking PostgreSQL extensions…</p> : (
        <ul className="mt-3 divide-y divide-slate-200">
          {readiness?.extensions.map((extension) => {
            const tracking = extension.name === "pg_stat_statements";
            const active = extension.enabled && !extension.preload_missing && extension.readable !== false;
            return (
              <li key={extension.name} className="py-3 text-sm">
                <p className="font-medium">{tracking ? "Statement statistics (required for tracking)" : "Index simulation (optional)"}</p>
                <p className="mt-1 text-slate-600"><code>{extension.name}</code> · {active ? "Active" : "Unavailable"}</p>
                {!active && extension.remediation && <p className="mt-2 text-slate-600">{extension.remediation}</p>}
                {!extension.enabled && !observationOnly && extension.available && !extension.preload_missing && (
                  <button type="button" disabled={enabling !== null} onClick={() => enable(extension.name)}
                    className="mt-2 text-sm font-medium text-blue-700 underline disabled:opacity-60">
                    {enabling === extension.name ? "Enabling…" : `Enable ${extension.name}`}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!checking && readiness && !readiness.target_verified && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          OptiSchema cannot verify this database identity for tracking. Ask your DBA to grant the monitoring role
          EXECUTE on <code>pg_catalog.pg_control_system()</code>, then reconnect.
        </p>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <Link to="/dashboard" className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">
        Open Monitor <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <button type="button" disabled={checking || enabling !== null} onClick={checkExtensions} className="text-blue-700 underline disabled:opacity-60">Check again</button>
        {onBack && <button type="button" className="text-blue-700 underline" onClick={onBack}>Use a different database</button>}
      </div>
    </section>
  );
}
