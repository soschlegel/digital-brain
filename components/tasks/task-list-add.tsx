"use client";

import { useEffect, useId, useRef, useState } from "react";

import { addTaskToListAction } from "@/app/(app)/projekte/task-actions";
import { actionFailure, MAYBE_ADDED } from "@/components/connection";
import { useLeaveGuard } from "@/components/leave-guard";
import { runOwnChange } from "@/components/realtime/own-changes";
import { PublicTopicNotice } from "@/components/shares/public-topic-notice";
import { TASK_TEXT_MAX } from "@/lib/tasks/parse";

import { DueHint } from "./due-hint";

/**
 * Feld „+ Eintrag“ unter einer Aufgabenliste der gelesenen Notiz (nur mit
 * Schreibrecht, components/tasks/note-task-boxes.tsx). Enter oder der Knopf
 * hängt `- [ ] Text` ans Ende genau dieser Liste an (Server Action, Rechte
 * und Konfliktprüfung im Dienst). Das Feld bleibt fokussiert und wird sofort
 * geleert, damit man wie auf einem Einkaufszettel mehrere Einträge
 * hintereinander tippen kann — am Handy bleibt so auch die Tastatur offen.
 * Mehrere Einträge laufen nacheinander (Warteschlange), nicht gleichzeitig.
 * Was nicht gespeichert wurde, kommt zurück ins Feld; steht dort schon
 * Neues, darunter in eine Liste zum erneuten Hinzufügen oder Verwerfen.
 */
export function TaskListAdd({ noteId, listLine, anchor, publicTopic = false }: { noteId: string; listLine: number; anchor: string; publicTopic?: boolean }) {
  const id = useId();
  const [text, setTextState] = useState("");
  // Auch die Warteschlange muss wissen, ob im Feld gerade etwas steht.
  const typed = useRef("");
  const setText = (value: string) => {
    typed.current = value;
    setTextState(value);
  };
  const [failed, setFailed] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  // Das Feld ist schon leer: Ein Neuladen nähme den Eintrag unbemerkt mit.
  useLeaveGuard(pending > 0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const input = useRef<HTMLInputElement>(null);
  // Nach dem Neuladen können sich Zeile und Wortlaut der Liste ändern
  // (Einträge weiter oben in der Notiz); eingereihte Einträge nehmen den neuesten Stand.
  const target = useRef({ listLine, anchor });
  useEffect(() => {
    target.current = { listLine, anchor };
  }, [listLine, anchor]);

  const giveBack = (value: string) => {
    if (typed.current) setFailed((list) => [...list, value]);
    else setText(value);
  };
  const add = (value: string) => {
    setError(null);
    setPending((n) => n + 1);
    queue.current = queue.current.then(async () => {
      try {
        const res = await runOwnChange((id) => addTaskToListAction(noteId, target.current.listLine, target.current.anchor, value, id));
        // Bei Erfolg bringt die Antwort der Action die neue Seite mit.
        if (!res.ok) {
          // Nicht neu laden: Wäre die Liste inzwischen weg, verschwänden mit
          // dem Feld auch Meldung und Text.
          setError(res.error ?? "Der Eintrag konnte nicht hinzugefügt werden.");
          giveBack(value);
        }
      } catch (err) {
        giveBack(value);
        setError(actionFailure(err, MAYBE_ADDED));
      } finally {
        setPending((n) => n - 1);
      }
    });
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = text.trim();
    input.current?.focus();
    if (!value) return;
    setText("");
    add(value);
  };
  const drop = (index: number) => {
    setFailed((list) => list.filter((_, i) => i !== index));
    input.current?.focus();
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
      <DueHint text={text} onMark={setText} className="ml-7" />
      {/* Erst beim Tippen: Das Feld steht unter jeder Liste, der Hinweis sonst auch. */}
      {publicTopic && text.trim() && <PublicTopicNotice className="ml-7 mt-1" />}
      {error && (
        <p role="alert" className="ml-7 mt-1 text-xs text-danger" data-testid="task-list-add-error">
          {error}
        </p>
      )}
      {failed.length > 0 && (
        <ul className="ml-7 mt-1 flex flex-col text-sm" aria-label="Nicht gespeicherte Einträge" data-testid="task-list-add-failed">
          {failed.map((value, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-3">
              <span className="min-w-0 [overflow-wrap:anywhere]">{value}</span>
              <button
                type="button"
                className="link inline-flex min-h-11 items-center text-xs sm:min-h-8"
                aria-label={`„${value}“ erneut hinzufügen`}
                onClick={() => {
                  drop(i);
                  add(value);
                }}
              >
                Erneut hinzufügen
              </button>
              <button type="button" className="link inline-flex min-h-11 items-center text-xs sm:min-h-8" aria-label={`„${value}“ verwerfen`} onClick={() => drop(i)}>
                Verwerfen
              </button>
            </li>
          ))}
        </ul>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {pending > 0 ? "Wird hinzugefügt …" : ""}
      </span>
    </form>
  );
}
