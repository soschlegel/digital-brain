/**
 * Echtzeit-Ereignisse der Notizen und Dateien. Nur Art, Ids und Ort — der
 * Server verteilt sie über `projectId`/`topicId` nur an Verbindungen mit
 * Leserecht (lib/realtime/audience.ts), Browser laden selbst nach.
 *
 * Veröffentlicht wird in der Transaktion der Änderung (NOTIFY wirkt erst
 * beim COMMIT). Beim Verschieben je ein Ereignis für den alten und den neuen
 * Ort, damit beide Listen sich aktualisieren und niemand ohne Recht am
 * jeweils anderen Ort davon erfährt.
 */
import type { Db } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

type Place = { projectId: string; topicId: string | null };

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    "note.created": { noteId: string; projectId: string; topicId: string | null; version: number };
    /** Inhalt/Titel geändert (neue Version) oder wiederhergestellt. */
    "note.updated": { noteId: string; projectId: string; topicId: string | null; version: number };
    /** Je einmal mit altem und neuem Ort. */
    "note.moved": { noteId: string; projectId: string; topicId: string | null };
    "note.deleted": { noteId: string; projectId: string; topicId: string | null };
    "file.created": { fileId: string; projectId: string; topicId: string | null; version: number };
    /** Neue Version oder umbenannt. */
    "file.updated": { fileId: string; projectId: string; topicId: string | null; version: number };
    /** Ordner und/oder Ort geändert; bei Ortswechsel je einmal mit altem und neuem Ort. */
    "file.moved": { fileId: string; projectId: string; topicId: string | null };
    "file.deleted": { fileId: string; projectId: string; topicId: string | null };
  }
}

function places(from: Place, to: Place): Place[] {
  const same = from.projectId === to.projectId && (from.topicId ?? null) === (to.topicId ?? null);
  return (same ? [to] : [from, to]).map((p) => ({ projectId: p.projectId, topicId: p.topicId ?? null }));
}

export async function publishNoteMoved(noteId: string, from: Place, to: Place, db: Db): Promise<void> {
  for (const p of places(from, to)) await publish("note.moved", { noteId, ...p }, db);
}

export async function publishFileMoved(fileId: string, from: Place, to: Place, db: Db): Promise<void> {
  for (const p of places(from, to)) await publish("file.moved", { fileId, ...p }, db);
}
