/**
 * Datenbank-Helfer der Rechteprüfung: laden den Kontext aus der Datenbank
 * und entscheiden über die reinen Regeln (rules.ts). Die einzige Stelle,
 * die Mitgliedschafts-Tabellen für Rechtefragen liest.
 */
import type { MemberRole, Prisma, Project, Topic } from "@prisma/client";

import { AccessDeniedError, NotFoundError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

import {
  atLeast,
  canManageProject,
  canManageTopic,
  canExportContent,
  canSeeProject,
  canUseTransfer,
  effectiveContentRole,
  effectiveProjectRole,
  effectiveTopicRole,
  userProjectRole,
  userTopicRole,
  visibleTopicIds,
  type TransferAction,
} from "./rules";
import type { Actor, ProjectAccessContext } from "./types";

type ProjectWithTopics = Project & { topics: Topic[] };

/** Kontext für ein Projekt; null, wenn es das Projekt nicht gibt. */
export async function loadProjectContext(
  actor: Actor,
  projectId: string,
  db: Db = prisma,
): Promise<{ project: ProjectWithTopics; ctx: ProjectAccessContext } | null> {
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
    ctx: {
      projectId,
      ownerId: project.ownerId,
      projectRole: members[0]?.role ?? null,
      topicRoles: new Map(topicMembers.map((m) => [m.topicId, m.role])),
      topicIds: project.topics.map((t) => t.id),
    },
  };
}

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
  canManage: boolean;
  ctx: ProjectAccessContext;
};

function toView(actor: Actor, project: ProjectWithTopics, ctx: ProjectAccessContext): ProjectView {
  const visible = new Set(visibleTopicIds(actor, ctx));
  const { topics, ...rest } = project;
  const shown = topics.filter((t) => visible.has(t.id));
  return {
    project: rest,
    topics: shown,
    role: effectiveProjectRole(actor, ctx),
    topicRoles: new Map(shown.map((t) => [t.id, effectiveTopicRole(actor, ctx, t.id)])),
    canManage: canManageProject(actor, ctx),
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

/** Alle Projekte, die der Akteur sehen darf, nach Name sortiert. */
export async function listVisibleProjects(actor: Actor): Promise<ProjectView[]> {
  // Vorauswahl in SQL, Entscheidung in den Regeln. Admins sehen alles.
  let where: Prisma.ProjectWhereInput = {};
  if (actor.userRole !== "ADMIN") {
    where = {
      OR: [
        { ownerId: actor.userId },
        { members: { some: { userId: actor.userId } } },
        { topics: { some: { members: { some: { userId: actor.userId } } } } },
      ],
    };
  }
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
    const ctx: ProjectAccessContext = {
      projectId: p.id,
      ownerId: p.ownerId,
      projectRole: members[0]?.role ?? null,
      topicRoles: new Map(p.topics.filter((t) => topicRoles.has(t.id)).map((t) => [t.id, topicRoles.get(t.id)!])),
      topicIds: p.topics.map((t) => t.id),
    };
    if (canSeeProject(actor, ctx)) out.push(toView(actor, project, ctx));
  }
  return out;
}

/** Topic samt Projekt-Sicht; NotFoundError, wenn unsichtbar. */
export async function requireTopicView(
  actor: Actor,
  projectId: string,
  topicSlug: string,
): Promise<{ view: ProjectView; topic: Topic; role: MemberRole; canManage: boolean }> {
  const view = await requireProjectView(actor, projectId);
  const topic = view.topics.find((t) => t.slug === topicSlug);
  if (!topic) throw new NotFoundError("Topic nicht gefunden.");
  return {
    view,
    topic,
    role: view.topicRoles.get(topic.id) ?? "NONE",
    canManage: canManageTopic(actor, view.ctx, topic.id),
  };
}

export type ContentTarget = { projectId: string; topicId?: string | null };

/**
 * Prüft das Recht an einem Inhalt (Notiz, Datei, Grafik, Repo, Suche) mit
 * optionalem Topic. Unsichtbar → NotFoundError, sichtbar aber zu wenig Recht
 * → AccessDeniedError. Liefert die wirksame Rolle.
 */
export async function requireContentRole(actor: Actor, target: ContentTarget, min: MemberRole): Promise<MemberRole> {
  const loaded = await loadProjectContext(actor, target.projectId);
  if (!loaded) throw new NotFoundError();
  if (target.topicId && !loaded.ctx.topicIds.includes(target.topicId)) throw new NotFoundError();
  const role = effectiveContentRole(actor, loaded.ctx, target.topicId);
  if (!atLeast(role, "VIEWER")) throw new NotFoundError();
  if (!atLeast(role, min)) throw new AccessDeniedError();
  return role;
}

/** Projektverwaltung (Mitglieder, Einstellungen, Löschen, Topics anlegen). */
export async function requireProjectManager(actor: Actor, projectId: string): Promise<ProjectView> {
  const view = await requireProjectView(actor, projectId);
  if (!view.canManage) throw new AccessDeniedError();
  return view;
}

/** Topic-Verwaltung (Umbenennen, Mitglieder). */
export async function requireTopicManager(actor: Actor, topicId: string): Promise<{ view: ProjectView; topic: Topic }> {
  const t = await prisma.topic.findUnique({ where: { id: topicId }, select: { projectId: true } });
  if (!t) throw new NotFoundError("Topic nicht gefunden.");
  const view = await requireProjectView(actor, t.projectId);
  const topic = view.topics.find((x) => x.id === topicId);
  if (!topic) throw new NotFoundError("Topic nicht gefunden.");
  if (!canManageTopic(actor, view.ctx, topicId)) throw new AccessDeniedError();
  return { view, topic };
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
  const s = await readableScope(actor, opts);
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

export type PlaceMember = { id: string; name: string | null; email: string };

/**
 * Mitglieder eines Ortes (Projekt direkt oder Topic), die dort mindestens
 * lesen dürfen — für die Zuordnung von `@Name` in Aufgaben. Gezählt werden
 * nur ausdrückliche Beziehungen (Eigentümer, Projekt- und Topic-Mitglieder);
 * Admins ohne Mitgliedschaft gehören nicht dazu, gesperrte Nutzer nie.
 */
export async function listPlaceMembers(target: ContentTarget, db: Db = prisma): Promise<PlaceMember[]> {
  const userSelect = { id: true, name: true, email: true, status: true } as const;
  const project = await db.project.findUnique({
    where: { id: target.projectId },
    select: { ownerId: true, owner: { select: userSelect }, members: { select: { role: true, user: { select: userSelect } } }, topics: { select: { id: true } } },
  });
  if (!project) return [];
  const topicId = target.topicId ?? null;
  const topicMembers = topicId ? await db.topicMember.findMany({ where: { topicId }, select: { role: true, user: { select: userSelect } } }) : [];
  const users = new Map<string, { id: string; name: string | null; email: string; status: string }>();
  for (const u of [project.owner, ...project.members.map((m) => m.user), ...topicMembers.map((m) => m.user)]) users.set(u.id, u);
  const out: PlaceMember[] = [];
  for (const u of users.values()) {
    if (u.status === "BLOCKED") continue;
    const ctx: ProjectAccessContext = {
      projectId: target.projectId,
      ownerId: project.ownerId,
      projectRole: project.members.find((m) => m.user.id === u.id)?.role ?? null,
      topicRoles: new Map(topicMembers.filter((m) => m.user.id === u.id).map((m) => [topicId!, m.role])),
      topicIds: project.topics.map((t) => t.id),
    };
    // Als gewöhnlicher Nutzer bewerten: Admin-Rechte allein machen niemanden zum Mitglied.
    const who = { userId: u.id, userRole: "USER" as const };
    const role = topicId ? userTopicRole(who, ctx, topicId) : userProjectRole(who, ctx);
    if (atLeast(role, "VIEWER")) out.push({ id: u.id, name: u.name, email: u.email });
  }
  return out.sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email));
}

/** Woher eine wirksame Rolle kommt (für die Anzeige in der Benutzerverwaltung). */
export type RoleSource = "admin" | "owner" | "project" | "topic" | "none";

export type SubjectTopicAccess = {
  topic: Topic;
  /** Eingetragene Topic-Rolle; null = keine, es gilt die Projekt-Rolle. */
  topicRole: MemberRole | null;
  /** Wirksame Rolle des Nutzers am Topic (Regeln 1 und 2). */
  effective: MemberRole;
  source: RoleSource;
};

export type SubjectProjectAccess = {
  project: Project;
  /** Eingetragene Projekt-Rolle; null = kein Projektmitglied. */
  projectRole: MemberRole | null;
  /** Wirksame Rolle für Inhalte direkt am Projekt. */
  effective: MemberRole;
  source: RoleSource;
  isOwner: boolean;
  /** Sieht der Nutzer das Projekt (auch nur über Topic-Rollen, Regel 4)? */
  visible: boolean;
  topics: SubjectTopicAccess[];
};

/**
 * Rechte EINES Nutzers in allen Projekten der Instanz — für die
 * Benutzerverwaltung. Bewertet mit denselben Regeln wie jede Anfrage
 * (`userProjectRole`, `userTopicRole`, `canSeeProject`), als Web-Sitzung des
 * Nutzers, also ohne Key-Beschränkung. Wer das sehen darf (nur Admins),
 * prüft der aufrufende Dienst.
 */
export async function describeUserAccess(subject: { userId: string; userRole: Actor["userRole"] }): Promise<SubjectProjectAccess[]> {
  const [projects, topicMembers] = await Promise.all([
    prisma.project.findMany({
      orderBy: { name: "asc" },
      include: {
        topics: { orderBy: { name: "asc" } },
        members: { where: { userId: subject.userId }, select: { role: true } },
      },
    }),
    prisma.topicMember.findMany({ where: { userId: subject.userId }, select: { topicId: true, role: true } }),
  ]);
  const topicRoles = new Map(topicMembers.map((m) => [m.topicId, m.role]));
  const who: Actor = { kind: "session", userId: subject.userId, userRole: subject.userRole };
  return projects.map((p) => {
    const { members, topics, ...project } = p;
    const ctx: ProjectAccessContext = {
      projectId: p.id,
      ownerId: p.ownerId,
      projectRole: members[0]?.role ?? null,
      topicRoles: new Map(topics.filter((t) => topicRoles.has(t.id)).map((t) => [t.id, topicRoles.get(t.id)!])),
      topicIds: topics.map((t) => t.id),
    };
    const superior: RoleSource | null = subject.userRole === "ADMIN" ? "admin" : p.ownerId === subject.userId ? "owner" : null;
    const effective = userProjectRole(who, ctx);
    return {
      project,
      projectRole: ctx.projectRole,
      effective,
      source: superior ?? (ctx.projectRole ? "project" : "none"),
      isOwner: p.ownerId === subject.userId,
      visible: canSeeProject(who, ctx),
      topics: topics.map((topic) => {
        const topicRole = ctx.topicRoles.get(topic.id) ?? null;
        const eff = userTopicRole(who, ctx, topic.id);
        const source: RoleSource = superior ?? (topicRole ? "topic" : ctx.projectRole ? "project" : "none");
        return { topic, topicRole, effective: eff, source };
      }),
    };
  });
}

/** Export als ZIP: nur Web-Sitzung (Regel canExportContent), sonst AccessDeniedError. */
export function requireExportAccess(actor: Actor): void {
  if (!canExportContent(actor)) throw new AccessDeniedError("Exportieren geht nur in der Web-Oberfläche, nicht mit einem API-Key.");
}

/**
 * Transfer-Ablage: wirft AccessDeniedError, wenn der Akteur sie so nicht
 * nutzen darf (Regel in rules.ts, canUseTransfer). Kein Datenbankzugriff —
 * steht hier neben den anderen `require…`-Prüfungen der Dienste.
 */
export function requireTransferAccess(actor: Actor, action: TransferAction): void {
  if (!canUseTransfer(actor, action)) {
    throw new AccessDeniedError(
      action === "read"
        ? "Dieser API-Key darf die Transfer-Ablage nicht lesen."
        : action === "send"
          ? "Dieser API-Key darf nichts in die Transfer-Ablage legen."
          : "Transfer-Einträge lassen sich nur in der Web-Oberfläche verlängern, löschen oder übernehmen.",
    );
  }
}
