"use client";

import { useActionState, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

import { HelpLink } from "@/components/HelpLink";
import { FULLSCREEN_OVERLAY, FullscreenToggle, useFullscreen } from "@/components/fullscreen";
import { useRealtime, useRealtimeStatus } from "@/components/realtime/realtime-provider";
import type { ActionState } from "@/lib/action";
import { formatBytes } from "@/lib/format-bytes";

import {
  ATTACHMENT_FOLDER,
  attachmentMarkdown,
  attachmentName,
  stripOrphanPlaceholders,
  uploadAttachment,
  uploadPlaceholder,
} from "./editor/attachments";
import { clientCodeRenderer } from "./code-block-client";
import { saveStatusText, useNoteSaver, type SaveStatus } from "./editor/autosave";
import { ReferencePicker } from "./editor/reference-picker";
import { countText, type FormatCommand } from "./editor/format";
import { SourceEditor, type SourceEditorHandle } from "./editor/source-editor";
import { EditorToolbar } from "./editor/toolbar";
import { useEditorViewMode, type EditorViewMode } from "./editor/view-mode";
import { Markdown } from "./markdown";

type Remote = { kind: "updated"; version: number } | { kind: "moved" } | { kind: "deleted" };

/**
 * Hinweis, wenn die Notiz woanders geändert, verschoben oder gelöscht wurde,
 * während sie hier bearbeitet wird. Der Editor-Inhalt wird NIE
 * überschrieben. Eigene Speicherungen (auch automatische) erzeugen ebenfalls
 * Ereignisse — sie haben höchstens die zuletzt gespeicherte Version bzw.
 * kommen an, während die Speicherung noch läuft.
 */
function useRemoteChange(noteId: string | undefined, savedVersion: () => number, saving: React.RefObject<boolean>) {
  const [remote, setRemote] = useState<Remote | null>(null);
  useRealtime("note.updated", (d) => {
    if (!noteId || d.noteId !== noteId) return;
    const base = savedVersion();
    if (d.version <= base) return;
    if (saving.current && d.version === base + 1) return;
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
/** Zwei Esc im Textfeld innerhalb dieser Zeit beenden das Vollbild. */
const DOUBLE_ESCAPE_MS = 1000;

export type NotePlace = { projectId: string; topicId: string | null };

type CreateProps = {
  mode: "create";
  place: NotePlace;
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  cancelHref: string;
  /** Hinweis über dem Titel (öffentlich geteiltes Topic). */
  notice?: ReactNode;
};

type EditProps = {
  mode: "edit";
  place: NotePlace;
  noteId: string;
  initialTitle: string;
  initialContent: string;
  version: number;
  /** Ansicht der Notiz (Schließen). */
  viewHref: string;
  /** Liste der Notizen dieses Orts (für die Adresse einer Kopie). */
  listHref: string;
  /** Hinweis über dem Titel (öffentlich geteiltes Topic). */
  publicNotice?: ReactNode;
};

/**
 * Markdown-Editor für Notizen: Quelltext mit Hervorhebung (CodeMirror, nur
 * im Browser geladen), Werkzeugleiste und Kürzel, Ansichten Text / geteilt /
 * Vorschau (gemerkt; schmal nur umschaltbar), synchrones Scrollen, Vollbild,
 * Wort- und Zeichenzahl.
 *
 * Anlegen (`mode: "create"`): Die Notiz entsteht erst mit „Anlegen“ (Server
 * Action) — vorher gibt es nichts, wohin automatisch gespeichert werden
 * könnte. Bearbeiten (`mode: "edit"`): automatisches Speichern
 * (useNoteSaver), Status sichtbar, Konflikte ohne Überschreiben.
 */
export function NoteEditor(props: CreateProps | EditProps) {
  return props.mode === "create" ? <CreateNoteEditor {...props} /> : <EditNoteEditor {...props} />;
}

function Submit({ label, className }: { label: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={`btn-primary ${className ?? ""}`} disabled={pending}>
      {pending ? "Legt an …" : label}
    </button>
  );
}

function CreateNoteEditor({ place, action, cancelHref, notice }: CreateProps) {
  const [state, formAction] = useActionState(action, { ok: false });
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  useEffect(() => {
    submitting.current = false;
  }, [state.seq]);
  // Warnung beim Verlassen, solange etwas geschrieben, aber nicht angelegt ist.
  const hasInput = Boolean(title.trim() || content.trim());
  useEffect(() => {
    if (!hasInput) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!submitting.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasInput]);
  return (
    <form ref={form} action={formAction} onSubmit={() => (submitting.current = true)} className="flex flex-col gap-3">
      <EditorShell
        place={place}
        title={title}
        onTitle={setTitle}
        initialContent=""
        content={content}
        onContent={setContent}
        onSave={() => form.current?.requestSubmit()}
        notice={notice}
        status={<span className="text-xs text-muted max-sm:hidden">Noch nicht angelegt — „Anlegen“ speichert die Notiz.</span>}
        headActions={<Submit label="Anlegen" />}
        actions={
          <>
            {/* Schmal steht „Anlegen“ oben im haftenden Kopf. */}
            <Submit label="Anlegen" className="max-sm:hidden" />
            <a href={cancelHref} className="btn">
              Abbrechen
            </a>
            {state.error && (
              <span role="alert" className="text-sm text-danger">
                {state.error}
              </span>
            )}
          </>
        }
      />
      <input type="hidden" name="content" value={content} />
    </form>
  );
}

function EditNoteEditor({ place, noteId, initialTitle, initialContent: storedContent, version, viewHref, listHref, publicNotice }: EditProps) {
  // Platzhalter abgebrochener Uploads (Seite während des Hochladens verlassen)
  // entfernen; das automatische Speichern schreibt den bereinigten Stand.
  const [orphans] = useState(() => stripOrphanPlaceholders(storedContent));
  const initialContent = orphans.text;
  const [title, setTitle] = useState(initialTitle);
  const [content, setContent] = useState(initialContent);
  const draft = useRef({ title: initialTitle, content: initialContent });
  // Vor den Effekten nachführen: der Speicherer liest den Entwurf im Effekt unten.
  useLayoutEffect(() => {
    draft.current = { title, content };
  }, [title, content]);
  const saver = useNoteSaver({ noteId, initial: { title: initialTitle, content: storedContent, version }, getDraft: () => draft.current });
  const remote = useRemoteChange(noteId, saver.savedVersion, saver.saving);
  const realtime = useRealtimeStatus();
  const [copy, setCopy] = useState<{ state: "idle" | "busy" | "done" | "error"; href?: string; message?: string }>({ state: "idle" });

  // Nach jeder Änderung (auch des Titels) den Speicherer benachrichtigen.
  const { changed } = saver;
  useEffect(() => {
    changed();
  }, [title, content, changed]);

  const saveAsCopy = async () => {
    setCopy({ state: "busy" });
    try {
      const res = await fetch("/api/notizen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ projectId: place.projectId, topicId: place.topicId, title: `${title.trim() || initialTitle} (Kopie)`.slice(0, 200), content }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !data.id) throw new Error(data.error ?? `Fehler ${res.status}`);
      saver.allowLeave();
      setCopy({ state: "done", href: `${listHref}/${data.id}` });
    } catch (err) {
      setCopy({ state: "error", message: err instanceof Error ? err.message : "Kopie fehlgeschlagen." });
    }
  };

  const reload = () => {
    saver.allowLeave();
    window.location.reload();
  };

  const close = async () => {
    if (saver.isDirty() && saver.status.state !== "conflict") {
      const ok = await saver.saveNow();
      if (!ok) return;
    }
    if (saver.status.state === "conflict") saver.allowLeave();
    window.location.assign(viewHref);
  };

  const conflict = saver.status.state === "conflict";

  // Hinweise und Knöpfe liegen im EditorShell, damit sie auch im Vollbild
  // sichtbar und erreichbar bleiben.
  const notice = (
    <>
      {publicNotice}
      {orphans.removed.length > 0 && (
        <p role="status" className="rounded-md border border-line bg-surface p-2 text-sm" data-testid="note-orphan-uploads">
          {orphans.removed.length === 1 ? "Ein abgebrochener Upload" : `${orphans.removed.length} abgebrochene Uploads`} (
          {orphans.removed.join(", ")}) wurde{orphans.removed.length === 1 ? "" : "n"} aus dem Text entfernt — die Seite wurde
          während des Hochladens verlassen. Bitte die Datei bei Bedarf erneut einfügen.
        </p>
      )}
      {(conflict || remote) && (
        <div role="status" className="flex flex-col gap-2 rounded-md border border-accent-500 bg-accent-50 p-3 text-sm" data-testid="note-changed-remote">
          <p>
            {remote?.kind === "deleted"
              ? "Diese Notiz wurde inzwischen gelöscht. Dein Stand ist nur noch hier vorhanden."
              : remote?.kind === "moved"
                ? "Diese Notiz wurde inzwischen verschoben."
                : `Diese Notiz wurde inzwischen anderswo geändert${remote?.kind === "updated" ? ` (Version ${remote.version})` : ""}. Deine Eingaben bleiben hier erhalten${conflict ? " — sie wurden nicht gespeichert, um nichts zu überschreiben" : " — beim Speichern wird der Konflikt gemeldet"}.`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {remote?.kind !== "deleted" && (
              <button type="button" className="btn" onClick={reload}>
                Neu laden (verwirft deinen Stand)
              </button>
            )}
            <button type="button" className="btn" onClick={() => void saveAsCopy()} disabled={copy.state === "busy" || copy.state === "done"}>
              Meinen Stand als Kopie sichern
            </button>
            {copy.state === "done" && copy.href && (
              <a className="link" href={copy.href} data-testid="note-copy-link">
                Kopie öffnen
              </a>
            )}
            {copy.state === "error" && <span className="text-danger">{copy.message}</span>}
          </div>
        </div>
      )}
    </>
  );

  return (
    <div className="flex flex-col gap-3">
      <span hidden data-testid="realtime-status" data-status={realtime} />
      <EditorShell
        place={place}
        noteId={noteId}
        title={title}
        onTitle={setTitle}
        initialContent={initialContent}
        content={content}
        onContent={setContent}
        onSave={() => void saver.saveNow()}
        status={<SaveStatusBadge status={saver.status} />}
        notice={notice}
        actions={
          <>
            {/* Schmal ist „Fertig“ oben die Hauptaktion; „Speichern“ (feste Version) tritt zurück. */}
            <button type="button" className="btn-primary max-sm:border max-sm:border-line max-sm:bg-surface max-sm:font-medium max-sm:text-ink" onClick={() => void saver.saveNow()} disabled={conflict || saver.status.state === "saving"}>
              Speichern
            </button>
            {/* Schmal übernimmt „Fertig“ oben im Kopf das Schließen. */}
            <button type="button" className="btn max-sm:hidden" onClick={() => void close()}>
              Schließen
            </button>
            <span className="text-xs text-muted">Speichert automatisch; „Speichern“ (Strg+S) legt eine feste Version an.</span>
          </>
        }
        headActions={
          <button type="button" className="btn-primary" onClick={() => void close()} disabled={saver.status.state === "saving"} data-testid="note-done">
            Fertig
          </button>
        }
      />
    </div>
  );
}

function SaveStatusBadge({ status }: { status: SaveStatus }) {
  const tone = status.state === "conflict" || status.state === "error" ? "text-danger" : status.state === "offline" ? "text-accent-700" : "text-muted";
  return (
    <span role="status" className={`text-xs ${tone}`} data-testid="note-save-status" data-state={status.state}>
      {saveStatusText(status)}
    </span>
  );
}

type UploadItem = { key: string; name: string; size: number; loaded: number; state: "uploading" | "done" | "error"; error?: string };

/**
 * Bilder/Dateien aus Einfügen, Ziehen oder Auswahl hochladen: sofort ein
 * Platzhalter im Text, nach dem Hochladen der Verweis (siehe attachments.ts).
 */
function useAttachmentUploads(place: NotePlace, editor: React.RefObject<SourceEditorHandle | null>) {
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const update = (key: string, patch: Partial<UploadItem>) => setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...patch } : u)));
  const addFiles = (files: File[], pos: number | null): boolean => {
    const ed = editor.current;
    if (!ed || files.length === 0) return false;
    const items = files.map((file) => ({ file, key: Math.random().toString(36).slice(2, 10), name: attachmentName(file) }));
    ed.insert(items.map((i) => uploadPlaceholder(i.key, i.name)).join("\n"), pos === null ? {} : { at: pos });
    setUploads((list) => [...list, ...items.map((i) => ({ key: i.key, name: i.name, size: i.file.size, loaded: 0, state: "uploading" as const }))].slice(-10));
    void (async () => {
      for (const i of items) {
        try {
          const res = await uploadAttachment(i.file, i.name, place, (loaded) => update(i.key, { loaded }));
          editor.current?.replaceText(uploadPlaceholder(i.key, i.name), attachmentMarkdown(res.name, res.id));
          update(i.key, { state: "done", loaded: i.file.size, name: res.name });
        } catch (err) {
          editor.current?.replaceText(uploadPlaceholder(i.key, i.name), "");
          update(i.key, { state: "error", error: err instanceof Error ? err.message : String(err) });
        }
      }
    })();
    return true;
  };
  return { uploads, addFiles };
}

/** Titel, Werkzeugleiste, Ansichten, Editor und Vorschau — gemeinsam für Anlegen und Bearbeiten. */
function EditorShell({
  place,
  noteId,
  title,
  onTitle,
  initialContent,
  content,
  onContent,
  onSave,
  status,
  notice,
  actions,
  headActions,
}: {
  place: NotePlace;
  noteId?: string;
  title: string;
  onTitle: (t: string) => void;
  initialContent: string;
  content: string;
  onContent: (c: string) => void;
  onSave: () => void;
  status: ReactNode;
  /** Hinweise über dem Titel (Änderung von anderswo, abgebrochene Uploads). */
  notice?: ReactNode;
  /** Knöpfe unter dem Editor (Speichern/Schließen bzw. Anlegen/Abbrechen). */
  actions: ReactNode;
  /** Schmal: Knöpfe im haftenden Kopf neben Ansicht und Status („Fertig“ bzw. „Anlegen“). */
  headActions?: ReactNode;
}) {
  const preview = useDeferredValue(content);
  const counts = useMemo(() => countText(preview), [preview]);
  const { mode, wide, setMode } = useEditorViewMode();
  const editor = useRef<SourceEditorHandle>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  // Zeilenzahl für den Bildlauf-Abgleich; als Ref, damit die Scroll-Handler
  // nicht bei jeder Eingabe neu entstehen.
  const lineCount = useRef(1);
  const lines = useMemo(() => preview.split("\n").length, [preview]);
  useEffect(() => {
    lineCount.current = lines;
  }, [lines]);

  // Vollbild. Im Textfeld (CodeMirror) gehört ein einzelnes Esc dem
  // Tastatur-Ausweg (Esc, dann Tab) bzw. der offenen @-Liste; erst ein
  // zweites Esc kurz danach beendet das Vollbild. Außerhalb des Textfelds
  // beendet Esc es sofort, sofern niemand die Taste behandelt (Verweis-Dialog).
  const lastEditorEscape = useRef(0);
  const { fullscreen, toggle: toggleFullscreen } = useFullscreen({
    onEscape: (e) => {
      const cm = e.target instanceof Element ? e.target.closest(".cm-editor") : null;
      if (!cm) {
        lastEditorEscape.current = 0;
        return undefined;
      }
      if (cm.querySelector(".cm-tooltip-autocomplete")) {
        lastEditorEscape.current = 0;
        return "keep";
      }
      const now = Date.now();
      if (now - lastEditorEscape.current < DOUBLE_ESCAPE_MS) {
        lastEditorEscape.current = 0;
        return "exit";
      }
      lastEditorEscape.current = now;
      return "keep";
    },
  });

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
      const b = blocks[i + 1] ?? { line: Math.max(a.line + 1, lineCount.current + 1), top: pv.scrollHeight };
      target = a.top + ((line - a.line) / Math.max(1, b.line - a.line)) * (b.top - a.top);
    }
    const before = pv.scrollTop;
    pv.scrollTop = target;
    if (pv.scrollTop !== before) echo.current.preview = pv.scrollTop;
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
  const { uploads, addFiles } = useAttachmentUploads(place, editor);
  const fileInput = useRef<HTMLInputElement>(null);
  const [linkPicker, setLinkPicker] = useState(false);
  const insertTools = (
    <div className="flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        className="inline-flex h-10 items-center whitespace-nowrap rounded px-2 text-sm hover:bg-bg disabled:opacity-50 sm:h-8"
        title="Bild oder Datei einfügen (auch per Einfügen aus der Zwischenablage oder Ziehen in den Text)"
        disabled={mode === "preview"}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => fileInput.current?.click()}
      >
        Bild/Datei
      </button>
      <input
        ref={fileInput}
        type="file"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label="Bild oder Datei einfügen"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []), null);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        className="inline-flex h-10 items-center whitespace-nowrap rounded px-2 text-sm hover:bg-bg disabled:opacity-50 sm:h-8"
        aria-expanded={linkPicker}
        disabled={mode === "preview"}
        onClick={() => setLinkPicker((v) => !v)}
      >
        Verweis einfügen
      </button>
    </div>
  );

  const views: EditorViewMode[] = wide ? ["text", "split", "preview"] : ["text", "preview"];
  const paneHeight = fullscreen ? "min-h-0 flex-1" : "h-[65vh] min-h-[20rem]";

  // Ein Baum für beide Zustände: Im Vollbild wechseln nur die Klassen, der
  // Editor (CodeMirror samt Undo-Verlauf) bleibt derselbe.
  return (
    <div
      className={fullscreen ? `${FULLSCREEN_OVERLAY} gap-2` : "flex flex-col gap-3"}
      data-testid="note-editor"
      data-view={mode}
      data-fullscreen={fullscreen ? "1" : "0"}
    >
      {notice}
      {/* Schmal ohne sichtbares „Titel“ (steht als Platzhalter im Feld), die Hilfe in derselben Zeile. */}
      <div className={fullscreen ? "flex items-center gap-2" : "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2"}>
        <label htmlFor="note-title" className={fullscreen ? "sr-only" : "label max-sm:sr-only sm:col-span-2"}>
          Titel
        </label>
        <input
          id="note-title"
          name="title"
          className="input"
          value={title}
          onChange={(e) => onTitle(e.target.value)}
          required
          maxLength={200}
          autoFocus={!title}
          placeholder="Titel"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
              e.preventDefault();
              onSave();
            }
          }}
        />
        <HelpLink to="notizEditor" compact className={fullscreen ? "!hidden" : ""} />
      </div>

      <div className={fullscreen ? "flex min-h-0 flex-1 flex-col gap-2" : "flex flex-col gap-2"}>
        {/* Schmal: Die Zeile löst sich auf (contents), damit der Kopf mit Ansicht,
            Speicherstatus und „Fertig“ als eigenes Element über der Werkzeugleiste
            stehen und beim Scrollen oben haften kann (sticky braucht dafür den
            hohen Spaltencontainer als Elternteil). Breit wie bisher eine Zeile. */}
        <div className="flex flex-wrap items-center gap-2 max-sm:contents">
          <EditorToolbar onCommand={onCommand} disabled={mode === "preview"} extra={insertTools} />
          <div
            className={`ml-auto flex items-center gap-2 max-sm:-order-1 max-sm:w-full ${fullscreen ? "" : "max-sm:sticky max-sm:top-[calc(max(0.5rem,env(safe-area-inset-top))+3.25rem+1px)] max-sm:z-20 max-sm:-mx-1 max-sm:bg-bg/95 max-sm:px-1 max-sm:py-1 max-sm:backdrop-blur"}`}
            data-testid="editor-head"
          >
            <span className="min-w-0 sm:order-first max-sm:flex-1 max-sm:leading-tight">{status}</span>
            <div role="group" aria-label="Ansicht" className="inline-flex rounded-md border border-line bg-surface p-0.5 max-sm:-order-1">
              {views.map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={mode === v}
                  className={`min-h-10 rounded px-2.5 py-1 text-sm sm:min-h-0 ${mode === v ? "bg-accent-600 text-white" : "hover:bg-bg"}`}
                  onClick={() => setMode(v)}
                >
                  {VIEW_LABEL[v]}
                </button>
              ))}
            </div>
            {headActions && <div className="flex shrink-0 items-center gap-2 sm:hidden">{headActions}</div>}
            <FullscreenToggle
              fullscreen={fullscreen}
              labelClassName="max-sm:sr-only"
              onToggle={() => {
                lastEditorEscape.current = 0;
                toggleFullscreen();
              }}
            />
          </div>
        </div>

        {linkPicker && (
          <ReferencePicker
            projectId={place.projectId}
            topicId={place.topicId}
            excludeNoteId={noteId}
            onClose={() => {
              setLinkPicker(false);
              editor.current?.focus();
            }}
            onPick={(markdown) => {
              setLinkPicker(false);
              editor.current?.insert(markdown);
            }}
          />
        )}

        <div className={`grid gap-3 ${mode === "split" ? "grid-cols-2" : "grid-cols-1"} ${fullscreen ? "min-h-0 flex-1" : ""}`}>
          <SourceEditor
            ref={editor}
            initialDoc={initialContent}
            label="Inhalt (Markdown)"
            placeholder="Markdown schreiben …"
            mentionPlace={place}
            className={`${paneHeight} ${mode === "preview" ? "hidden" : ""}`}
            callbacks={{ onChange: onContent, onSave, onScroll: onEditorScroll, onFiles: addFiles }}
          />
          <div
            ref={previewRef}
            onScroll={onPreviewScroll}
            className={`card overflow-auto ${paneHeight} ${mode === "text" ? "hidden" : ""}`}
            data-testid="note-preview"
            aria-label="Vorschau"
            role="region"
          >
            {preview.trim() ? <Markdown sourceLines diagrams renderCode={clientCodeRenderer}>{preview}</Markdown> : <p className="muted">Noch nichts geschrieben.</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-xs text-muted" data-testid="note-counts">
            {counts.words.toLocaleString("de-DE")} {counts.words === 1 ? "Wort" : "Wörter"} · {counts.chars.toLocaleString("de-DE")} Zeichen
            <span className="ml-2 hidden sm:inline">
              · Esc, dann Tab verlässt den Editor{fullscreen ? " · Esc zweimal beendet das Vollbild" : ""}
            </span>
          </p>
        </div>
        {uploads.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs" data-testid="note-uploads" aria-label="Hochgeladene Anhänge">
            {uploads.map((u) => (
              <li key={u.key} className="flex items-center gap-2" data-state={u.state}>
                <span className="min-w-0 flex-1 truncate">{u.name}</span>
                {u.state === "error" ? (
                  <span className="text-danger" role="alert">
                    {u.error}
                  </span>
                ) : (
                  <>
                    <progress className="h-1.5 w-28" max={Math.max(u.size, 1)} value={u.state === "done" ? Math.max(u.size, 1) : u.loaded} />
                    <span className="w-20 text-right text-muted">{u.state === "done" ? `fertig · ${formatBytes(u.size)}` : `${Math.round((u.loaded / Math.max(u.size, 1)) * 100)} %`}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className={`text-xs text-muted ${fullscreen ? "hidden" : ""}`}>
          Bilder und Dateien landen im Ordner „{ATTACHMENT_FOLDER}“ dieses Orts und bleiben dort eigenständige Dateien.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3" data-testid="note-actions">
        {actions}
      </div>
    </div>
  );
}
