/**
 * Seitenleiste (docs/komponenten/oberflaeche.md): Projektbaum mit Farben,
 * angeheftete Projekte und der Punkt „Neues seit deinem letzten Besuch“.
 *
 * Rechte ausschließlich über lib/access: Der Baum kommt aus
 * `listVisibleProjects` (nur sichtbare Projekte und Topics), die Abfrage für
 * „Neues“ filtert mit denselben Listen wie `readableWhere` direkt in SQL —
 * für Unsichtbares entsteht nie ein Punkt.
 */
import { Prisma } from "@prisma/client";

import { listVisibleProjects, requireProjectView, scopeOfViews, type Actor, type ProjectView } from "@/lib/access";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";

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

export type SidebarTopic = { id: string; slug: string; name: string; hasNew: boolean };
export type SidebarProject = {
  id: string;
  slug: string;
  name: string;
  color: ProjectColor;
  isPrivate: boolean;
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

/** Daten der Seitenleiste: sichtbare Projekte samt Topics, Farbe, angeheftet, Punkt „neu“. */
export async function loadSidebar(actor: Actor, now = new Date()): Promise<SidebarProject[]> {
  const views = await listVisibleProjects(actor);
  if (views.length === 0) return [];
  const [pins, fresh] = await Promise.all([
    prisma.projectPin.findMany({ where: { userId: actor.userId, projectId: { in: views.map((v) => v.project.id) } }, select: { projectId: true } }),
    newPlaceKeys(actor, views, now),
  ]);
  const pinned = new Set(pins.map((p) => p.projectId));
  return views.map((v) => {
    const topics = v.topics.map((t) => ({ id: t.id, slug: t.slug, name: t.name, hasNew: fresh.has(placeKey(v.project.id, t.id)) }));
    const ownNew = fresh.has(placeKey(v.project.id, null));
    return {
      id: v.project.id,
      slug: v.project.slug,
      name: v.project.name,
      color: projectColorOf(v.project),
      isPrivate: v.project.isPrivate,
      pinned: pinned.has(v.project.id),
      ownNew,
      hasNew: ownNew || topics.some((t) => t.hasNew),
      topics,
    };
  });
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

/** Projekt anheften bzw. lösen (nur sichtbare Projekte; rein persönlich, kein Audit). */
export async function setProjectPin(actor: Actor, projectId: string, pinned: boolean): Promise<void> {
  await requireProjectView(actor, projectId);
  if (pinned) {
    await prisma.projectPin.upsert({ where: { userId_projectId: { userId: actor.userId, projectId } }, create: { userId: actor.userId, projectId }, update: {} });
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
