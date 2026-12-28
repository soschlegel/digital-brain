/**
 * Vorschläge für Fälligkeiten (unmarkiertes Datum in der Aufgabenzeile)
 * übernehmen oder ablehnen — Dienste mit Akteur, einzeln oder für eine Seite.
 * Beschreibung: docs/komponenten/aufgaben.md#vorschläge.
 *
 * Übernehmen schreibt das `@` in die Zeile (über den Notiz-Dienst, wie
 * Abhaken zusammengefasst als eine Version). Ablehnen ändert die Notiz nicht,
 * es wird je Aufgabe im Index gemerkt und gilt für alle. Beides braucht EDITOR
 * an der Notiz und geht im Archiv nicht.
 */
import { z } from "zod";

import { listPlaceMembers, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { saveNote } from "@/lib/content/notes";
import { parseIsoDate } from "@/lib/dates/zone";
import { ConflictError, isAppError, NotFoundError } from "@/lib/errors";
import { LIST_PAGE_SIZE } from "@/lib/pages";
import { prisma } from "@/lib/prisma";

import { lockNote, publishNote, requireWritableNote } from "./beside-note";
import { markSuggestedDue } from "./due";
import { isMemberName, parseTasks, setTaskLineText } from "./parse";

export const dueSuggestionItems = z
  .array(
    z.object({
      taskId: z.string().min(1).max(100),
      /** Vorgeschlagener Tag, wie die Seite ihn zeigte: Übernommen wird nur, was man gesehen hat. */
      date: z.string().refine((s) => parseIsoDate(s) !== null, "Datum als JJJJ-MM-TT."),
    }),
  )
  .min(1)
  .max(LIST_PAGE_SIZE);
export type DueSuggestionItem = z.input<typeof dueSuggestionItems>[number];

const CHANGED = "Die Aufgabe wurde inzwischen in der Notiz geändert oder entfernt. Bitte neu laden.";
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** Alle übergebenen Vorschläge EINER Notiz in einer Speicherung; stimmt einer nicht mehr, wird nichts geschrieben. */
async function acceptInNote(actor: Actor, noteId: string, items: readonly DueSuggestionItem[]): Promise<void> {
  const place = await requireWritableNote(actor, noteId);
  const members = await listPlaceMembers(place);
  for (let attempt = 0; ; attempt++) {
    const note = await prisma.note.findUnique({ where: { id: noteId }, select: { content: true, version: true } });
    if (!note) throw new NotFoundError("Aufgabe nicht gefunden.");
    const rows = await prisma.task.findMany({ where: { noteId, id: { in: items.map((i) => i.taskId) } } });
    const parsed = parseTasks(note.content);
    let content = note.content;
    for (const item of items) {
      const task = rows.find((r) => r.id === item.taskId);
      const target = task && parsed.find((p) => p.line === task.line && p.normText === task.normText);
      if (!task?.dueRef || !target || task.done || task.suggestDate?.getTime() !== day(item.date).getTime()) throw new ConflictError(CHANGED);
      const text = markSuggestedDue(target.text, { reference: task.dueRef, isMember: (name) => isMemberName(name, members) });
      if (!text) throw new ConflictError(CHANGED);
      content = setTaskLineText(content, target, text);
    }
    try {
      const saved = await saveNote(actor, noteId, { content, baseVersion: note.version, autosave: true });
      for (const task of rows) {
        await audit({
          actor,
          action: "task.due_accept",
          entityType: "Task",
          entityId: task.id,
          projectId: place.projectId,
          topicId: place.topicId,
          details: { noteId, text: task.text, date: task.suggestDate!.toISOString().slice(0, 10), version: saved.note.version },
        });
      }
      return;
    } catch (err) {
      // Gleichzeitige Speicherung: einmal mit frischem Stand erneut (die Zeilen werden neu geprüft).
      if (err instanceof ConflictError && attempt === 0) continue;
      throw err;
    }
  }
}

/** „Kein Fälligkeitsdatum“ für Vorschläge einer Notiz. Notiztext und -version bleiben. */
async function dismissInNote(actor: Actor, noteId: string, items: readonly DueSuggestionItem[]): Promise<void> {
  const checked = await requireWritableNote(actor, noteId);
  await prisma.$transaction(async (tx) => {
    const note = await lockNote(tx, checked);
    const rows = await tx.task.findMany({ where: { noteId, id: { in: items.map((i) => i.taskId) } }, select: { id: true, text: true, suggestDate: true, suggestDismissed: true } });
    if (items.some((i) => rows.find((r) => r.id === i.taskId)?.suggestDate?.getTime() !== day(i.date).getTime())) throw new ConflictError(CHANGED);
    for (const task of rows) {
      if (task.suggestDismissed) continue;
      await tx.task.update({ where: { id: task.id }, data: { suggestDismissed: true } });
      await audit(
        {
          actor,
          action: "task.due_dismiss",
          entityType: "Task",
          entityId: task.id,
          projectId: note.projectId,
          topicId: note.topicId,
          details: { noteId, text: task.text, date: task.suggestDate!.toISOString().slice(0, 10) },
        },
        tx,
      );
    }
    await publishNote(tx, note);
  });
}

/**
 * Übernimmt bzw. verwirft Vorschläge, je Notiz in einem Schritt. Ein einzelner
 * Vorschlag meldet seinen Fehler; bei mehreren hält eine Notiz, die sich
 * geändert hat oder gesperrt ist, die übrigen nicht auf (`skipped`).
 */
export async function resolveDueSuggestions(actor: Actor, decision: "accept" | "dismiss", raw: readonly DueSuggestionItem[]): Promise<{ changed: number; skipped: number }> {
  z.enum(["accept", "dismiss"]).parse(decision);
  const items = [...new Map(dueSuggestionItems.parse(raw).map((i) => [i.taskId, i])).values()];
  const tasks = await prisma.task.findMany({ where: { id: { in: items.map((i) => i.taskId) } }, select: { id: true, noteId: true } });
  const noteOf = new Map(tasks.map((t) => [t.id, t.noteId]));
  const byNote = new Map<string, DueSuggestionItem[]>();
  for (const i of items) {
    const noteId = noteOf.get(i.taskId);
    if (noteId) byNote.set(noteId, [...(byNote.get(noteId) ?? []), i]);
  }
  if (items.length === 1 && byNote.size === 0) throw new NotFoundError("Aufgabe nicht gefunden.");
  let changed = 0;
  for (const [noteId, list] of byNote) {
    try {
      await (decision === "accept" ? acceptInNote : dismissInNote)(actor, noteId, list);
      changed += list.length;
    } catch (err) {
      if (items.length === 1 || !isAppError(err)) throw err;
    }
  }
  return { changed, skipped: items.length - changed };
}
