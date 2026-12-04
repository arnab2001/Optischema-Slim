import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

/** One line of SQL for someone else to run, with a copy button. Over plain http the clipboard
 *  API is unavailable, so the text is selected instead for a manual copy. */
export function CopySql({ sql }: { sql: string }) {
  const [state, setState] = useState<"idle" | "copied" | "selected">("idle");
  const code = useRef<HTMLElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sql);
      setState("copied");
    } catch {
      const range = document.createRange();
      if (code.current) range.selectNodeContents(code.current);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      setState("selected");
    }
    setTimeout(() => setState("idle"), 2000);
  };
  return (
    <div className="mt-2 flex max-w-xl items-center gap-2 rounded-md border wb-rule bg-[var(--wb-sunken)] py-1 pl-2.5 pr-1">
      <code ref={code} className="wb-mono min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-xs">{sql}</code>
      <button type="button" aria-label={`Copy: ${sql}`} onClick={copy} className="wb-icon-control size-7 shrink-0">
        {state === "copied" ? <Check className="size-3.5 text-[var(--wb-positive)]" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      </button>
      <span className="sr-only" aria-live="polite">{state === "copied" ? "Copied" : state === "selected" ? "Selected. Press Ctrl+C or Cmd+C to copy." : ""}</span>
    </div>
  );
}
