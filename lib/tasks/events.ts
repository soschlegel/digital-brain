/**
 * Echtzeit-Ereignis der Verknüpfungen (place-links.ts): Am Ziel hat sich
 * geändert, welche Aufgaben mit ihm verknüpft sind. `note.updated` reicht
 * dafür nicht, es erreicht nur, wer den Ort der Aufgabe gerade zeigt.
 *
 * Trägt beide Orte und geht nur an Verbindungen, die BEIDE lesen dürfen
 * (lib/realtime/audience.ts): Das Ziel verschweigt unlesbare Aufgaben ganz,
 * und an der Aufgabe heißt ein unlesbares Ziel nur „nicht freigegeben“ — auch
 * ein Ereignis ohne Inhalt verriete schon, dass gerade etwas verknüpft wurde.
 */
import type { Db } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

type Place = { projectId: string; topicId: string | null };

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    /** `projectId`/`topicId`: Ort der Aufgabe; `target…`: das verknüpfte Projekt bzw. Topic. */
    "task.linked": { noteId: string; projectId: string; topicId: string | null; targetProjectId: string; targetTopicId: string | null };
  }
}

/** Je Ziel ein Ereignis, in der Transaktion der Änderung. */
export async function publishTaskLinked(db: Db, note: Place & { id: string }, targets: readonly Place[]): Promise<void> {
  const distinct = new Map(targets.map((t) => [`${t.projectId}/${t.topicId ?? ""}`, t]));
  for (const t of distinct.values()) {
    await publish("task.linked", { noteId: note.id, projectId: note.projectId, topicId: note.topicId, targetProjectId: t.projectId, targetTopicId: t.topicId }, db);
  }
}

/** Notiz an einen neuen Ort verschoben: Wer erst dort lesen darf, sieht ihre Aufgaben ab jetzt am Ziel (den alten Ort deckt `note.moved` ab). */
export async function publishLinksOfMovedNote(db: Db, note: Place & { id: string }): Promise<void> {
  const links = await db.taskPlaceLink.findMany({ where: { noteId: note.id, taskId: { not: null } }, select: { projectId: true, topicId: true } });
  await publishTaskLinked(db, note, links);
}
