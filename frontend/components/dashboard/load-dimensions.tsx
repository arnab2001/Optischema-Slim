import { useState } from "react";
import { Dimension, dimensions, dimensionLabel, LoadFilter, TopLoad, waitColor } from "./load-types";

const rate = (value: number | null | undefined) => value == null ? "—" : value.toFixed(2);
export function LoadDimensions({ dimension, onDimension, data, error, filter, onFilter }: {
  dimension: Dimension; onDimension: (value: Dimension) => void; data: TopLoad | null; error: string;
  filter: LoadFilter; onFilter: (value: LoadFilter) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const max = Math.max(...(data?.rows.map(r => r.aas) ?? []), 0.01);
  return <div className="mt-5 min-w-0 border-t wb-rule pt-4">
    <h3 className="text-sm font-semibold">Dimensions</h3>
    <div role="tablist" aria-label="Load dimensions" className="my-3 flex flex-wrap gap-1">
      {dimensions.map(([key, label], index) => <button key={key} id={`load-tab-${key}`} type="button" role="tab"
        aria-selected={key === dimension} aria-controls="load-dimension-panel" tabIndex={key === dimension ? 0 : -1}
        className="wb-control" aria-pressed={key === dimension} onClick={() => onDimension(key)}
        onKeyDown={event => {
          let next = index;
          if (event.key === "ArrowRight") next = (index + 1) % dimensions.length;
          else if (event.key === "ArrowLeft") next = (index + dimensions.length - 1) % dimensions.length;
          else if (event.key === "Home") next = 0;
          else if (event.key === "End") next = dimensions.length - 1;
          else return;
          event.preventDefault();
          onDimension(dimensions[next][0]);
          document.getElementById(`load-tab-${dimensions[next][0]}`)?.focus();
        }}>Top {label === "SQL" ? label : label.toLowerCase()}</button>)}
    </div>
    <div id="load-dimension-panel" role="tabpanel" aria-labelledby={`load-tab-${dimension}`}>
      {error || !data || !data.rows.length ? <p role="status" className="wb-muted py-5 text-sm">
        {error || (!data ? "Loading dimensions…" : "No active sessions in this window.")}
      </p> : <div className="wb-scroll max-w-full overflow-x-auto" tabIndex={0} aria-label="Top load dimensions table">
        <table className="wb-data-table w-full min-w-[44rem] text-left text-xs">
          <thead><tr>
            <th className="p-2"><span className="sr-only">Filter</span></th>
            <th className="whitespace-nowrap p-2">Load by waits (AAS)</th>
            <th className="p-2">{dimensionLabel(dimension)}</th>
            {dimension === "sql" && <><th className="whitespace-nowrap p-2 text-right">Calls/sec</th><th className="whitespace-nowrap p-2 text-right">Rows/sec</th><th className="whitespace-nowrap p-2 text-right">Avg latency (ms)/call</th></>}
          </tr></thead>
          <tbody>{(showAll ? data.rows : data.rows.slice(0, 10)).map((row, index) => {
            const selected = filter?.dimension === dimension && filter.value === row.key;
            const toggle = () => onFilter(selected ? null : {dimension, value: row.key, label: row.label});
            return <tr key={row.key}>
              <td className="p-2"><label className="flex items-center"><input type="radio" name="load-filter" checked={selected}
                onClick={() => { if (selected) onFilter(null); }} onChange={() => { if (!selected) toggle(); }} />
                <span className="sr-only">Filter to {dimensionLabel(dimension)}: {row.label}</span></label></td>
              <td className="p-2"><div className="flex items-center gap-2">
                <div className="flex h-3 w-24 shrink-0" aria-hidden="true">{Object.entries(row.by_wait_class).sort(([a], [b]) => a.localeCompare(b)).map(([name, value]) =>
                  <span key={name} title={`${name}: ${value.toFixed(2)} AAS`} style={{width: `${value / max * 100}%`, backgroundColor: waitColor(name)}} />)}</div>
                <span className="whitespace-nowrap font-mono tabular-nums">{row.aas > 0 && row.aas < 0.01 ? "< 0.01" : row.aas.toFixed(2)}</span>
              </div></td>
              <td className="w-full max-w-0 p-2"><div className="flex min-w-0 items-start gap-2">
                <span id={`load-sql-${index}`} title={row.text ?? row.label} className={`${dimension === "sql" ? "font-mono" : ""} ${expanded === row.key ? "whitespace-pre-wrap break-words" : "truncate"} block min-w-0 flex-1`}>{row.text ?? row.label}</span>
                {dimension === "sql" && <button type="button" className="wb-faint shrink-0 text-xs underline" aria-expanded={expanded === row.key} aria-controls={`load-sql-${index}`}
                  onClick={() => setExpanded(expanded === row.key ? null : row.key)}>{expanded === row.key ? "Collapse" : "Expand"}</button>}
              </div></td>
              {dimension === "sql" && <><td className="whitespace-nowrap p-2 text-right font-mono tabular-nums">{rate(row.calls_per_sec)}</td><td className="whitespace-nowrap p-2 text-right font-mono tabular-nums">{rate(row.rows_per_sec)}</td><td className="whitespace-nowrap p-2 text-right font-mono tabular-nums">{rate(row.avg_latency_ms)}</td></>}
            </tr>;
          })}</tbody>
        </table>
      </div>}
      {!!data && data.rows.length > 10 && <button type="button" className="wb-faint mt-2 text-xs underline"
        onClick={() => setShowAll(value => !value)}>{showAll ? "Show top 10" : `Show all ${data.rows.length}`}</button>}
      {data?.rates_note && <p className="wb-muted mt-2 text-xs">{data.rates_note}</p>}
    </div>
  </div>;
}
