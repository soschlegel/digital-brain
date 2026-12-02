/**
 * Benutzerverwaltung: Zuordnungen eines Nutzers zu Projekten und Topics
 * (nur ADMIN über Web). Liest über `describeUserAccess` (lib/access) und
 * schreibt ausschließlich über die Mitglieder-Dienste aus
 * lib/projects/service.ts — die prüfen dort noch einmal Projekt- bzw.
 * Topic-Verwaltung und schreiben das AuditLog. Eine zweite Rechte-Logik gibt
 * es hier nicht.
 */
import { z } from "zod";

import { canAdministrate, describeUserAccess, requireProjectManager, requireTopicManager, type Actor } from "@/lib/access";
import { AccessDeniedError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { removeProjectMember, removeTopicMember, setProjectMember, setTopicMember } from "@/lib/projects/service";

function requireAdminActor(actor: Actor) {
  if (!canAdministrate(actor)) throw new AccessDeniedError();
}

const id = z.string().min(1).max(64);

/** Auswahl am Projekt: „NONE“ = kein Projektmitglied (Eintrag entfernen). */
export const PROJECT_ASSIGNMENT_ROLES = ["NONE", "VIEWER", "EDITOR", "MANAGER"] as const;
/** Auswahl am Topic: „INHERIT“ = keine Topic-Rolle, es gilt die Projekt-Rolle. */
export const TOPIC_ASSIGNMENT_ROLES = ["INHERIT", "NONE", "VIEWER", "EDITOR", "MANAGER"] as const;
export type ProjectAssignmentRole = (typeof PROJECT_ASSIGNMENT_ROLES)[number];
export type TopicAssignmentRole = (typeof TOPIC_ASSIGNMENT_ROLES)[number];

async function requireUser(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: id.parse(userId) }, select: { id: true, role: true } });
  if (!user) throw new NotFoundError("Nutzer nicht gefunden.");
  return user;
}

/**
 * Alle Projekte der Instanz mit Topics und den Rollen dieses Nutzers —
 * private Projekte nur, soweit der handelnde Admin sie selbst verwalten darf;
 * die übrigen nur als Zahl (Entscheidung in describeUserAccess).
 */
export async function getUserAssignments(actor: Actor, userId: string) {
  requireAdminActor(actor);
  const user = await requireUser(userId);
  return describeUserAccess(actor, { userId: user.id, userRole: user.role });
}

/**
 * Projekt-Rolle setzen oder (NONE) entfernen. Eingetragene Topic-Rollen
 * bleiben dabei bestehen — auch beim Entfernen: Wer dann nur noch
 * Topic-Rollen hat, sieht vom Projekt den Namen und genau diese Topics
 * (Regel 4). Die Oberfläche sagt das vor dem Speichern.
 */
export async function setUserProjectRole(actor: Actor, userId: string, projectId: string, rawRole: string) {
  requireAdminActor(actor);
  const role = z.enum(PROJECT_ASSIGNMENT_ROLES).parse(rawRole);
  const user = await requireUser(userId);
  const pid = id.parse(projectId);
  if (role !== "NONE") return setProjectMember(actor, pid, user.id, role);
  // Nichts eingetragen → nichts tun (kein leerer Audit-Eintrag).
  const existing = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: pid, userId: user.id } } });
  if (!existing) {
    await requireProjectManager(actor, pid);
    return;
  }
  await removeProjectMember(actor, pid, user.id);
}

/** Topic-Rolle setzen oder (INHERIT) entfernen, sodass wieder die Projekt-Rolle gilt. */
export async function setUserTopicRole(actor: Actor, userId: string, topicId: string, rawRole: string) {
  requireAdminActor(actor);
  const role = z.enum(TOPIC_ASSIGNMENT_ROLES).parse(rawRole);
  const user = await requireUser(userId);
  const tid = id.parse(topicId);
  if (role !== "INHERIT") return setTopicMember(actor, tid, user.id, role);
  const existing = await prisma.topicMember.findUnique({ where: { topicId_userId: { topicId: tid, userId: user.id } } });
  if (!existing) {
    // Auch ohne Eintrag erst das Verwaltungsrecht — sonst verriete die Antwort,
    // ob es ein Topic (etwa in einem privaten Projekt) gibt.
    await requireTopicManager(actor, tid);
    return;
  }
  await removeTopicMember(actor, tid, user.id);
}

/**
 * Alle Topic-Abweichungen dieses Nutzers im Projekt entfernen: Danach gilt
 * in jedem Topic wieder die Projekt-Rolle. Liefert die Zahl der entfernten
 * Einträge.
 *
 * In EINER Transaktion: Scheitert ein Eintrag, bleibt alles wie vorher (kein
 * Teilzustand, bei dem nur manche Topics zurückgesetzt sind). Das AuditLog
 * bleibt je Eintrag (`member.remove` über removeTopicMember, in derselben
 * Transaktion) — gleich wie beim Entfernen einzeln, so zeigt jede Zeile, um
 * welches Topic es ging.
 */
export async function resetUserTopicOverrides(actor: Actor, userId: string, projectId: string): Promise<number> {
  requireAdminActor(actor);
  const user = await requireUser(userId);
  const pid = id.parse(projectId);
  await requireProjectManager(actor, pid);
  return prisma.$transaction(async (tx) => {
    const rows = await tx.topicMember.findMany({ where: { userId: user.id, topic: { projectId: pid } }, select: { topicId: true }, orderBy: { topic: { name: "asc" } } });
    for (const r of rows) await removeTopicMember(actor, r.topicId, user.id, tx);
    return rows.length;
  }, { timeout: 30_000 });
}
