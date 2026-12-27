/**
 * Sichten: Rollen an Projekt und Topic, sichtbare Projekte und Topics eines
 * Akteurs.
 */
import { cache } from "react";

import type { MemberRole, Prisma, Project, Topic } from "@/lib/generated/prisma/client";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import {
  archiveAllows,
  canArchiveProject,
  canArchiveTopic,
  canManageProject,
  canManageTopic,
  canSeeProject,
  effectiveProjectRole,
  effectiveTopicRole,
  visibleTopicIds,
} from "./rules";
import type { Actor, ProjectAccessContext } from "./types";
import { buildContext, loadProjectContext, topicRolesIn, type ProjectWithTopics } from "./context";

/** Wirksame Rolle für Inhalte direkt am Projekt (NONE, wenn es das Projekt nicht gibt). */
export async function getProjectRole(actor: Actor, projectId: string): Promise<MemberRole> {
  const loaded = await loadProjectContext(actor, projectId);
  return loaded ? effectiveProjectRole(actor, loaded.ctx) : "NONE";
}

/** Wirksame Rolle an einem Topic (NONE, wenn es das Topic nicht gibt). */
export async function getTopicRole(actor: Actor, topicId: string): Promise<MemberRole> {
  const topic = await prisma.topic.findUnique({ where: { id: topicId }, select: { projectId: true } });
  if (!topic) return "NONE";
  const loaded = await loadProjectContext(actor, topic.projectId);
  return loaded ? effectiveTopicRole(actor, loaded.ctx, topicId) : "NONE";
}

export type ProjectView = {
  project: Project;
  /** Topics, die der Akteur sehen darf. */
  topics: Topic[];
  /** Rolle für Inhalte direkt am Projekt (kann NONE sein: nur Topic-Rechte). */
  role: MemberRole;
  /** Rolle je sichtbarem Topic. */
  topicRoles: Map<string, MemberRole>;
  /**
   * Verwaltungsrecht (Einstellungsseiten sichtbar). In einem archivierten
   * Projekt nur noch zum Ansehen, Wiederherstellen und Löschen — ändern
   * zeigt `canChange`.
   */
  canManage: boolean;
  /** Verwalten UND ändern (Regel 7: nicht in archivierten Projekten). */
  canChange: boolean;
  /** Archiviert (Regel 7): Inhalte für alle nur lesbar. */
  archived: boolean;
  /** Darf archivieren bzw. wiederherstellen (`canArchiveProject`). */
  canArchive: boolean;
  /** Archivierte unter den sichtbaren Topics (Regel 7a) — für Listen, die sie hinten bzw. unter „Archiv“ zeigen. */
  archivedTopicIds: ReadonlySet<string>;
  ctx: ProjectAccessContext;
};

function toView(actor: Actor, project: ProjectWithTopics, ctx: ProjectAccessContext): ProjectView {
  const visible = new Set(visibleTopicIds(actor, ctx));
  const { topics, ...rest } = project;
  const shown = topics.filter((t) => visible.has(t.id));
  const canManage = canManageProject(actor, ctx);
  return {
    project: rest,
    topics: shown,
    role: effectiveProjectRole(actor, ctx),
    topicRoles: new Map(shown.map((t) => [t.id, effectiveTopicRole(actor, ctx, t.id)])),
    canManage,
    canChange: canManage && archiveAllows(ctx, "change"),
    archived: ctx.archived,
    canArchive: canArchiveProject(actor, ctx),
    archivedTopicIds: new Set(shown.filter((t) => t.archivedAt !== null).map((t) => t.id)),
    ctx,
  };
}

/**
 * Projekt samt sichtbaren Topics — oder NotFoundError, wenn es fehlt ODER
 * der Akteur es nicht sehen darf (keine Auskunft über Existenz).
 */
export async function requireProjectView(actor: Actor, projectId: string): Promise<ProjectView> {
  const loaded = await loadProjectContext(actor, projectId);
  if (!loaded || !canSeeProject(actor, loaded.ctx)) throw new NotFoundError("Projekt nicht gefunden.");
  return toView(actor, loaded.project, loaded.ctx);
}

/** Wie requireProjectView, aber über den Slug (für Seiten). */
export async function requireProjectViewBySlug(actor: Actor, slug: string): Promise<ProjectView> {
  const p = await prisma.project.findUnique({ where: { slug }, select: { id: true } });
  if (!p) throw new NotFoundError("Projekt nicht gefunden.");
  return requireProjectView(actor, p.id);
}

/** Merkt sich die Sichten je Akteur-Objekt für eine Darstellung (siehe listVisibleProjects). */
const visibleProjectsOfRender = cache((actor: Actor) => loadVisibleProjects(actor));

/**
 * Alle Projekte, die der Akteur sehen darf, nach Name sortiert.
 *
 * Eine Seite fragt das je Aufruf oft zehnmal ab (Layout, Zähler, Seite,
 * `readableWhere` in jedem Dienst). Deshalb gilt das Ergebnis für die Dauer
 * EINER Seitendarstellung (React Server Components) je Akteur-Objekt — die
 * Sitzung liefert dort über `getSessionState` (ebenfalls `cache`) für alle
 * Aufrufer dasselbe Objekt. Außerhalb einer Darstellung — Server Actions,
 * Route-Handler, MCP, Git, WebSocket, Worker, Tests — merkt sich React
 * nichts (Next führt Actions vor der Darstellung und außerhalb des
 * React-Anfragekontexts aus): Dort wird jedes Mal frisch geladen, eine
 * Entscheidung nach einer Rechteänderung in derselben Action sieht also den
 * neuen Stand. Die Darstellung nach einer Action ist ein neuer Kontext.
 * Abgesichert in tests/db/access-request-memo.db.test.ts.
 *
 * Die Liste ist eine Kopie; die Sichten selbst teilen sich alle Aufrufer
 * derselben Darstellung und dürfen nicht verändert werden.
 */
export async function listVisibleProjects(actor: Actor): Promise<ProjectView[]> {
  return [...(await visibleProjectsOfRender(actor))];
}

async function loadVisibleProjects(actor: Actor): Promise<ProjectView[]> {
  // Repo-Token (Regel 9): sieht keine Orte — die Regeln ergäben ohnehin NONE,
  // so wird gar nicht erst geladen.
  if (actor.kind === "repoToken") return [];
  // Vorauswahl in SQL, Entscheidung in den Regeln. Admins sehen alle nicht
  // privaten Projekte; private nur wie jeder andere über Eigentum/Mitgliedschaft.
  const related: Prisma.ProjectWhereInput[] = [
    { ownerId: actor.userId },
    { members: { some: { userId: actor.userId } } },
    { topics: { some: { members: { some: { userId: actor.userId } } } } },
  ];
  if (actor.userRole === "ADMIN") related.push({ isPrivate: false });
  let where: Prisma.ProjectWhereInput = { OR: related };
  if (actor.kind === "apiKey") {
    const projectIds = actor.scopes.flatMap((s) => (s.projectId ? [s.projectId] : []));
    const topicIds = actor.scopes.flatMap((s) => (s.topicId ? [s.topicId] : []));
    where = { AND: [where, { OR: [{ id: { in: projectIds } }, { topics: { some: { id: { in: topicIds } } } }] }] };
  }
  const projects = await prisma.project.findMany({
    where,
    orderBy: { name: "asc" },
    include: {
      topics: { orderBy: { name: "asc" } },
      members: { where: { userId: actor.userId }, select: { role: true } },
    },
  });
  if (projects.length === 0) return [];
  const topicMembers = await prisma.topicMember.findMany({
    where: { userId: actor.userId, topic: { projectId: { in: projects.map((p) => p.id) } } },
    select: { topicId: true, role: true },
  });
  const topicRoles = new Map(topicMembers.map((m) => [m.topicId, m.role]));
  const out: ProjectView[] = [];
  for (const p of projects) {
    const { members, ...project } = p;
    const ctx = buildContext(p, members[0]?.role ?? null, topicRolesIn(p.topics, topicRoles));
    if (canSeeProject(actor, ctx)) out.push(toView(actor, project, ctx));
  }
  return out;
}

/** Topic samt Projekt-Sicht; NotFoundError, wenn unsichtbar. */
export async function requireTopicView(
  actor: Actor,
  projectId: string,
  topicSlug: string,
): Promise<{
  view: ProjectView;
  topic: Topic;
  role: MemberRole;
  canManage: boolean;
  canChange: boolean;
  /** Das Topic selbst ist archiviert (Regel 7a; das Projekt-Archiv steht in `view.archived`). */
  topicArchived: boolean;
  /** Darf das Topic archivieren bzw. wiederherstellen (`canArchiveTopic`). */
  canArchive: boolean;
}> {
  const view = await requireProjectView(actor, projectId);
  const topic = view.topics.find((t) => t.slug === topicSlug);
  if (!topic) throw new NotFoundError("Topic nicht gefunden.");
  const canManage = canManageTopic(actor, view.ctx, topic.id);
  return {
    view,
    topic,
    role: view.topicRoles.get(topic.id) ?? "NONE",
    canManage,
    canChange: canManage && archiveAllows(view.ctx, "change", topic.id),
    topicArchived: topic.archivedAt !== null,
    canArchive: canArchiveTopic(actor, view.ctx, topic.id),
  };
}
