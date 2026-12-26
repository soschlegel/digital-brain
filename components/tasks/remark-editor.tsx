"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { saveTaskRemarkAction } from "@/app/(app)/projekte/task-actions";
import type { FormatCommand } from "@/components/content/editor/format";
import { ReferencePicker } from "@/components/content/editor/reference-picker";
import { SourceEditor, type SourceEditorHandle } from "@/components/content/editor/source-editor";
import { EditorToolbar } from "@/components/content/editor/toolbar";

/** Projekt oder Topic zum Verlinken: Beschriftung in der Auswahl und fertiges Markdown. */
export type PlaceLink = { label: string; markdown: string };

/**
 * Anmerkung einer Aufgabe: gelesen (`children`, auf dem Server gerendert)
 * oder im Bearbeiten-Modus mit den Bausteinen des Notiz-Editors
 * (Quelltextfeld, Werkzeugleiste, „Verweis einfügen“). Gespeichert wird
 * ausdrücklich, nicht automatisch; veralteter Stand → Meldung, der Text
 * bleibt im Feld.
 *
 * `live` (Live-Aktualisierung der Seite) hängt nur beim Lesen ein: Entfernt
 * jemand gleichzeitig die Aufgabenzeile, wird die Seite beim Neuladen zur
 * 404 — ungespeicherter Text ginge mit ihr verloren. So meldet erst das
 * Speichern, was sich geändert hat.
 */
export function RemarkEditor({
  taskId,
  noteId,
  place,
  remark,
  canEdit,
  placeLinks,
  live,
  children,
}: {
  taskId: string;
  noteId: string;
  place: { projectId: string; topicId: string | null };
  remark: { id: string; content: string; version: number } | null;
  canEdit: boolean;
  placeLinks: PlaceLink[];
  live: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  // Stand, auf dem die Bearbeitung beruht — bleibt, auch wenn die Seite inzwischen Neueres kennt.
  const [base, setBase] = useState<{ id: string | null; content: string; version: number } | null>(null);
  const [text, setText] = useState("");
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null);
  const [saving, start] = useTransition();
  const editor = useRef<SourceEditorHandle>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const editing = base !== null && canEdit;
  const dirty = editing && text !== base.content;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const open = () => {
    setBase({ id: remark?.id ?? null, content: remark?.content ?? "", version: remark?.version ?? 0 });
    setText(remark?.content ?? "");
    setError(null);
  };
  const close = () => {
    setBase(null);
    setPicker(false);
    setError(null);
    // Während der Bearbeitung ruhte die Live-Aktualisierung.
    router.refresh();
    requestAnimationFrame(() => editButton.current?.focus());
  };
  const cancel = () => {
    if (dirty && !window.confirm("Deine Änderungen an der Anmerkung verwerfen?")) return;
    close();
  };
  const save = () => {
    if (!base || saving) return;
    if (!dirty) return close();
    if (!text.trim() && base.version > 0 && !window.confirm("Die Anmerkung ist leer und wird gelöscht. Fortfahren?")) return;
    setError(null);
    start(async () => {
      try {
        const res = await saveTaskRemarkAction(taskId, { content: text, baseVersion: base.version, remarkId: base.id });
        if (res.ok) close();
        else setError({ message: res.error ?? "Die Anmerkung konnte nicht gespeichert werden.", conflict: res.conflict === true });
      } catch {
        setError({ message: "Keine Verbindung — die Anmerkung wurde nicht gespeichert.", conflict: false });
      }
    });
  };

  if (!editing) {
    return (
      <div className="flex min-w-0 flex-col gap-3">
        {live}
        {children}
        {canEdit && (
          <div>
            <button ref={editButton} type="button" className={remark ? "btn" : "btn-primary"} onClick={open} data-testid="remark-edit">
              {remark ? "Anmerkung bearbeiten" : "Anmerkung hinzufügen"}
            </button>
          </div>
        )}
      </div>
    );
  }

  const tool = "inline-flex h-10 items-center whitespace-nowrap rounded px-2 text-sm hover:bg-bg sm:h-8";
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="remark-editor">
      <EditorToolbar
        onCommand={(cmd: FormatCommand) => editor.current?.exec(cmd)}
        extra={
          <div className="flex shrink-0 items-center gap-0.5">
            <button type="button" className={tool} aria-expanded={picker} onClick={() => setPicker((v) => !v)}>
              Verweis einfügen
            </button>
            {placeLinks.length > 0 && (
              // Auswahl wirkt wie ein Menü: einfügen und zurück auf die Beschriftung.
              <select
                aria-label="Projekt oder Topic verlinken"
                className="h-10 max-w-48 rounded bg-transparent px-1 text-base hover:bg-bg sm:h-8 sm:text-sm"
                value=""
                onChange={(e) => {
                  const link = placeLinks[Number(e.target.value)];
                  if (link) editor.current?.insert(link.markdown);
                }}
                data-testid="remark-place-link"
              >
                <option value="">Projekt verlinken</option>
                {placeLinks.map((l, i) => (
                  <option key={l.markdown} value={i}>
                    {l.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        }
      />
      {picker && (
        <ReferencePicker
          projectId={place.projectId}
          topicId={place.topicId}
          excludeNoteId={noteId}
          onClose={() => {
            setPicker(false);
            editor.current?.focus();
          }}
          onPick={(markdown) => {
            setPicker(false);
            editor.current?.insert(markdown);
          }}
        />
      )}
      {/* 16 px am Handy: sonst zoomt iOS beim Antippen hinein. */}
      <SourceEditor
        ref={editor}
        initialDoc={base.content}
        label="Anmerkung (Markdown)"
        placeholder="Eine Idee, ein paar Sätze, später eine ganze Doku …"
        className="h-[45vh] min-h-[14rem] max-sm:[&_.cm-editor]:!text-base max-sm:[&_textarea]:!text-base"
        callbacks={{ onChange: setText, onSave: save }}
      />
      {error && (
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-danger/40 bg-surface p-3 text-sm text-danger" data-testid="remark-error">
          <p>
            {error.message}
            {error.conflict && " Dein Text steht noch hier und wurde nicht gespeichert — kopiere ihn, bevor du neu lädst."}
          </p>
          {error.conflict && (
            <div>
              <button type="button" className="btn text-ink" onClick={close}>
                Neu laden (verwirft deinen Text)
              </button>
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={saving} data-testid="remark-save">
          {saving ? "Speichert …" : "Speichern"}
        </button>
        <button type="button" className="btn" onClick={cancel} disabled={saving}>
          Abbrechen
        </button>
        <span className="text-xs text-muted">Markdown wie in Notizen. Kästchen in einer Anmerkung sind keine Aufgaben.</span>
      </div>
    </div>
  );
}
