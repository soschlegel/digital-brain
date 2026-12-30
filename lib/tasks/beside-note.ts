/**
 * Gemeinsamer Unterbau für alles, was neben der Notiz an einer Aufgabe hängt
 * (Anmerkungen: remarks.ts, Verknüpfungen: place-links.ts, abgelehnte
 * Vorschläge: due-suggestions.ts): Schreibrecht und Archiv über die Notiz, Zeilensperre gegen den Aufgaben-Abgleich, AuditLog
 * und Ereignis. Notiztext und Notizversion ändert davon nichts.
 */
import { requireEntryRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { ArchivedEntryError, ConflictError, NotFoundError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

const NOTE_SELECT = { id: true, projectId: true, topicId: true, archivedAt: true, version: true } as const;

/** Schreibrecht an der Notiz samt Archiv (Projekt, Topic, Notiz) — vor der Transaktion wie in saveNote. */
export async function requireWritableNote(actor: Actor, noteId: string) {
  const note = await prisma.note.findUnique({ where: { id: noteId }, select: NOTE_SELECT });
  if (!note) throw new NotFoundError();
  await requireEntryRole(actor, note, "EDITOR");
  return note;
}

/**
 * Wie `requireWritableNote`, ausgehend von einer Aufgabe. Eine verschwundene
 * Aufgabe kommt im Alltag vor und hat deshalb eine eigene Meldung; eine
 * unsichtbare meldet genau dasselbe, damit die Id nichts verrät.
 */
export async function requireWritableNoteOfTask(actor: Actor, taskId: string) {
  try {
    const task = await prisma.task.findUnique({ where: { id: taskId }, select: { noteId: true } });
    if (!task) throw new NotFoundError();
    return await requireWritableNote(actor, task.noteId);
  } catch (err) {
    if (err instanceof NotFoundError) throw new NotFoundError("Die Aufgabe gibt es nicht mehr, oder du darfst sie nicht sehen. Vielleicht wurde ihre Zeile in der Notiz entfernt oder ganz neu geschrieben.");
    throw err;
  }
}

/** Notiz sperren; der geprüfte Stand (Ort, nicht archiviert) muss unter der Sperre noch gelten. */
export async function lockNote(tx: Db, checked: { id: string; projectId: string; topicId: string | null }) {
  await tx.$executeRaw`SELECT 1 FROM "Note" WHERE "id" = ${checked.id} FOR UPDATE`;
  const note = await tx.note.findUnique({ where: { id: checked.id }, select: NOTE_SELECT });
  if (!note) throw new NotFoundError("Notiz nicht gefunden.");
  if (note.archivedAt) throw new ArchivedEntryError();
  if (note.projectId !== checked.projectId || note.topicId !== checked.topicId) throw new ConflictError("Die Notiz wurde inzwischen verschoben. Bitte neu laden.");
  return note;
}

export type LockedNote = Awaited<ReturnType<typeof lockNote>>;

/** `note.updated` mit unveränderter Version: Listen und Detailseiten laden neu, der Editor ignoriert es. */
export async function publishNote(tx: Db, note: LockedNote): Promise<void> {
  await publish("note.updated", { noteId: note.id, projectId: note.projectId, topicId: note.topicId, version: note.version }, tx);
}

/** AuditLog und Ereignis einer Änderung neben der Notiz. */
export async function recordBeside(
  tx: Db,
  actor: Actor,
  note: LockedNote,
  entry: { action: string; entityType: "TaskRemark" | "TaskPlaceLink"; entityId: string; details: Record<string, string | number | null> },
): Promise<void> {
  await audit({ ...entry, actor, projectId: note.projectId, topicId: note.topicId, details: { noteId: note.id, ...entry.details } }, tx);
  await publishNote(tx, note);
}
