"use client";

import { useEffect, useId, useRef, useState } from "react";

import { addTaskToListAction } from "@/app/(app)/projekte/task-actions";
import { runOwnChange } from "@/components/realtime/own-changes";
import { TASK_TEXT_MAX } from "@/lib/tasks/parse";

/**
 * Feld „+ Eintrag“ unter einer Aufgabenliste der gelesenen Notiz (nur mit
 * Schreibrecht, components/tasks/note-task-boxes.tsx). Enter oder der Knopf
 * hängt `- [ ] Text` ans Ende genau dieser Liste an (Server Action, Rechte
 * und Konfliktprüfung im Dienst). Das Feld bleibt fokussiert und wird sofort
 * geleert, damit man wie auf einem Einkaufszettel mehrere Einträge
 * hintereinander tippen kann — am Handy bleibt so auch die Tastatur offen.
 * Mehrere Einträge laufen nacheinander (Warteschlange), nicht gleichzeitig.
 */
export function TaskListAdd({ noteId, listLine, anchor }: { noteId: string; listLine: number; anchor: string }) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const input = useRef<HTMLInputElement>(null);
  // Nach dem Neuladen können sich Zeile und Wortlaut der Liste ändern
  // (Einträge weiter oben in der Notiz); eingereihte Einträge nehmen den neuesten Stand.
  const target = useRef({ listLine, anchor });
  useEffect(() => {
    target.current = { listLine, anchor };
  }, [listLine, anchor]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    input.current?.focus();
    if (!value) return;
    setText("");
    setError(null);
    setPending((n) => n + 1);
    queue.current = queue.current.then(async () => {
      try {
        const res = await runOwnChange((id) => addTaskToListAction(noteId, target.current.listLine, target.current.anchor, value, id));
        // Bei Erfolg bringt die Antwort der Action die neue Seite mit.
        if (!res.ok) {
          // Nicht neu laden: Wäre die Liste inzwischen weg, verschwänden mit
          // dem Feld auch Meldung und Text. Nichts verlieren: den Text zurück
          // ins Feld, wenn dort nichts Neues steht.
          setError(res.error ?? "Der Eintrag konnte nicht hinzugefügt werden.");
          setText((cur) => cur || value);
        }
      } catch {
        setError("Keine Verbindung — der Eintrag wurde nicht gespeichert.");
        setText((cur) => cur || value);
      } finally {
        setPending((n) => n - 1);
      }
    });
  };

  return (
    <form onSubmit={submit} className="my-1 flex max-w-[75ch] flex-col" data-testid="task-list-add" data-list-line={listLine}>
      <div className="flex items-center gap-2">
        {/* Platz des Kästchens: Das Plus steht in der Spalte der Checkboxen. */}
        <span aria-hidden="true" className="inline-flex w-5 shrink-0 justify-center text-lg leading-none text-muted sm:w-4">
          +
        </span>
        <label htmlFor={id} className="sr-only">
          Neuer Eintrag in dieser Liste
        </label>
        <input
          ref={input}
          id={id}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Eintrag"
          maxLength={TASK_TEXT_MAX}
          autoComplete="off"
          enterKeyHint="enter"
          className="min-h-11 min-w-0 flex-1 rounded border-b border-dashed border-line bg-transparent px-1 text-[inherit] outline-none placeholder:text-muted focus:border-solid focus:border-accent-500 sm:min-h-8"
          data-testid="task-list-add-input"
        />
        {text.trim() && (
          <button type="submit" className="btn min-h-11 shrink-0 sm:min-h-8" data-testid="task-list-add-submit">
            Hinzufügen
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="ml-7 mt-1 text-xs text-danger" data-testid="task-list-add-error">
          {error}
        </p>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {pending > 0 ? "Wird hinzugefügt …" : ""}
      </span>
    </form>
  );
}
