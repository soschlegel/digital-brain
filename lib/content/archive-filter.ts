/**
 * Filter „archiviert“ für Listen einzeln archivierbarer Einträge (Notizen,
 * Links; Regel 7b in lib/access/rules.ts). Standard überall `exclude`:
 * Archiviertes verschwindet aus Listen und bleibt über „Archiv (n)“, die
 * Suche und die direkte Adresse erreichbar. Eine eigene kleine Datei, damit
 * Dienste, Seiten und MCP denselben Wortlaut nutzen.
 */
export type ArchivedFilter = "exclude" | "only" | "include";

/** Prisma-Bedingung am Eintrag selbst (`archivedAt`). */
export function entryArchivedWhere(filter: ArchivedFilter = "exclude"): { archivedAt?: null | { not: null } } {
  if (filter === "exclude") return { archivedAt: null };
  if (filter === "only") return { archivedAt: { not: null } };
  return {};
}

/**
 * Ort nicht archiviert (Topic aktiv; archivierte Projekte lassen die
 * Aufrufer selbst aus, dort teils nur „still“) — für Listen über viele Orte
 * („Zuletzt geändert“, Schnellwechsler, Übersichten), die archivierte Topics
 * wie archivierte Projekte auslassen. Für alle Modelle mit `topicId`.
 */
export const ACTIVE_TOPIC_WHERE: { OR: Array<Record<string, unknown>> } = { OR: [{ topicId: null }, { topic: { archivedAt: null } }] };
