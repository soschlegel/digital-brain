"use client";

import { useState } from "react";

/** „In Notiz verlinken“: kopiert den fertigen Markdown-Verweis in die Zwischenablage. */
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
        In Notiz verlinken
      </button>
      {state === "done" && (
        <span role="status" className="text-xs text-muted">
          Verweis kopiert — im Notiz-Editor einfügen.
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