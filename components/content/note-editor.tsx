"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { useRealtime, useRealtimeStatus } from "@/components/realtime/realtime-provider";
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

type Remote = { kind: "updated"; version: number } | { kind: "moved" } | { kind: "deleted" };

/**
 * Hinweis, wenn die Notiz woanders geändert, verschoben oder gelöscht wurde,
 * während sie hier bearbeitet wird. Der Editor-Inhalt wird NIE
 * überschrieben; „Neu laden“ holt den aktuellen Stand (eigene Eingaben gehen
 * dabei verloren). Speichern bleibt möglich — die `baseVersion`-Prüfung
 * meldet dann den Konflikt.
 */
function useRemoteChange(noteId: string | undefined, baseVersion: number | undefined, saving: React.RefObject<boolean>) {
  const [remote, setRemote] = useState<Remote | null>(null);
  useRealtime("note.updated", (d) => {
    if (!noteId || d.noteId !== noteId) return;
    if (baseVersion !== undefined && d.version <= baseVersion) return;
    // Die eigene Speicherung (läuft gerade) erzeugt ebenfalls ein Ereignis.
    if (saving.current && baseVersion !== undefined && d.version === baseVersion + 1) return;
    setRemote((r) => (r?.kind === "deleted" ? r : { kind: "updated", version: Math.max(d.version, r?.kind === "updated" ? r.version : 0) }));
  });
  useRealtime("note.moved", (d) => {
    if (noteId && d.noteId === noteId && !saving.current) setRemote((r) => (r?.kind === "deleted" ? r : { kind: "moved" }));
  });
  useRealtime("note.deleted", (d) => {
    if (noteId && d.noteId === noteId) setRemote({ kind: "deleted" });
  });
  return remote;
}

/**
 * Markdown-Editor mit Vorschau: auf breiten Bildschirmen nebeneinander, auf
 * schmalen per Umschalter. Speichert über eine Server Action. Beim
 * Bearbeiten (`noteId`) erscheint ein Hinweis, wenn die Notiz inzwischen
 * anderswo geändert wurde.
 */
export function NoteEditor({
  action,
  noteId,
  initialTitle = "",
  initialContent = "",
  baseVersion,
  submitLabel,
  cancelHref,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  noteId?: string;
  initialTitle?: string;
  initialContent?: string;
  baseVersion?: number;
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, formAction] = useActionState(action, { ok: false });
  const [content, setContent] = useState(initialContent);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const saving = useRef(false);
  const remote = useRemoteChange(noteId, baseVersion, saving);
  const status = useRealtimeStatus();

  // Antwort der Action (Fehler, z. B. Konflikt) → Speichern ist vorbei.
  useEffect(() => {
    saving.current = false;
  }, [state.seq]);

  return (
    <form action={formAction} onSubmit={() => (saving.current = true)} className="flex flex-col gap-3">
      {noteId && <span hidden data-testid="realtime-status" data-status={status} />}
      {remote && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-accent-500 bg-accent-50 p-3 text-sm" data-testid="note-changed-remote">
          <span className="flex-1">
            {remote.kind === "deleted"
              ? "Diese Notiz wurde inzwischen gelöscht."
              : remote.kind === "moved"
                ? "Diese Notiz wurde inzwischen verschoben."
                : `Diese Notiz wurde inzwischen geändert (Version ${remote.version}). Deine Eingaben bleiben hier erhalten — beim Speichern wird der Konflikt gemeldet.`}
          </span>
          {remote.kind !== "deleted" && (
            <button type="button" className="btn" onClick={() => window.location.reload()}>
              Neu laden (verwirft deine Änderungen)
            </button>
          )}
        </div>
      )}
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
