/**
 * The OptiSchema "OS" pixel monogram. Same drawing as public/logo.svg, which the
 * landing page, README and favicons use, so the product has one mark everywhere.
 */
export function Logomark({className = "size-full"}: {className?: string}) {
    return (
        <svg viewBox="89 92 845 845" className={className} aria-hidden="true">
            <rect x="89" y="92" width="845" height="845" rx="170" fill="#0b1521" />
            <path fill="#ffffff" d="M281 311h132v80h-132zM201 391h80v240h-80zM413 391h80v240h-80zM281 631h132v80h-132zM533 311h180v80h-180zM533 391h78v80h-78zM533 471h210v80h-210zM743 551h80v80h-80zM533 631h78v80h-78zM623 631h200v80h-200z" />
            <line x1="713" y1="351" x2="745" y2="351" stroke="#2b6efd" strokeWidth="3" />
            <circle cx="782" cy="351" r="39" fill="#2b6efd" />
        </svg>
    );
}
