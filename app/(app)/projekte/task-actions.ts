"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { createQuickTask, QUICK_NOTE_TARGET_COOKIE } from "@/lib/overview/service";
import { ConflictError, ValidationError } from "@/lib/errors";
import { withChangeId } from "@/lib/realtime/change-id";
import { resolveDueSuggestions, type DueSuggestionItem } from "@/lib/tasks/due-suggestions";
import { assignOrphanPlaceLinks, deleteOrphanPlaceLinks, setTaskPlaceLink, type LinkTarget } from "@/lib/tasks/place-links";
import { assignOrphanRemark, deleteOrphanRemark, saveTaskRemark, type SaveTaskRemarkInput } from "@/lib/tasks/remarks";
import { addTaskToList, createTask, setTaskDone } from "@/lib/tasks/service";

/**
 * Server Actions der Aufgaben: lesen nur das Formular und rufen die Dienste
 * (lib/tasks/service.ts). Rechte prüfen die Dienste über lib/access.
 *
 * `revalidatePath` liefert die neu gerenderte Seite in der Antwort der Action
 * mit; der Browser ruft danach kein `router.refresh()` mehr auf. `changeId`:
 * Kennung der Änderung, damit derselbe Tab auch auf sein eigenes Ereignis hin
 * nicht noch einmal lädt (components/realtime/own-changes.ts).
 */

/** Abhaken bzw. wieder öffnen (Liste und gelesene Notiz). */
export async function toggleTaskAction(taskId: string, done: boolean, changeId?: string): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await withChangeId(changeId, async () => setTaskDone(await requireActor(), taskId, done));
    return { message: r.changed ? (done ? "Erledigt." : "Wieder offen.") : "Unverändert." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Erkannte, unmarkierte Daten als Fälligkeit übernehmen (`@` in die Zeile) oder ablehnen — eine Aufgabe oder alle der Seite. */
export async function resolveDueAction(decision: "accept" | "dismiss", items: DueSuggestionItem[], changeId?: string): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await withChangeId(changeId, async () => resolveDueSuggestions(await requireActor(), decision, items));
    const done = decision === "accept" ? "übernommen" : "verworfen";
    return { message: `${r.changed} ${done}.${r.skipped ? ` ${r.skipped} nicht, weil sie sich geändert haben oder gesperrt sind.` : ""}` };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/**
 * „+ Eintrag“ unter einer Aufgabenliste der gelesenen Notiz. Eingaben prüft
 * der Dienst mit zod, Rechte (EDITOR, nicht archiviert) über lib/access.
 */
export async function addTaskToListAction(noteId: string, listLine: number, anchor: string, text: string, changeId?: string): Promise<ActionState> {
  const res = await runAction(async () => {
    await withChangeId(changeId, async () => addTaskToList(await requireActor(), { noteId, listLine, anchor, text }));
    return { message: "Eintrag hinzugefügt." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Schnelleingabe „Neue Aufgabe“: in die gewählte Notiz oder die Sammel-Notiz „Aufgaben“ des Ortes. */
export async function createTaskAction(place: { projectId: string; topicId: string | null }, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const noteId = field(form, "noteId");
    const r = await withChangeId(field(form, "changeId"), async () => createTask(await requireActor(), { ...place, noteId: noteId || null, text: field(form, "text") }));
    return { message: r.createdNote ? "Aufgabe in der neuen Notiz „Aufgaben“ angelegt." : "Aufgabe angelegt." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/**
 * „+ Aufgabe“ auf der Sammelseite /aufgaben: Ort frei wählbar (Format der
 * Schnellnotiz, `projektId[:topicId]`), Ziel ist die Sammel-Notiz
 * „Aufgaben“ dort. Rechte (EDITOR, nicht archiviert) prüft createTask über
 * lib/access. Merkt sich den Ort wie die Schnellnotiz.
 */
export async function createTaskAtAction(_s: ActionState, form: FormData): Promise<ActionState> {
  const target = field(form, "target");
  const res = await runAction(async () => {
    const r = await withChangeId(field(form, "changeId"), async () => createQuickTask(await requireActor(), { target, text: field(form, "text") }));
    return { message: r.createdNote ? "Aufgabe angelegt (neue Notiz „Aufgaben“)." : "Aufgabe angelegt." };
  });
  if (res.ok) {
    (await cookies()).set(QUICK_NOTE_TARGET_COOKIE, target, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
    revalidatePath("/", "layout");
  }
  return res;
}

/** Anmerkung einer Aufgabe speichern (leer = löschen). `conflict`: Sie wurde inzwischen anderswo geändert. */
export async function saveTaskRemarkAction(taskId: string, input: SaveTaskRemarkInput, changeId?: string): Promise<ActionState & { conflict?: boolean }> {
  let conflict = false;
  const res = await runAction(async () => {
    try {
      await withChangeId(changeId, async () => saveTaskRemark(await requireActor(), taskId, input));
    } catch (err) {
      conflict = err instanceof ConflictError;
      throw err;
    }
    return { message: "Gespeichert." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return { ...res, conflict };
}

/** Verwaiste Anmerkung einer Aufgabe derselben Notiz zuordnen. */
export async function assignRemarkAction(remarkId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await assignOrphanRemark(await requireActor(), remarkId, field(form, "taskId"));
    return { message: "Zugeordnet." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Verwaiste Anmerkung löschen. */
export async function deleteRemarkAction(remarkId: string): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteOrphanRemark(await requireActor(), remarkId);
    return { message: "Gelöscht." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Aufgabe mit dem gewählten Projekt oder Topic verknüpfen (Wert der Ortswahl: `projektId|topicId`). */
export async function linkTaskPlaceAction(taskId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const [projectId = "", topicId = ""] = field(form, "place").split("|");
    if (!projectId) throw new ValidationError("Bitte ein Projekt oder Topic wählen.");
    const r = await withChangeId(field(form, "changeId"), async () => setTaskPlaceLink(await requireActor(), taskId, { projectId, topicId: topicId || null }, true));
    return { message: r.changed ? "Verknüpft." : "War schon verknüpft." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Verknüpfung einer Aufgabe lösen. */
export async function unlinkTaskPlaceAction(taskId: string, target: LinkTarget, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await withChangeId(field(form, "changeId"), async () => setTaskPlaceLink(await requireActor(), taskId, target, false));
    return { message: "Entfernt." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Verwaiste Verknüpfungen (nach Wortlaut der früheren Zeile) einer Aufgabe derselben Notiz zuordnen. */
export async function assignPlaceLinksAction(noteId: string, taskText: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await assignOrphanPlaceLinks(await requireActor(), noteId, taskText, field(form, "taskId"));
    return { message: "Zugeordnet." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Verwaiste Verknüpfungen löschen. */
export async function deletePlaceLinksAction(noteId: string, taskText: string): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteOrphanPlaceLinks(await requireActor(), noteId, taskText);
    return { message: "Gelöscht." };
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}
