/**
 * Lesefilter für Listen und Suche: genau die Zeilen, die der Akteur lesen
 * darf.
 */
import { NotFoundError } from "@/lib/errors";

import { atLeast } from "./rules";
import type { Actor } from "./types";
import { loadProjectContext, readableRole } from "./context";
import { listVisibleProjects, type ProjectView } from "./views";

/** Prisma-Bedingung für Inhalte an bestimmten Orten EINES Projekts. */
export type PlacesWhere = { projectId: string; OR: Array<{ topicId: null } | { topicId: { in: string[] } }> };

/**
 * Lesefilter für mehrere Orte eines Projekts (`null` = direkt am Projekt) —
 * für Listen über Projekt und Topics in EINER Abfrage (MCP `list_*`). Prüft
 * jeden Ort genau wie `requireContentRole(…, "VIEWER")` (Projekt oder Topic
 * unbekannt bzw. nicht lesbar → NotFoundError), lädt den Kontext aber nur
 * einmal statt je Ort.
 */
export async function readableWhereAtPlaces(actor: Actor, projectId: string, topicIds: ReadonlyArray<string | null>): Promise<PlacesWhere> {
  const loaded = await loadProjectContext(actor, projectId);
  if (!loaded) throw new NotFoundError();
  for (const topicId of topicIds) readableRole(actor, loaded.ctx, topicId);
  const topics = topicIds.filter((t): t is string => t !== null);
  const OR: PlacesWhere["OR"] = [];
  if (topicIds.includes(null)) OR.push({ topicId: null });
  if (topics.length) OR.push({ topicId: { in: topics } });
  return { projectId, OR };
}

/**
 * Lesefilter für Inhalte und Suche: Prisma-Bedingung für Modelle mit
 * `projectId` und optionalem `topicId` (Note, FileEntry, Diagram, Repo,
 * Chunk). Enthält genau die Zeilen, die der Akteur lesen darf — Chunks ohne
 * Leserecht erscheinen so nie. Für Raw-SQL liefert `readableScope` dieselbe
 * Information als Listen.
 */
export async function readableScope(
  actor: Actor,
  opts: { projectId?: string } = {},
): Promise<{ projectIds: string[]; hiddenTopicIds: string[]; topicIds: string[] }> {
  let views = await listVisibleProjects(actor);
  if (opts.projectId) views = views.filter((v) => v.project.id === opts.projectId);
  return scopeOfViews(views);
}

/**
 * Wie `readableScope`, aber aus bereits geladenen Sichten (`listVisibleProjects`)
 * — für Aufrufer, die die Sichten ohnehin brauchen (Seitenleiste), damit die
 * Rechte nicht zweimal geladen werden.
 */
export function scopeOfViews(views: ProjectView[]): { projectIds: string[]; hiddenTopicIds: string[]; topicIds: string[] } {
  const projectIds: string[] = [];
  const hiddenTopicIds: string[] = [];
  const topicIds: string[] = [];
  for (const v of views) {
    const visible = new Set(v.topics.map((t) => t.id));
    if (atLeast(v.role, "VIEWER")) {
      projectIds.push(v.project.id);
      for (const id of v.ctx.topicIds) if (!visible.has(id)) hiddenTopicIds.push(id);
    } else {
      topicIds.push(...visible);
    }
  }
  return { projectIds, hiddenTopicIds, topicIds };
}

/**
 * Bedeutung: (Projekt lesbar UND (kein Topic ODER Topic nicht verborgen))
 * ODER (Topic einzeln lesbar).
 */
export async function readableWhere(
  actor: Actor,
  opts: { projectId?: string } = {},
): Promise<{ OR: Array<Record<string, unknown>> }> {
  return readableWhereOfScope(await readableScope(actor, opts));
}

/**
 * Wie `readableWhere`, aber aus bereits geladenen Sichten
 * (`listVisibleProjects`) — für Aufrufer, die die Sichten ohnehin brauchen
 * (Notizen-Baum), damit die Rechte nicht zweimal geladen werden.
 */
export function readableWhereOfViews(views: ProjectView[]): { OR: Array<Record<string, unknown>> } {
  return readableWhereOfScope(scopeOfViews(views));
}

/**
 * Projekt und Topic eines Orts, wenn er in diesen Sichten lesbar ist, sonst
 * null — für Listen, die auf Orte zeigen (Verknüpfungen von Aufgaben).
 * Derselbe Maßstab wie `requireContentRole(…, "VIEWER")`: Wer nur einzelne
 * Topics lesen darf, bekommt das Projekt selbst nicht.
 */
export function readablePlaceOfViews(views: readonly ProjectView[], place: { projectId: string; topicId: string | null }): { view: ProjectView; topic: ProjectView["topics"][number] | null } | null {
  const view = views.find((v) => v.project.id === place.projectId);
  if (!view) return null;
  if (place.topicId === null) return atLeast(view.role, "VIEWER") ? { view, topic: null } : null;
  const topic = view.topics.find((t) => t.id === place.topicId);
  return topic && atLeast(view.topicRoles.get(topic.id) ?? "NONE", "VIEWER") ? { view, topic } : null;
}

function readableWhereOfScope(s: { projectIds: string[]; hiddenTopicIds: string[]; topicIds: string[] }): { OR: Array<Record<string, unknown>> } {
  return {
    OR: [
      {
        projectId: { in: s.projectIds },
        OR: [{ topicId: null }, { topicId: { notIn: s.hiddenTopicIds } }],
      },
      { topicId: { in: s.topicIds } },
    ],
  };
}
