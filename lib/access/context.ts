/**
 * Kontext der Rechteprüfung aus der Datenbank laden — Grundlage aller
 * Datenbank-Helfer in diesem Ordner. Sie laden den Kontext und entscheiden
 * über die reinen Regeln (rules.ts); nur lib/access liest die
 * Mitgliedschafts-Tabellen für Rechtefragen.
 *
 * Nach außen (index.ts) gehen nur `loadProjectContext` und `ContentTarget`;
 * der Rest ist für die Nachbardateien.
 */
import { cache } from "react";

import type { MemberRole, Project, Topic } from "@/lib/generated/prisma/client";
import { ArchivedProjectError, ArchivedTopicError, NotFoundError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

import { atLeast, effectiveContentRole } from "./rules";
import type { Actor, ProjectAccessContext } from "./types";

export type ProjectWithTopics = Project & { topics: Topic[] };

type LoadedProject = { project: ProjectWithTopics; ctx: ProjectAccessContext };

/** Was ein Projekt für den Kontext mitbringen muss (Zeile aus Prisma, Felder wie geladen). */
type ContextSource = { id: string; ownerId: string; isPrivate: boolean; archivedAt: Date | null; topics: ReadonlyArray<{ id: string; archivedAt: Date | null }> };

/**
 * Kontext aus einer geladenen Projektzeile — die eine Stelle, die festlegt,
 * wie aus Datenbankfeldern die Eingaben der Regeln werden (`archived` aus
 * `archivedAt`, `topicIds` und `archivedTopicIds` aus den Topics).
 * `topicRoles` übernimmt der Aufrufer unverändert.
 */
export function buildContext(p: ContextSource, projectRole: MemberRole | null, topicRoles: ReadonlyMap<string, MemberRole>): ProjectAccessContext {
  return {
    projectId: p.id,
    ownerId: p.ownerId,
    isPrivate: p.isPrivate,
    archived: p.archivedAt !== null,
    archivedTopicIds: p.topics.filter((t) => t.archivedAt !== null).map((t) => t.id),
    projectRole,
    topicRoles,
    topicIds: p.topics.map((t) => t.id),
  };
}

/** Topic-Rollen eines Nutzers, beschränkt auf die Topics dieses Projekts (für Abfragen über mehrere Projekte). */
export function topicRolesIn(topics: ReadonlyArray<{ id: string }>, roles: ReadonlyMap<string, MemberRole>): Map<string, MemberRole> {
  return new Map(topics.filter((t) => roles.has(t.id)).map((t) => [t.id, roles.get(t.id)!]));
}

/**
 * Leserecht an einem Ort eines geladenen Projekts: Topic gehört nicht zum
 * Projekt oder wirksame Rolle unter VIEWER → NotFoundError (keine Auskunft
 * über Existenz). Liefert die wirksame Rolle. Die Archiv-Regel prüft der
 * Aufrufer selbst, weil sie je Frage anders greift.
 */
export function readableRole(actor: Actor, ctx: ProjectAccessContext, topicId: string | null | undefined): MemberRole {
  if (topicId && !ctx.topicIds.includes(topicId)) throw new NotFoundError();
  const role = effectiveContentRole(actor, ctx, topicId);
  if (!atLeast(role, "VIEWER")) throw new NotFoundError();
  return role;
}

/** Kontext laden und Leserecht am Ort verlangen (`readableRole`); unbekanntes Projekt → NotFoundError. */
export async function loadReadable(actor: Actor, target: ContentTarget, db: Db = prisma): Promise<{ ctx: ProjectAccessContext; role: MemberRole }> {
  const loaded = await loadProjectContext(actor, target.projectId, db);
  if (!loaded) throw new NotFoundError();
  return { ctx: loaded.ctx, role: readableRole(actor, loaded.ctx, target.topicId) };
}

/**
 * Kontext für ein Projekt; null, wenn es das Projekt nicht gibt.
 *
 * Ohne eigene Verbindung (`db`) gilt das Ergebnis wie bei
 * `listVisibleProjects` für eine Seitendarstellung je Akteur-Objekt und
 * Projekt; außerhalb einer Darstellung wird immer frisch geladen. Mit `db`
 * (Transaktion) nie gemerkt: Dort zählt der Stand der Transaktion.
 */
export async function loadProjectContext(actor: Actor, projectId: string, db: Db = prisma): Promise<LoadedProject | null> {
  if (db === prisma) return projectContextOfRender(actor, projectId);
  return loadProjectContextFrom(db, actor, projectId);
}

const projectContextOfRender = cache((actor: Actor, projectId: string) => loadProjectContextFrom(prisma, actor, projectId));

async function loadProjectContextFrom(db: Db, actor: Actor, projectId: string): Promise<LoadedProject | null> {
  const project = await db.project.findUnique({
    where: { id: projectId },
    include: {
      topics: { orderBy: { name: "asc" } },
      members: { where: { userId: actor.userId }, select: { role: true } },
    },
  });
  if (!project) return null;
  const topicMembers = await db.topicMember.findMany({
    where: { userId: actor.userId, topic: { projectId } },
    select: { topicId: true, role: true },
  });
  const { members, ...rest } = project;
  return {
    project: rest,
    ctx: buildContext(project, members[0]?.role ?? null, new Map(topicMembers.map((m) => [m.topicId, m.role]))),
  };
}

/** Passender Archiv-Fehler für einen archivierten Ort: Projekt vor Topic (das Projekt-Archiv hat Vorrang). */
export function archivedPlaceError(ctx: ProjectAccessContext): ArchivedProjectError {
  return ctx.archived ? new ArchivedProjectError() : new ArchivedTopicError();
}

export type ContentTarget = { projectId: string; topicId?: string | null };
