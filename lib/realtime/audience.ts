/**
 * Wer bekommt ein Ereignis? Der Echtzeitserver leitet NUR weiter, wofür
 * hier ein Empfängerkreis bestimmt wird — alles andere (z. B.
 * `job.enqueued`) bleibt intern.
 *
 * Regeln (Konvention für alle Bereiche, keine Anmeldung nötig):
 *  - `data.projectId` (string, optional `data.topicId`): inhaltsbezogen →
 *    nur Verbindungen, deren Akteur dort lesen darf (lib/access, VIEWER).
 *  - sonst `data.userId` (string): nutzerbezogen → nur dessen Verbindungen
 *    (z. B. `drop.*`).
 *  - Sonderfälle mit eigener Auflösung (unten in RESOLVERS), z. B.
 *    `rag.indexed`: Ort der Quelle über die RAG-Registry.
 * Trägt ein Ereignis beides, müssen beide Bedingungen gelten.
 */
import type { RealtimeEnvelope } from "./events";

export type ContentScope = { projectId: string; topicId: string | null };
export type Audience = { userId?: string; scope?: ContentScope };

type Resolver = (data: Record<string, unknown>) => Promise<Audience | null>;

const RESOLVERS: Record<string, Resolver> = {
  "job.enqueued": async () => null,
  "rag.indexed": async (data) => {
    const sourceType = data.sourceType;
    const sourceId = data.sourceId;
    if (typeof sourceType !== "string" || typeof sourceId !== "string") return null;
    // Erst bei Bedarf laden: zieht die Quellarten (Inhalte, Grafiken, Repos) nach.
    const { getSource, hasSource } = await import("@/lib/rag/sources");
    if (!hasSource(sourceType as never)) return null;
    const scope = await getSource(sourceType as never).scope(sourceId);
    return scope ? { scope: { projectId: scope.projectId, topicId: scope.topicId } } : null;
  },
};

export async function audienceOf(event: Pick<RealtimeEnvelope, "type" | "data">): Promise<Audience | null> {
  const data = event.data as unknown as Record<string, unknown>;
  const resolver = RESOLVERS[event.type];
  if (resolver) return resolver(data);
  const audience: Audience = {};
  if (typeof data.projectId === "string" && data.projectId) {
    audience.scope = { projectId: data.projectId, topicId: typeof data.topicId === "string" && data.topicId ? data.topicId : null };
  }
  if (typeof data.userId === "string" && data.userId) audience.userId = data.userId;
  return audience.scope || audience.userId ? audience : null;
}
