import { ChevronRight, ExternalLink } from "lucide-react";
import { CopySql } from "@/components/ui/copy-sql";

export const HYPOPG_GUIDE = "https://github.com/arnab2001/Optischema-Slim/blob/main/docs/connect-database.md#enable-hypopg";

/**
 * Shown wherever HypoPG is missing: one line on why it matters, and the steps to turn it
 * on behind a disclosure, so the hint stays short until someone wants to act on it.
 */
export function HypoPGHint({ installed = false }: { installed?: boolean }) {
  return (
    <div className="text-[13px] leading-relaxed">
      <p className="wb-muted">
        <strong className="font-medium text-[var(--wb-text)]">Recommended:</strong> with{" "}
        <code className="wb-mono">hypopg</code>, OptiSchema tests a suggested index against the planner
        before you build it. Virtual indexes take no locks, write nothing and need no restart.
      </p>
      <details className="group mt-1.5">
        <summary className="wb-link inline-flex cursor-pointer list-none items-center gap-1 font-medium [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden="true" />
          How to enable
        </summary>
        <ol className="wb-muted mt-2 list-decimal space-y-2 pl-5">
          {!installed && (
            <li>
              Install the package on the server.
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt className="font-medium text-[var(--wb-text)]">Debian, Ubuntu</dt>
                <dd><code className="wb-mono">sudo apt install postgresql-18-hypopg</code> (use your major version)</dd>
                <dt className="font-medium text-[var(--wb-text)]">RHEL, Fedora</dt>
                <dd><code className="wb-mono">sudo dnf install hypopg_18</code> from the PGDG repository</dd>
                <dt className="font-medium text-[var(--wb-text)]">Docker</dt>
                <dd>Add <code className="wb-mono">apt-get install -y postgresql-$PG_MAJOR-hypopg</code> to an image based on <code className="wb-mono">postgres</code></dd>
                <dt className="font-medium text-[var(--wb-text)]">Amazon RDS</dt>
                <dd>Included in PostgreSQL 13.11, 14.8, 15.3 and later</dd>
                <dt className="font-medium text-[var(--wb-text)]">Azure</dt>
                <dd>Allow <code className="wb-mono">hypopg</code> in the <code className="wb-mono">azure.extensions</code> server parameter</dd>
              </dl>
            </li>
          )}
          <li>
            As a superuser (on a managed service, its administrative role, such as <code className="wb-mono">rds_superuser</code>), in the database you monitor:
            <CopySql sql="CREATE EXTENSION hypopg;" />
          </li>
          <li>Re-check the connection. New analyses are tested against the planner; for a suggestion already shown as Not tested, choose <strong className="font-medium">Re-analyze</strong>.</li>
        </ol>
        <a href={HYPOPG_GUIDE} target="_blank" rel="noreferrer" className="wb-link mt-2 inline-flex items-center gap-1">
          Full guide, including managed services <ExternalLink className="size-3" aria-hidden="true" />
        </a>
      </details>
    </div>
  );
}
