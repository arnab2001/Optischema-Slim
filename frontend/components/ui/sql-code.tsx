import { Fragment, useMemo } from "react";

const KEYWORDS = new Set(("select from where and or not in is null as on join left right inner outer full cross " +
    "group by order having limit offset insert into values update set delete returning with recursive union all " +
    "distinct case when then else end exists between like ilike create index unique concurrently table alter drop " +
    "if using btree gin gist hash brin asc desc nulls first last primary key references default explain analyze " +
    "begin commit rollback vacuum lateral over partition window filter any some true false interval").split(" "));

// One pass: comment | string | quoted identifier | $n parameter | number | word | anything else.
const TOKEN = /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^']|'')*')|("(?:[^"]|"")*")|(\$\d+)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|([\s\S])/g;

/**
 * Lightweight SQL highlighter. Colours come from workbench tokens (.sql-*), so code
 * blocks match the rest of the UI in both themes and cost no extra bundle weight.
 */
export function SqlCode({sql, className = ""}: {sql: string; className?: string}) {
    const parts = useMemo(() => {
        const out: {cls: string; text: string}[] = [];
        for (const m of sql.matchAll(TOKEN)) {
            const [text, comment, str, ident, param, num, word] = m;
            const cls = comment ? "sql-comment" : str ? "sql-string" : ident ? "sql-ident" : param ? "sql-param"
                : num ? "sql-number" : word && KEYWORDS.has(word.toLowerCase()) ? "sql-keyword" : "";
            const last = out[out.length - 1];
            if (last && last.cls === cls) last.text += text; else out.push({cls, text});
        }
        return out;
    }, [sql]);
    return (
        <pre className={`sql-code overflow-x-auto whitespace-pre-wrap break-words font-mono text-[12.5px] leading-relaxed ${className}`}>
            <code>{parts.map((p, i) => p.cls ? <span key={i} className={p.cls}>{p.text}</span> : <Fragment key={i}>{p.text}</Fragment>)}</code>
        </pre>
    );
}
