"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";

import type { ActionState } from "@/lib/action";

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
 * Notiz. Zeitangaben („bis Freitag“) und `@Name` wirken wie in der Notiz.
 */
export function TaskQuickAdd({
  action,
  notes,
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  notes: Array<{ id: string; title: string }>;
}) {
  const [state, formAction] = useActionState(action, { ok: false });
  const [text, setText] = useState("");
  const [noteId, setNoteId] = useState("");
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
          placeholder="z. B. Geschenk besorgen bis Freitag @Name"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor="task-note" className="label">
            In Notiz
          </label>
          <select id="task-note" name="noteId" className="input" value={noteId} onChange={(e) => setNoteId(e.target.value)}>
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
