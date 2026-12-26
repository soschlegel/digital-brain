"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { saveTaskRemarkAction } from "@/app/(app)/projekte/task-actions";
import { actionFailure } from "@/components/connection";
import type { FormatCommand } from "@/components/content/editor/format";
import { ReferencePicker } from "@/components/content/editor/reference-picker";
import { SourceEditor, type SourceEditorHandle } from "@/components/content/editor/source-editor";
import { EditorToolbar } from "@/components/content/editor/toolbar";
import { runOwnChange } from "@/components/realtime/own-changes";

import type { RemarkEditorProps } from "./remark-editor";

/**
 * Bearbeiten-Modus einer Anmerkung (remark-editor.tsx lädt ihn erst beim
 * Öffnen). `onClose(saved)`: `saved` = die Antwort des Speicherns hat die neue
 * Seite schon mitgebracht.
 */
export function RemarkForm({ taskId, noteId, place, remark, placeLinks, onClose }: Pick<RemarkEditorProps, "taskId" | "noteId" | "place" | "remark" | "placeLinks"> & { onClose: (saved: boolean) => void }) {
  // Stand, auf dem die Bearbeitung beruht — bleibt, auch wenn die Seite inzwischen Neueres kennt.
  const [base] = useState(() => ({ id: remark?.id ?? null, content: remark?.content ?? "", version: remark?.version ?? 0 }));
  const [text, setText] = useState(base.content);
  const [picker, setPicker] = useState(false);
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null);
  const [saving, start] = useTransition();
  const editor = useRef<SourceEditorHandle>(null);
  const dirty = text !== base.content;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const cancel = () => {
    if (dirty && !window.confirm("Deine Änderungen an der Anmerkung verwerfen?")) return;
    onClose(false);
  };
  const save = () => {
    if (saving) return;
    if (!dirty) return onClose(false);
    if (!text.trim() && base.version > 0 && !window.confirm("Die Anmerkung ist leer und wird gelöscht. Fortfahren?")) return;
    setError(null);
    start(async () => {
      try {
        const res = await runOwnChange((id) => saveTaskRemarkAction(taskId, { content: text, baseVersion: base.version, remarkId: base.id }, id));
        if (res.ok) onClose(true);
        else setError({ message: res.error ?? "Die Anmerkung konnte nicht gespeichert werden.", conflict: res.conflict === true });
      } catch (err) {
        setError({ message: actionFailure(err, { retry: "Dein Text steht noch hier. Bitte erneut versuchen." }), conflict: false });
      }
    });
  };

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
              <button type="button" className="btn" onClick={() => onClose(false)}>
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
