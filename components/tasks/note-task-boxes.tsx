/**
 * Checkboxen der gelesenen Notiz: Zeile → Aufgabe aus dem Index. Mit
 * Schreibrecht anklickbar (ändert die Zeile im Markdown), sonst wie bisher
 * deaktiviert. Für die Markdown-Prop `taskBox`.
 */
import type { TaskBoxRenderer } from "@/components/content/markdown-tasks";
import type { Actor } from "@/lib/access";
import { noteTasksByLine } from "@/lib/tasks/service";

import { TaskCheckbox } from "./task-checkbox";

export async function noteTaskBox(actor: Actor, note: { id: string; content: string; canEdit: boolean }): Promise<TaskBoxRenderer> {
  const byLine = await noteTasksByLine(actor, note);
  const BoxFor: TaskBoxRenderer = (line, checked) => {
    const t = byLine.get(line - 1);
    if (!t) return <input type="checkbox" className="mr-1 align-middle" checked={checked} disabled readOnly />;
    return <TaskCheckbox taskId={t.id} checked={checked} disabled={!note.canEdit} label="Aufgabe erledigt" />;
  };
  return BoxFor;
}
