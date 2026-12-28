"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { MAYBE_ADDED } from "@/components/connection";
import { PlacePicker, type PickerProject } from "@/components/places/place-picker";
import { ownFormAction } from "@/components/realtime/own-form-action";
import { PublicTopicNotice } from "@/components/shares/public-topic-notice";
import type { ActionState } from "@/lib/action";
import { findPlace } from "@/lib/places/picker";

import { DueHint } from "./due-hint";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn-primary" disabled={pending}>
      {pending ? "Legt an…" : "Aufgabe anlegen"}
    </button>
  );
}

/**
 * Schnelleingabe „Neue Aufgabe“: eine Zeile Text, Ziel ist die Sammel-Notiz
 * „Aufgaben“ dieses Ortes (wird bei Bedarf angelegt) oder eine gewählte
 * Notiz. `@Datum` („bis @Freitag“) und `@Name` wirken wie in der Notiz; ein
 * Datum ohne `@` bietet `DueHint` an.
 */
export function TaskQuickAdd({
  action,
  notes,
  notesTotal,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  notes: Array<{ id: string; title: string }>;
  /** Zahl aller Notizen am Ort — steht dabei, wenn die Auswahl nur einen Teil zeigt. */
  notesTotal: number;
}) {
  const [state, formAction] = useActionState(ownFormAction(action, MAYBE_ADDED), { ok: false });
  const [text, setText] = useState("");
  const [noteId, setNoteId] = useState("");
  const noteRef = useRef<HTMLSelectElement>(null);
  // React setzt das Formular nach jeder Action zurück, auch nach einem Fehler:
  // Die Auswahl spränge auf „Sammel-Notiz“ und der nächste Versuch landete dort.
  useEffect(() => {
    if (noteRef.current && noteRef.current.value !== noteId) noteRef.current.value = noteId;
  }, [state.seq, noteId]);
  const [lastSeq, setLastSeq] = useState(state.seq);
  if (state.seq !== lastSeq) {
    setLastSeq(state.seq);
    if (state.ok) setText("");
  }
  return (
    <form action={formAction} className="card flex flex-col gap-3" data-testid="task-quick-add">
      <div>
        <label htmlFor="task-text" className="label">
          Neue Aufgabe
        </label>
        <input
          id="task-text"
          name="text"
          className="input"
          required
          maxLength={500}
          autoComplete="off"
          enterKeyHint="done"
          placeholder="z. B. Geschenk besorgen bis @Freitag @Name"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <DueHint text={text} onMark={setText} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor="task-note" className="label">
            In Notiz
          </label>
          <select ref={noteRef} id="task-note" name="noteId" className="input" value={noteId} onChange={(e) => setNoteId(e.target.value)}>
            <option value="">Sammel-Notiz „Aufgaben“</option>
            {notes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}
              </option>
            ))}
          </select>
        </div>
        <Submit />
      </div>
      {notesTotal > notes.length && (
        <p className="text-xs text-muted" data-testid="task-notes-limited">
          Zur Wahl stehen die {notes.length} zuletzt geänderten von {notesTotal} Notizen. In eine andere schreibst du die Aufgabe direkt.
        </p>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      {state.ok && state.message && (
        <p role="status" className="text-sm text-muted" data-testid="task-saved">
          {state.message}
        </p>
      )}
    </form>
  );
}

/**
 * „+ Aufgabe“ auf der Sammelseite /aufgaben: Text und Ort (Ortswahl wie bei
 * der Schnellnotiz, nur Orte mit Schreibrecht). Ziel ist die Sammel-Notiz
 * „Aufgaben“ des Orts.
 */
export function TaskQuickAddAnywhere({
  action,
  targets,
  places,
  defaultTarget,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  /** Ziele für das native `<select>` (ohne JavaScript). */
  targets: Array<{ value: string; label: string }>;
  places: PickerProject[];
  defaultTarget: string;
}) {
  const [state, formAction] = useActionState(ownFormAction(action, MAYBE_ADDED), { ok: false });
  const [text, setText] = useState("");
  const [target, setTarget] = useState(defaultTarget);
  const [lastSeq, setLastSeq] = useState(state.seq);
  if (state.seq !== lastSeq) {
    setLastSeq(state.seq);
    if (state.ok) setText("");
  }
  return (
    <form action={formAction} className="card flex flex-col gap-3" data-testid="task-quick-add">
      <div>
        <label htmlFor="task-text" className="label">
          Neue Aufgabe
        </label>
        <input
          id="task-text"
          name="text"
          className="input max-sm:min-h-11"
          required
          maxLength={500}
          autoComplete="off"
          enterKeyHint="done"
          placeholder="z. B. Schornsteinfeger anrufen @morgen"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <DueHint text={text} onMark={setText} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <PlacePicker
            id="task-target"
            name="target"
            label="Ort"
            projects={places}
            value={target}
            onChange={setTarget}
            testId="task-target"
            publicNotice="none"
            fallback={
              <div>
                <label htmlFor="task-target" className="label">
                  Ort
                </label>
                <select id="task-target" name="target" className="input" value={target} onChange={(e) => setTarget(e.target.value)} required>
                  {targets.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            }
          />
        </div>
        <Submit />
      </div>
      {findPlace(places, target)?.topic?.shared && <PublicTopicNotice />}
      <p className="text-xs text-muted">Landet in der Notiz „Aufgaben“ am gewählten Ort. Ein Datum mit @ („bis @Freitag“) wird zur Fälligkeit, @Name macht jemanden zuständig.</p>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      {state.ok && state.message && (
        <p role="status" className="text-sm text-muted" data-testid="task-saved">
          {state.message}
        </p>
      )}
    </form>
  );
}
