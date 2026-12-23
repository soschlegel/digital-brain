/**
 * Seitenleiste (docs/komponenten/oberflaeche.md): Projektbaum mit Farben,
 * angeheftete Projekte und der Punkt „Neues seit deinem letzten Besuch“.
 *
 * Rechte ausschließlich über lib/access: Der Baum kommt aus
 * `listVisibleProjects` (nur sichtbare Projekte und Topics), die Abfrage für
 * „Neues“ filtert mit denselben Listen wie `readableWhere` direkt in SQL —
 * für Unsichtbares entsteht nie ein Punkt.
 */
import { Prisma } from "@/lib/generated/prisma/client";

import { listVisibleProjects, requireProjectView, scopeOfViews, type Actor, type ProjectView } from "@/lib/access";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import type { ProjectOrder } from "@/lib/preferences/theme";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";
import { projectIconOf, type ProjectIcon } from "@/lib/projects/icons";

/** Älteres zählt nie als „neu“ — hält die Abfrage klein, auch für Orte ohne Besuch. */
export const NEW_WINDOW_DAYS = 14;

/**
 * Audit-Aktionen, die Inhalte eines Orts ändern (anlegen, speichern,
 * verschieben, löschen, Push). Nicht dabei: Abrufe durch den Worker
 * (`bookmark.fetch`, `repo.sync`), Mitglieder, Einstellungen.
 */
export const CONTENT_ACTIONS = [
  "note.create",
  "note.update",
  "note.restore",
  "note.move",
  "note.delete",
  "file.create",
  "file.replace",
  "file.rename",
  "file.move",
  "file.delete",
  "diagram.create",
  "diagram.update",
  "diagram.rename",
  "diagram.move",
  "diagram.delete",
  "bookmark.create",
  "bookmark.update",
  "bookmark.move",
  "bookmark.delete",
  "repo.create",
  "repo.import",
  "repo.push",
  "repo.move",
  "repo.delete",
] as const;

export type SidebarTopic = {
  id: string;
  slug: string;
  name: string;
  hasNew: boolean;
  /** Letzter eigener Besuch (ms seit 1970) — „Zuletzt besucht“ im Schnellwechsler. */
  lastVisit: number | null;
  /** Archiviert (Regel 7a): nicht im Baum, außer man steht darin; kein Punkt „neu“. */
  archived: boolean;
};
export type SidebarProject = {
  id: string;
  slug: string;
  name: string;
  color: ProjectColor;
  icon: ProjectIcon | null;
  isPrivate: boolean;
  /** Von der Person ausgeblendet (lib/navigation/hidden.ts): nicht im Baum, kein Punkt. */
  hidden: boolean;
  /** Archiviert (für alle schreibgeschützt): nicht im Baum, außer man steht darin. */
  archived: boolean;
  /** Letzter eigener Besuch direkt am Projekt (ms seit 1970). */
  lastVisit: number | null;
  pinned: boolean;
  /** Neues direkt am Projekt (Inhalte ohne Topic). */
  ownNew: boolean;
  /** Neues direkt am Projekt oder in einem sichtbaren Topic. */
  hasNew: boolean;
  topics: SidebarTopic[];
};

/** Schlüssel eines Orts für die Menge „neu“: Projekt selbst bzw. Topic. */
const placeKey = (projectId: string, topicId: string | null) => (topicId ? `t:${topicId}` : `p:${projectId}`);

/**
 * Orte mit Änderungen durch andere seit dem letzten Besuch — EINE Abfrage
 * für die ganze Leiste. Grundlage ist das AuditLog (jede Inhaltsänderung
 * schreibt dort Person, Projekt und Topic; Index `projectId, createdAt`),
 * verbunden mit dem eigenen Besuch des Orts. Ohne Besuch gilt das Fenster
 * von `NEW_WINDOW_DAYS` Tagen. Eigene Änderungen (auch per eigenem API-Key)
 * und solche des Systems zählen nicht.
 */
export async function newPlaceKeys(actor: Actor, views: ProjectView[], now = new Date()): Promise<Set<string>> {
  if (views.length === 0) return new Set();
  const scope = scopeOfViews(views);
  if (scope.projectIds.length === 0 && scope.topicIds.length === 0) return new Set();
  const allProjects = views.map((v) => v.project.id);
  const since = new Date(now.getTime() - NEW_WINDOW_DAYS * 86_400_000);
  // Leere Listen als leeres Array (ANY('{}') ist immer falsch) — kein Sonderfall in SQL.
  const rows = await prisma.$queryRaw<Array<{ projectId: string; topicId: string | null }>>(Prisma.sql`
    SELECT a."projectId", a."topicId"
    FROM "AuditLog" a
    LEFT JOIN "PlaceVisit" v
      ON v."userId" = ${actor.userId}
     AND v."projectId" = a."projectId"
     AND v."topicId" IS NOT DISTINCT FROM a."topicId"
    WHERE a."projectId" = ANY(${allProjects}::text[])
      AND a."createdAt" > ${since}
      AND a."action" = ANY(${[...CONTENT_ACTIONS]}::text[])
      AND a."userId" IS NOT NULL
      AND a."userId" <> ${actor.userId}
      AND (v."visitedAt" IS NULL OR a."createdAt" > v."visitedAt")
      AND (
        (a."projectId" = ANY(${scope.projectIds}::text[])
          AND (a."topicId" IS NULL OR NOT (a."topicId" = ANY(${scope.hiddenTopicIds}::text[]))))
        OR a."topicId" = ANY(${scope.topicIds}::text[])
      )
    GROUP BY a."projectId", a."topicId"
  `);
  return new Set(rows.map((r) => placeKey(r.projectId, r.topicId)));
}

/**
 * Daten der Seitenleiste: sichtbare Projekte samt Topics, Farbe, Symbol,
 * angeheftet, Punkt „neu“ und letzter eigener Besuch. Reihenfolge nach der
 * Wahl der Person (`order`): alphabetisch (wie `listVisibleProjects`) oder
 * zuletzt benutzt zuerst (jüngster Besuch am Projekt oder einem seiner
 * Topics; nie Besuchte danach alphabetisch).
 */
export async function loadSidebar(actor: Actor, opts: { order?: ProjectOrder; now?: Date } = {}): Promise<SidebarProject[]> {
  const views = await listVisibleProjects(actor);
  if (views.length === 0) return [];
  const ids = views.map((v) => v.project.id);
  const [pins, hides, fresh, visits] = await Promise.all([
    prisma.projectPin.findMany({ where: { userId: actor.userId, projectId: { in: ids } }, select: { projectId: true } }),
    prisma.projectHide.findMany({ where: { userId: actor.userId, projectId: { in: ids } }, select: { projectId: true } }),
    newPlaceKeys(actor, views, opts.now ?? new Date()),
    // Höchstens ein Datensatz je Person und Ort (Teilindizes) — also so viele wie Orte.
    prisma.placeVisit.findMany({ where: { userId: actor.userId, projectId: { in: ids } }, select: { projectId: true, topicId: true, visitedAt: true } }),
  ]);
  const pinned = new Set(pins.map((p) => p.projectId));
  const hidden = new Set(hides.map((h) => h.projectId));
  const visitAt = new Map(visits.map((v) => [placeKey(v.projectId, v.topicId), v.visitedAt.getTime()]));
  const out = views.map((v) => {
    // Ausgeblendet oder archiviert: nie ein Punkt „Neues“ (die Person will davon nichts hören bzw. dort ändert sich nichts).
    const quiet = hidden.has(v.project.id) || v.archived;
    const topics = v.topics.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      hasNew: !quiet && !v.archivedTopicIds.has(t.id) && fresh.has(placeKey(v.project.id, t.id)),
      lastVisit: visitAt.get(placeKey(v.project.id, t.id)) ?? null,
      archived: v.archivedTopicIds.has(t.id),
    }));
    const ownNew = !quiet && fresh.has(placeKey(v.project.id, null));
    return {
      id: v.project.id,
      slug: v.project.slug,
      name: v.project.name,
      color: projectColorOf(v.project),
      icon: projectIconOf(v.project),
      isPrivate: v.project.isPrivate,
      hidden: hidden.has(v.project.id),
      archived: v.archived,
      lastVisit: visitAt.get(placeKey(v.project.id, null)) ?? null,
      pinned: pinned.has(v.project.id) && !hidden.has(v.project.id),
      ownNew,
      hasNew: ownNew || topics.some((t) => t.hasNew),
      topics,
    };
  });
  return opts.order === "zuletzt" ? sortByRecentUse(out) : out;
}

/**
 * Zuletzt besuchte Orte (Schlüssel `projektId/topicId`, jüngster zuerst) aus
 * den Daten der Leiste — „Zuletzt benutzt“ der Ortswahl.
 */
export function recentPlaceKeysOf(projects: readonly SidebarProject[], limit = 12): string[] {
  const all: Array<{ key: string; at: number }> = [];
  for (const p of projects) {
    if (p.lastVisit) all.push({ key: `${p.id}/`, at: p.lastVisit });
    for (const t of p.topics) if (t.lastVisit) all.push({ key: `${p.id}/${t.id}`, at: t.lastVisit });
  }
  return all
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map((x) => x.key);
}

/** Zuletzt benutzt zuerst:jüngster Besuch am Projekt oder in einem Topic; Gleichstand/nie besucht → bisherige Reihenfolge. */
export function sortByRecentUse<T extends { lastVisit: number | null; topics: Array<{ lastVisit: number | null }> }>(projects: T[]): T[] {
  const last = (p: T) => Math.max(p.lastVisit ?? 0, ...p.topics.map((t) => t.lastVisit ?? 0));
  return projects
    .map((p, i) => ({ p, i, at: last(p) }))
    .sort((a, b) => b.at - a.at || a.i - b.i)
    .map((x) => x.p);
}

/** Angeheftete, sichtbare Projekte der Person (Einstellungen → Navigation). */
export async function listPinnedProjects(actor: Actor): Promise<Array<{ id: string; slug: string; name: string; color: ProjectColor; icon: ProjectIcon | null }>> {
  const views = await listVisibleProjects(actor);
  if (views.length === 0) return [];
  const pins = await prisma.projectPin.findMany({ where: { userId: actor.userId, projectId: { in: views.map((v) => v.project.id) } }, select: { projectId: true } });
  const pinned = new Set(pins.map((p) => p.projectId));
  return views
    .filter((v) => pinned.has(v.project.id))
    .map((v) => ({ id: v.project.id, slug: v.project.slug, name: v.project.name, color: projectColorOf(v.project), icon: projectIconOf(v.project) }));
}

/** Ausgeblendete, sichtbare Projekte der Person (Einstellungen → Navigation, „Einblenden“). */
export async function listHiddenProjects(
  actor: Actor,
): Promise<Array<{ id: string; slug: string; name: string; color: ProjectColor; icon: ProjectIcon | null; archived: boolean }>> {
  const views = await listVisibleProjects(actor);
  if (views.length === 0) return [];
  const hides = await prisma.projectHide.findMany({ where: { userId: actor.userId, projectId: { in: views.map((v) => v.project.id) } }, select: { projectId: true } });
  const hidden = new Set(hides.map((h) => h.projectId));
  return views
    .filter((v) => hidden.has(v.project.id))
    .map((v) => ({ id: v.project.id, slug: v.project.slug, name: v.project.name, color: projectColorOf(v.project), icon: projectIconOf(v.project), archived: v.archived }));
}

/**
 * Besuch eines Orts merken (beim Öffnen von Projekt bzw. Topic). Nur für
 * Sichtbares — sonst „nicht gefunden“ wie überall. Ein Datensatz je Person
 * und Ort (Teilindizes der Migration), der Zeitpunkt wird überschrieben.
 */
export async function recordVisit(actor: Actor, target: { projectId: string; topicId: string | null }, now = new Date()): Promise<void> {
  const view = await requireProjectView(actor, target.projectId);
  if (target.topicId) {
    if (!view.topics.some((t) => t.id === target.topicId)) throw new NotFoundError("Topic nicht gefunden.");
    await prisma.$executeRaw`
      INSERT INTO "PlaceVisit" ("id", "userId", "projectId", "topicId", "visitedAt")
      VALUES (${visitId()}, ${actor.userId}, ${target.projectId}, ${target.topicId}, ${now})
      ON CONFLICT ("userId", "topicId") WHERE "topicId" IS NOT NULL
      DO UPDATE SET "visitedAt" = GREATEST("PlaceVisit"."visitedAt", EXCLUDED."visitedAt")`;
  } else {
    await prisma.$executeRaw`
      INSERT INTO "PlaceVisit" ("id", "userId", "projectId", "topicId", "visitedAt")
      VALUES (${visitId()}, ${actor.userId}, ${target.projectId}, NULL, ${now})
      ON CONFLICT ("userId", "projectId") WHERE "topicId" IS NULL
      DO UPDATE SET "visitedAt" = GREATEST("PlaceVisit"."visitedAt", EXCLUDED."visitedAt")`;
  }
}

/**
 * Projekt anheften bzw. lösen (nur sichtbare Projekte; rein persönlich, kein
 * Audit). Anheften blendet ein ausgeblendetes Projekt wieder ein.
 */
export async function setProjectPin(actor: Actor, projectId: string, pinned: boolean): Promise<void> {
  await requireProjectView(actor, projectId);
  if (pinned) {
    await prisma.$transaction([
      prisma.projectPin.upsert({ where: { userId_projectId: { userId: actor.userId, projectId } }, create: { userId: actor.userId, projectId }, update: {} }),
      prisma.projectHide.deleteMany({ where: { userId: actor.userId, projectId } }),
    ]);
  } else {
    await prisma.projectPin.deleteMany({ where: { userId: actor.userId, projectId } });
  }
}

/** Ist das Projekt für diese Person angeheftet? (Projektkopf) */
export async function isProjectPinned(actor: Actor, projectId: string): Promise<boolean> {
  return (await prisma.projectPin.count({ where: { userId: actor.userId, projectId } })) > 0;
}

/** Id für neue Besuchszeilen (Prisma-`cuid()` gibt es im Raw-SQL nicht). */
function visitId(): string {
  return `v${crypto.randomUUID().replace(/-/g, "")}`;
}
