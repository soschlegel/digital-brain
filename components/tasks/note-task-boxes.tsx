/**
 * Checkboxen der gelesenen Notiz: Zeile → Aufgabe aus dem Index. Mit
 * Schreibrecht anklickbar (ändert die Zeile im Markdown), sonst wie bisher
 * deaktiviert. Für die Markdown-Prop `taskBox`.
 */
import Link from "next/link";
import { Fragment } from "react";

import { RemarkIcon } from "@/components/shell/icons";
import { READ_BOX_CLASS, READ_BOX_OUTDENT, type TaskBoxRenderer, type TaskListAddRenderer } from "@/components/content/markdown-tasks";
import type { Actor } from "@/lib/access";
import { listAnchor } from "@/lib/tasks/list-append";
import { taskDetailHref } from "@/lib/tasks/links";
import { noteTasksByLine } from "@/lib/tasks/service";

import { TaskCheckbox } from "./task-checkbox";
import { TaskListAdd } from "./task-list-add";

export async function noteTaskBox(actor: Actor, note: { id: string; content: string; canEdit: boolean }): Promise<TaskBoxRenderer> {
  const byLine = await noteTasksByLine(actor, note);
  const BoxFor: TaskBoxRenderer = (line, checked) => {
    const t = byLine.get(line - 1);
    if (!t) return <input type="checkbox" className={READ_BOX_CLASS} checked={checked} disabled readOnly />;
    // Schlüssel = Aufgabe: Wandert eine Zeile ins Archiv, rückt die nächste auf
    // ihren Listenplatz (react-markdown zählt Schlüssel je Tag: li-0, li-1 …).
    // Ohne eigenen Schlüssel erbte sie das Kästchen samt vorläufigem Häkchen.
    return (
      <Fragment key={t.id}>
        {/* Steht im Text vor der Aufgabe (nur dort ist Platz für eigene Bausteine), rechts durch float. */}
        <Link
          href={taskDetailHref(t.id)}
          title={t.hasRemark ? "Aufgabe öffnen – mit Anmerkung" : "Aufgabe öffnen"}
          aria-label={t.hasRemark ? "Aufgabe öffnen – mit Anmerkung" : "Aufgabe öffnen"}
          className={`float-right ml-2 inline-flex h-6 items-center max-sm:-my-2.5 max-sm:h-11 max-sm:w-11 max-sm:justify-center ${t.hasRemark ? "text-accent-700" : "text-muted opacity-50 hover:opacity-100 focus-visible:opacity-100"}`}
          data-testid="note-task-detail-link"
          data-remark={t.hasRemark ? "1" : undefined}
        >
          <RemarkIcon size={16} />
        </Link>
        <span className={READ_BOX_OUTDENT}>
          <TaskCheckbox taskId={t.id} checked={checked} disabled={!note.canEdit} label="Aufgabe erledigt" />
        </span>
      </Fragment>
    );
  };
  return BoxFor;
}

/**
 * Feld „+ Eintrag“ unter den Aufgabenlisten der gelesenen Notiz — nur mit
 * Schreibrecht (`canEdit` ist im archivierten Projekt aus, lib/access).
 * Die Liste ist über ihre erste Zeile und deren Wortlaut bestimmt; beides
 * prüft der Server gegen den aktuellen Text.
 */
export function noteTaskListAdd(note: { id: string; content: string; canEdit: boolean }): TaskListAddRenderer | undefined {
  if (!note.canEdit) return undefined;
  const lines = note.content.split("\n");
  const Add: TaskListAddRenderer = (listLine) => {
    const line = lines[listLine - 1];
    if (line === undefined) return null;
    return <TaskListAdd key={`liste-${listLine}`} noteId={note.id} listLine={listLine} anchor={listAnchor(line)} />;
  };
  return Add;
}
