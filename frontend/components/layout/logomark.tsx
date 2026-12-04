/**
 * Mark: a query plan tree whose costliest branch is pruned to a single fast path.
 * Drawn, not borrowed from an icon set, so the product has one recognisable shape.
 */
export function Logomark({className = "size-4"}: {className?: string}) {
    return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
            <circle cx="3.5" cy="3.5" r="1.75" fill="currentColor" />
            <circle cx="3.5" cy="12.5" r="1.75" fill="currentColor" opacity=".45" />
            <circle cx="12.5" cy="8" r="2.25" fill="currentColor" />
            <path d="M5 4.2 10.4 7.1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M5 11.8 10.4 8.9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="1.2 1.8" opacity=".45" />
        </svg>
    );
}
