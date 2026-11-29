"use server";

import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { createTask, setTaskDone } from "@/lib/tasks/service";

/**
 * Server Actions der Aufgaben: lesen nur das Formular und rufen die Dienste
 * (lib/tasks/service.ts). Rechte prüfen die Dienste über lib/access.
 */

/** Abhaken bzw. wieder öffnen (Liste und gelesene Notiz). */
export async function toggleTaskAction(taskId: string, done: boolean): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await setTaskDone(await requireActor(), taskId, done);
    return { message: r.changed ? (done ? "Erledigt." : "Wieder offen.") : "Unverändert." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Schnelleingabe „Neue Aufgabe“: in die gewählte Notiz oder die Sammel-Notiz „Aufgaben“ des Ortes. */
export async function createTaskAction(place: { projectId: string; topicId: string | null }, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const noteId = field(form, "noteId");
    const r = await createTask(await requireActor(), { ...place, noteId: noteId || null, text: field(form, "text") });
    return { message: r.createdNote ? "Aufgabe in der neuen Notiz „Aufgaben“ angelegt." : "Aufgabe angelegt." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}
