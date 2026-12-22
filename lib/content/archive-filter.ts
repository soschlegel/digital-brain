/**
 * Filter „archiviert“ für Listen einzeln archivierbarer Einträge (Notizen,
 * Links; Regel 7b in lib/access/rules.ts). Standard überall `exclude`:
 * Archiviertes verschwindet aus Listen und bleibt über „Archiv (n)“, die
 * Suche und die direkte Adresse erreichbar. Eine eigene kleine Datei, damit
 * Dienste, Seiten und MCP denselben Wortlaut nutzen.
 */
import { z } from "zod";

export const ARCHIVED_FILTERS = ["exclude", "only", "include"] as const;
export type ArchivedFilter = (typeof ARCHIVED_FILTERS)[number];
export const archivedFilterInput = z.enum(ARCHIVED_FILTERS).default("exclude");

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
