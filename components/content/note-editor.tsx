"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";

import type { ActionState } from "@/lib/action";

import { Markdown } from "./markdown";

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn-primary" disabled={pending}>
      {pending ? "Speichert…" : label}
    </button>
  );
}

/**
 * Markdown-Editor mit Vorschau: auf breiten Bildschirmen nebeneinander, auf
 * schmalen per Umschalter. Speichert über eine Server Action.
 */
export function NoteEditor({
  action,
  initialTitle = "",
  initialContent = "",
  baseVersion,
  submitLabel,
  cancelHref,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  initialTitle?: string;
  initialContent?: string;
  baseVersion?: number;
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, formAction] = useActionState(action, { ok: false });
  const [content, setContent] = useState(initialContent);
  const [tab, setTab] = useState<"write" | "preview">("write");

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div>
        <label htmlFor="note-title" className="label">
          Titel
        </label>
        <input id="note-title" name="title" className="input" defaultValue={initialTitle} required maxLength={200} autoFocus={!initialTitle} />
      </div>
      {baseVersion !== undefined && <input type="hidden" name="baseVersion" value={baseVersion} />}

      <div className="flex gap-1 lg:hidden" role="tablist" aria-label="Ansicht">
        <button type="button" role="tab" aria-selected={tab === "write"} className={tab === "write" ? "btn-primary" : "btn"} onClick={() => setTab("write")}>
          Schreiben
        </button>
        <button type="button" role="tab" aria-selected={tab === "preview"} className={tab === "preview" ? "btn-primary" : "btn"} onClick={() => setTab("preview")}>
          Vorschau
        </button>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className={tab === "write" ? "" : "hidden lg:block"}>
          <label htmlFor="note-content" className="label">
            Inhalt (Markdown)
          </label>
          <textarea
            id="note-content"
            name="content"
            className="input min-h-[24rem] font-mono text-sm leading-relaxed"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            spellCheck
          />
        </div>
        <div className={tab === "preview" ? "" : "hidden lg:block"}>
          <p className="label">Vorschau</p>
          <div className="card min-h-[24rem] overflow-auto" data-testid="note-preview">
            {content.trim() ? <Markdown>{content}</Markdown> : <p className="muted">Noch nichts geschrieben.</p>}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Submit label={submitLabel} />
        <a href={cancelHref} className="btn">
          Abbrechen
        </a>
        {state.error && (
          <span role="alert" className="text-sm text-danger">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}
