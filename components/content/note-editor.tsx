"use client";

import { useActionState, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { useRealtime, useRealtimeStatus } from "@/components/realtime/realtime-provider";
import type { ActionState } from "@/lib/action";

import { countText, type FormatCommand } from "./editor/format";
import { SourceEditor, type SourceEditorHandle } from "./editor/source-editor";
import { EditorToolbar } from "./editor/toolbar";
import { useEditorViewMode, type EditorViewMode } from "./editor/view-mode";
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

/** Oberste Blöcke der Vorschau mit ihrer Quellzeile und Lage (für synchrones Scrollen). */
function previewBlocks(preview: HTMLElement): Array<{ line: number; top: number }> {
  const base = preview.getBoundingClientRect().top - preview.scrollTop;
  const out: Array<{ line: number; top: number }> = [];
  for (const el of preview.querySelectorAll<HTMLElement>("[data-line]")) {
    const line = Number(el.dataset.line);
    if (Number.isFinite(line)) out.push({ line, top: el.getBoundingClientRect().top - base });
  }
  return out;
}

const VIEW_LABEL: Record<EditorViewMode, string> = { text: "Text", split: "Geteilt", preview: "Vorschau" };

/**
 * Markdown-Editor für Notizen: Quelltext mit Hervorhebung (CodeMirror, nur
 * im Browser geladen), Werkzeugleiste und Kürzel, Ansichten Text / geteilt /
 * Vorschau (gemerkt; schmal nur umschaltbar), synchrones Scrollen, Vollbild,
 * Wort- und Zeichenzahl. Beim Bearbeiten (`noteId`) erscheint ein Hinweis,
 * wenn die Notiz inzwischen anderswo geändert wurde.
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
  const preview = useDeferredValue(content);
  const counts = useMemo(() => countText(preview), [preview]);
  const { mode, wide, setMode } = useEditorViewMode();
  const [fullscreen, setFullscreen] = useState(false);
  const saving = useRef(false);
  const remote = useRemoteChange(noteId, baseVersion, saving);
  const status = useRealtimeStatus();
  const editor = useRef<SourceEditorHandle>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);

  // Antwort der Action (Fehler, z. B. Konflikt) → Speichern ist vorbei.
  useEffect(() => {
    saving.current = false;
  }, [state.seq]);

  // Vollbild: Seite dahinter nicht scrollen lassen.
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [fullscreen]);

  const save = useCallback(() => form.current?.requestSubmit(), []);

  // --- Synchrones Scrollen (nur in der geteilten Ansicht) -------------------
  // Selbst gesetzte Scrollstände: das Echo-Ereignis der Gegenseite wird ignoriert.
  const echo = useRef<{ editor: number | null; preview: number | null }>({ editor: null, preview: null });
  const onEditorScroll = useCallback(() => {
    const ed = editor.current;
    const pv = previewRef.current;
    if (mode !== "split" || !ed || !pv) return;
    const expected = echo.current.editor;
    echo.current.editor = null;
    if (expected !== null && Math.abs(ed.scrollFraction() - expected) < 0.002) return;
    const blocks = previewBlocks(pv);
    const frac = ed.scrollFraction();
    let target: number;
    if (frac >= 0.999 || blocks.length === 0) {
      target = frac * (pv.scrollHeight - pv.clientHeight);
    } else {
      const line = ed.topLine();
      let i = -1;
      while (i + 1 < blocks.length && blocks[i + 1].line <= line) i++;
      const a = i >= 0 ? blocks[i] : { line: 1, top: 0 };
      const b = blocks[i + 1] ?? { line: Math.max(a.line + 1, content.split("\n").length + 1), top: pv.scrollHeight };
      target = a.top + ((line - a.line) / Math.max(1, b.line - a.line)) * (b.top - a.top);
    }
    const before = pv.scrollTop;
    pv.scrollTop = target;
    if (pv.scrollTop !== before) echo.current.preview = pv.scrollTop;
    // `content` nur für die letzte Zeilennummer; Neuberechnung je Ereignis genügt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  const onPreviewScroll = useCallback(() => {
    const ed = editor.current;
    const pv = previewRef.current;
    if (mode !== "split" || !ed || !pv) return;
    const expected = echo.current.preview;
    echo.current.preview = null;
    if (expected !== null && Math.abs(pv.scrollTop - expected) < 2) return;
    const max = pv.scrollHeight - pv.clientHeight;
    const blocks = previewBlocks(pv);
    const before = ed.scrollFraction();
    if (max > 0 && pv.scrollTop >= max - 1) ed.setScrollFraction(1);
    else if (blocks.length === 0) ed.setScrollFraction(max > 0 ? pv.scrollTop / max : 0);
    else {
      const top = pv.scrollTop;
      let i = -1;
      while (i + 1 < blocks.length && blocks[i + 1].top <= top) i++;
      const a = i >= 0 ? blocks[i] : { line: 1, top: 0 };
      const b = blocks[i + 1];
      ed.scrollToLine(b ? a.line + ((top - a.top) / Math.max(1, b.top - a.top)) * (b.line - a.line) : a.line);
    }
    const after = ed.scrollFraction();
    if (Math.abs(after - before) > 0.0005) echo.current.editor = after;
  }, [mode]);

  const onCommand = (cmd: FormatCommand) => editor.current?.exec(cmd);

  const views: EditorViewMode[] = wide ? ["text", "split", "preview"] : ["text", "preview"];
  const paneHeight = fullscreen ? "min-h-0 flex-1" : "h-[65vh] min-h-[20rem]";

  return (
    <form ref={form} action={formAction} onSubmit={() => (saving.current = true)} className="flex flex-col gap-3">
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
        <input
          id="note-title"
          name="title"
          className="input"
          defaultValue={initialTitle}
          required
          maxLength={200}
          autoFocus={!initialTitle}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
              e.preventDefault();
              save();
            }
          }}
        />
      </div>
      {baseVersion !== undefined && <input type="hidden" name="baseVersion" value={baseVersion} />}
      <input type="hidden" name="content" value={content} />

      <div
        className={fullscreen ? "fixed inset-0 z-50 flex flex-col gap-2 bg-bg p-3" : "flex flex-col gap-2"}
        data-testid="note-editor"
        data-view={mode}
        data-fullscreen={fullscreen ? "1" : "0"}
      >
        <div className="flex flex-wrap items-center gap-2">
          <EditorToolbar onCommand={onCommand} disabled={mode === "preview"} />
          <div className="ml-auto flex items-center gap-2">
            <div role="group" aria-label="Ansicht" className="inline-flex rounded-md border border-line bg-surface p-0.5">
              {views.map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={mode === v}
                  className={`rounded px-2.5 py-1 text-sm ${mode === v ? "bg-accent-600 text-white dark:text-black" : "hover:bg-bg"}`}
                  onClick={() => setMode(v)}
                >
                  {VIEW_LABEL[v]}
                </button>
              ))}
            </div>
            <button type="button" className="btn" aria-pressed={fullscreen} onClick={() => setFullscreen((f) => !f)}>
              {fullscreen ? "Vollbild beenden" : "Vollbild"}
            </button>
          </div>
        </div>

        <div className={`grid gap-3 ${mode === "split" ? "grid-cols-2" : "grid-cols-1"} ${fullscreen ? "min-h-0 flex-1" : ""}`}>
          <SourceEditor
            ref={editor}
            initialDoc={initialContent}
            label="Inhalt (Markdown)"
            placeholder="Markdown schreiben …"
            className={`${paneHeight} ${mode === "preview" ? "hidden" : ""}`}
            callbacks={{ onChange: setContent, onSave: save, onScroll: onEditorScroll }}
          />
          <div
            ref={previewRef}
            onScroll={onPreviewScroll}
            className={`card overflow-auto ${paneHeight} ${mode === "text" ? "hidden" : ""}`}
            data-testid="note-preview"
            aria-label="Vorschau"
            role="region"
          >
            {preview.trim() ? <Markdown sourceLines>{preview}</Markdown> : <p className="muted">Noch nichts geschrieben.</p>}
          </div>
        </div>

        <p className="text-xs text-muted" data-testid="note-counts" aria-live="off">
          {counts.words.toLocaleString("de-DE")} {counts.words === 1 ? "Wort" : "Wörter"} · {counts.chars.toLocaleString("de-DE")} Zeichen
          <span className="ml-2 hidden sm:inline">· Esc, dann Tab verlässt den Editor</span>
        </p>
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
