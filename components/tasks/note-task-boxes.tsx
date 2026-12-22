/**
 * Checkboxen der gelesenen Notiz: Zeile → Aufgabe aus dem Index. Mit
 * Schreibrecht anklickbar (ändert die Zeile im Markdown), sonst wie bisher
 * deaktiviert. Für die Markdown-Prop `taskBox`.
 */
import type { TaskBoxRenderer, TaskListAddRenderer } from "@/components/content/markdown-tasks";
import type { Actor } from "@/lib/access";
import { listAnchor } from "@/lib/tasks/list-append";
import { noteTasksByLine } from "@/lib/tasks/service";

import { TaskCheckbox } from "./task-checkbox";
import { TaskListAdd } from "./task-list-add";

export async function noteTaskBox(actor: Actor, note: { id: string; content: string; canEdit: boolean }): Promise<TaskBoxRenderer> {
  const byLine = await noteTasksByLine(actor, note);
  const BoxFor: TaskBoxRenderer = (line, checked) => {
    const t = byLine.get(line - 1);
    if (!t) return <input type="checkbox" className="mr-1 align-middle" checked={checked} disabled readOnly />;
    // Schlüssel = Aufgabe: Wandert eine Zeile ins Archiv, rückt die nächste auf
    // ihren Listenplatz (react-markdown zählt Schlüssel je Tag: li-0, li-1 …).
    // Ohne eigenen Schlüssel erbte sie das Kästchen samt vorläufigem Häkchen.
    return <TaskCheckbox key={t.id} taskId={t.id} checked={checked} disabled={!note.canEdit} label="Aufgabe erledigt" />;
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
