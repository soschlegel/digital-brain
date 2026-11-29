/**
 * Echtzeit-Ereignisse der Links. Nur Art, Id und Ort — der Server verteilt
 * sie über `projectId`/`topicId` nur an Verbindungen mit Leserecht
 * (lib/realtime/audience.ts), Browser laden selbst nach.
 *
 * Veröffentlicht wird in der Transaktion der Änderung (NOTIFY wirkt erst beim
 * COMMIT). Beim Verschieben je ein Ereignis für den alten und den neuen Ort
 * (wie bei Notizen, lib/content/events.ts).
 */
import type { Db } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

type Place = { projectId: string; topicId: string | null };

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    "bookmark.created": { bookmarkId: string; projectId: string; topicId: string | null };
    /** Adresse, Titel oder Beschreibung geändert. */
    "bookmark.updated": { bookmarkId: string; projectId: string; topicId: string | null };
    /** Je einmal mit altem und neuem Ort. */
    "bookmark.moved": { bookmarkId: string; projectId: string; topicId: string | null };
    "bookmark.deleted": { bookmarkId: string; projectId: string; topicId: string | null };
    /** Abruf der Zielseite abgeschlossen (Worker, lib/bookmarks/fetch-run.ts). */
    "bookmark.fetched": { bookmarkId: string; projectId: string; topicId: string | null };
  }
}

/** Alle Ereignistypen der Links (für LiveRefresh). */
export const BOOKMARK_EVENTS = ["bookmark.created", "bookmark.updated", "bookmark.moved", "bookmark.deleted", "bookmark.fetched"] as const;

export async function publishBookmarkMoved(bookmarkId: string, from: Place, to: Place, db: Db): Promise<void> {
  const same = from.projectId === to.projectId && (from.topicId ?? null) === (to.topicId ?? null);
  for (const p of same ? [to] : [from, to]) {
    await publish("bookmark.moved", { bookmarkId, projectId: p.projectId, topicId: p.topicId ?? null }, db);
  }
}
