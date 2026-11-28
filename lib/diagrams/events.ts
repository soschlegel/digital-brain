/**
 * Echtzeit-Ereignisse der Grafiken. Nur Art, Ids, Version und Ort — der
 * Server verteilt sie über `projectId`/`topicId` nur an Verbindungen mit
 * Leserecht (lib/realtime/audience.ts), Browser laden selbst nach.
 *
 * Veröffentlicht wird in der Transaktion der Änderung (NOTIFY wirkt erst
 * beim COMMIT). Beim Verschieben je ein Ereignis für den alten und den neuen
 * Ort (wie bei Notizen und Dateien, lib/content/events.ts).
 */
import type { Db } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

type Place = { projectId: string; topicId: string | null };

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    "diagram.created": { diagramId: string; projectId: string; topicId: string | null; version: number };
    /** Inhalt geändert bzw. wiederhergestellt (neue Version) oder umbenannt (gleiche Version). */
    "diagram.updated": { diagramId: string; projectId: string; topicId: string | null; version: number };
    /** Je einmal mit altem und neuem Ort. */
    "diagram.moved": { diagramId: string; projectId: string; topicId: string | null };
    "diagram.deleted": { diagramId: string; projectId: string; topicId: string | null };
  }
}

export async function publishDiagramMoved(diagramId: string, from: Place, to: Place, db: Db): Promise<void> {
  const same = from.projectId === to.projectId && (from.topicId ?? null) === (to.topicId ?? null);
  for (const p of same ? [to] : [from, to]) {
    await publish("diagram.moved", { diagramId, projectId: p.projectId, topicId: p.topicId ?? null }, db);
  }
}
