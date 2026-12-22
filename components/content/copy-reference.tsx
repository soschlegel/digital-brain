"use client";

import { useState } from "react";

/** „Verweis kopieren“: kopiert den fertigen Markdown-Verweis in die Zwischenablage. */
export function CopyReferenceButton({ markdown }: { markdown: string }) {
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        className="btn"
        data-testid="copy-reference"
        data-markdown={markdown}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(markdown);
            setState("done");
          } catch {
            setState("error");
          }
          setTimeout(() => setState("idle"), 3000);
        }}
      >
        Verweis kopieren
      </button>
      {state === "done" && (
        <span role="status" className="text-xs text-muted">
          Kopiert. Füg den Verweis im Notiz-Editor ein (Strg+V bzw. lange tippen).
        </span>
      )}
      {state === "error" && (
        <span role="status" className="text-xs text-danger">
          Kopieren nicht erlaubt: <code className="select-all">{markdown}</code>
        </span>
      )}
    </span>
  );
}