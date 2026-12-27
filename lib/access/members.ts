/**
 * Mitglieder eines Ortes und die Rechte einzelner Nutzer (Aufgaben,
 * Benutzerverwaltung, Vorschau des Verschiebens).
 */
import type { MemberRole, Project, Topic } from "@/lib/generated/prisma/client";
import { prisma, type Db } from "@/lib/prisma";

import { atLeast, canManageProject, canSeeProject, userProjectRole, userTopicRole, visibleTopicIds } from "./rules";
import type { Actor, ProjectAccessContext } from "./types";
import { buildContext, topicRolesIn, type ContentTarget } from "./context";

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
    select: { ownerId: true, isPrivate: true, archivedAt: true, owner: { select: userSelect }, members: { select: { role: true, user: { select: userSelect } } }, topics: { select: { id: true, archivedAt: true } } },
  });
  if (!project) return [];
  const topicId = target.topicId ?? null;
  const topicMembers = topicId ? await db.topicMember.findMany({ where: { topicId }, select: { role: true, user: { select: userSelect } } }) : [];
  const users = new Map<string, { id: string; name: string | null; email: string; status: string }>();
  for (const u of [project.owner, ...project.members.map((m) => m.user), ...topicMembers.map((m) => m.user)]) users.set(u.id, u);
  const out: PlaceMember[] = [];
  for (const u of users.values()) {
    if (u.status === "BLOCKED") continue;
    const ctx = buildContext(
      { ...project, id: target.projectId },
      project.members.find((m) => m.user.id === u.id)?.role ?? null,
      new Map(topicMembers.filter((m) => m.user.id === u.id).map((m) => [topicId!, m.role])),
    );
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

export type UserAccessOverview = {
  /** Projekte, die der handelnde Admin verwalten darf, mit den Rechten des Nutzers. */
  projects: SubjectProjectAccess[];
  /**
   * Private Projekte, die der handelnde Admin NICHT verwalten darf und in
   * denen der Nutzer Eigentümer ist oder etwas sieht — nur als Zahl, ohne
   * Namen, Topics und Rollen.
   */
  hiddenPrivateCount: number;
};

/**
 * Rechte EINES Nutzers in allen Projekten der Instanz — für die
 * Benutzerverwaltung. Bewertet mit denselben Regeln wie jede Anfrage
 * (`userProjectRole`, `userTopicRole`, `canSeeProject`), als Web-Sitzung des
 * Nutzers, also ohne Key-Beschränkung. Wer das sehen darf (nur Admins),
 * prüft der aufrufende Dienst.
 *
 * Gefiltert nach dem HANDELNDEN (`viewer`): Ein privates Projekt erscheint
 * nur, wenn der Handelnde es selbst verwalten darf (sonst verrieten Namen
 * von Projekt und Topics und die Mitgliederstruktur etwas, und zuweisen
 * könnte er dort ohnehin nichts); darin nur die Topics, die er selbst sieht.
 * Sonst zählt es nur mit, falls der Nutzer dort Zugang hat.
 */
export async function describeUserAccess(
  viewer: Actor,
  subject: { userId: string; userRole: Actor["userRole"] },
): Promise<UserAccessOverview> {
  const userIds = [...new Set([subject.userId, viewer.userId])];
  const [projects, topicMembers] = await Promise.all([
    prisma.project.findMany({
      orderBy: { name: "asc" },
      include: {
        topics: { orderBy: { name: "asc" } },
        members: { where: { userId: { in: userIds } }, select: { userId: true, role: true } },
      },
    }),
    prisma.topicMember.findMany({ where: { userId: { in: userIds } }, select: { userId: true, topicId: true, role: true } }),
  ]);
  const rolesOf = (userId: string) => new Map(topicMembers.filter((m) => m.userId === userId).map((m) => [m.topicId, m.role]));
  const subjectTopicRoles = rolesOf(subject.userId);
  const viewerTopicRoles = rolesOf(viewer.userId);
  const who: Actor = { kind: "session", userId: subject.userId, userRole: subject.userRole };
  const out: SubjectProjectAccess[] = [];
  let hiddenPrivateCount = 0;
  for (const p of projects) {
    const { members, topics, ...project } = p;
    const contextFor = (userId: string, roles: Map<string, MemberRole>): ProjectAccessContext =>
      buildContext(p, members.find((m) => m.userId === userId)?.role ?? null, topicRolesIn(topics, roles));
    const ctx = contextFor(subject.userId, subjectTopicRoles);
    const visible = canSeeProject(who, ctx);
    const isOwner = p.ownerId === subject.userId;
    let shownTopics = topics;
    if (p.isPrivate) {
      const viewerCtx = contextFor(viewer.userId, viewerTopicRoles);
      if (!canManageProject(viewer, viewerCtx)) {
        if (visible || isOwner) hiddenPrivateCount++;
        continue;
      }
      const viewerTopics = new Set(visibleTopicIds(viewer, viewerCtx));
      shownTopics = topics.filter((t) => viewerTopics.has(t.id));
    }
    // Herkunft „Admin“ nur, wo die Admin-Rolle wirklich zählt (nicht in privaten Projekten).
    const superior: RoleSource | null = isOwner ? "owner" : subject.userRole === "ADMIN" && !p.isPrivate ? "admin" : null;
    out.push({
      project,
      projectRole: ctx.projectRole,
      effective: userProjectRole(who, ctx),
      source: superior ?? (ctx.projectRole ? "project" : "none"),
      isOwner,
      visible,
      topics: shownTopics.map((topic) => {
        const topicRole = ctx.topicRoles.get(topic.id) ?? null;
        const eff = userTopicRole(who, ctx, topic.id);
        const source: RoleSource = superior ?? (topicRole ? "topic" : ctx.projectRole ? "project" : "none");
        return { topic, topicRole, effective: eff, source };
      }),
    });
  }
  return { projects: out, hiddenPrivateCount };
}

/**
 * Gibt es an einem der Topics eigene Topic-Rollen (auch „kein Zugriff“)?
 * Dann können dort andere Personen lesen als im übrigen Projekt — die
 * Vorschau des Verschiebens weist darauf hin (lib/content/move-many.ts).
 * Verrät keine Namen und keine Zahl.
 */
export async function topicsHaveOwnRoles(topicIds: ReadonlyArray<string | null>, db: Db = prisma): Promise<boolean> {
  const ids = topicIds.filter((t): t is string => t !== null);
  if (ids.length === 0) return false;
  return (await db.topicMember.findFirst({ where: { topicId: { in: ids } }, select: { topicId: true } })) !== null;
}
