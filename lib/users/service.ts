/**
 * Instanzverwaltung (nur ADMIN über Web): Nutzer einladen, sperren,
 * entsperren, Rolle ändern, löschen (nur ohne Spuren). Einladen legt nur den User-Datensatz an — die
 * Anmeldung per GitHub/Google verknüpft sich dann über die E-Mail.
 */
import type { Prisma, UserRole, UserStatus } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { canAdministrate, canDeleteUser, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { emailSchema } from "@/lib/auth/invite";
import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";
import { EMPTY_FOOTPRINT, userDeletionCheck, type DeletionCheck, type UserFootprint } from "@/lib/users/deletion-rule";
import { endPublicSharesOfBlockedUser } from "@/lib/shares/service";

function requireAdminActor(actor: Actor) {
  if (!canAdministrate(actor)) throw new AccessDeniedError();
}

export const inviteInput = z.object({
  email: emailSchema,
  name: z.string().trim().max(120).optional(),
  role: z.enum(["ADMIN", "USER"]).default("USER"),
});

export async function inviteUser(actor: Actor, raw: z.input<typeof inviteInput>) {
  requireAdminActor(actor);
  const input = inviteInput.parse(raw);
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw new ConflictError("Diese E-Mail ist schon eingeladen.");
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: { email: input.email, name: input.name || null, role: input.role, status: "INVITED", invitedById: actor.userId },
    });
    await audit({ actor, action: "user.invite", entityType: "User", entityId: user.id, details: { email: user.email, role: user.role } }, tx);
    return user;
  });
}

/** Nutzerliste samt Antwort auf „löschbar?“ je Zeile. */
export async function listUsers(actor: Actor) {
  requireAdminActor(actor);
  const users = await prisma.user.findMany({
    orderBy: { email: "asc" },
    select: { id: true, email: true, name: true, role: true, status: true, lastLoginAt: true, createdAt: true, totpEnabledAt: true },
  });
  const footprints = await loadFootprints(
    prisma,
    users.map((u) => u.id),
  );
  const activeAdmins = users.filter((u) => u.role === "ADMIN" && u.status !== "BLOCKED").length;
  return users.map((u) => ({
    ...u,
    deletion: deletionCheckFor(actor, u, activeAdmins, footprints.get(u.id) ?? EMPTY_FOOTPRINT),
  }));
}

function deletionCheckFor(actor: Actor, user: { id: string; role: UserRole; status: UserStatus }, activeAdmins: number, footprint: UserFootprint): DeletionCheck {
  const isActiveAdmin = user.role === "ADMIN" && user.status !== "BLOCKED";
  return userDeletionCheck({ isSelf: actor.userId === user.id, isLastActiveAdmin: isActiveAdmin && activeAdmins <= 1, footprint });
}

/** „Löschbar?“ für einen Nutzer (Detailseite). */
export async function getUserDeletionCheck(actor: Actor, userId: string): Promise<DeletionCheck> {
  requireAdminActor(actor);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, status: true } });
  if (!user) throw new NotFoundError("Nutzer nicht gefunden.");
  const activeAdmins = await prisma.user.count({ where: { role: "ADMIN", status: { not: "BLOCKED" } } });
  const footprints = await loadFootprints(prisma, [user.id]);
  return deletionCheckFor(actor, user, activeAdmins, footprints.get(user.id) ?? EMPTY_FOOTPRINT);
}

/** Zählt nur Spuren, nie die Inhalte selbst — die Zahlen sieht nur der Admin. */
const FOOTPRINT_COUNT = {
  ownedProjects: true,
  notesCreated: true,
  notesUpdated: true,
  noteVersions: true,
  filesCreated: true,
  fileVersions: true,
  diagramsCreated: true,
  diagramVersions: true,
  reposCreated: true,
  bookmarksCreated: true,
  bookmarksUpdated: true,
  drops: true,
  calendarEntries: true,
  githubBackups: true,
  invited: true,
  auditLogs: true,
} satisfies Prisma.UserCountOutputTypeSelect;

/**
 * Spuren je Nutzer (siehe `deletion-rule.ts`). Zwei Verweise haben keinen
 * Fremdschlüssel und werden eigens gezählt: `LlmAssignment.updatedById` und
 * `Task.assigneeIds` (zugewiesene Aufgaben in Notizen anderer).
 */
async function loadFootprints(db: Db, userIds: string[]): Promise<Map<string, UserFootprint>> {
  const result = new Map<string, UserFootprint>();
  if (userIds.length === 0) return result;
  const [rows, llm, tasks] = await Promise.all([
    db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, _count: { select: FOOTPRINT_COUNT } } }),
    db.llmAssignment.groupBy({ by: ["updatedById"], where: { updatedById: { in: userIds } }, _count: { _all: true } }),
    db.task.findMany({ where: { assigneeIds: { hasSome: userIds } }, select: { assigneeIds: true } }),
  ]);
  for (const r of rows) {
    const c = r._count;
    result.set(r.id, {
      ownedProjects: c.ownedProjects,
      notes: c.notesCreated + c.notesUpdated,
      noteVersions: c.noteVersions,
      files: c.filesCreated,
      fileVersions: c.fileVersions,
      diagrams: c.diagramsCreated,
      diagramVersions: c.diagramVersions,
      repos: c.reposCreated,
      bookmarks: c.bookmarksCreated + c.bookmarksUpdated,
      drops: c.drops,
      calendarEntries: c.calendarEntries,
      githubBackups: c.githubBackups,
      llmAssignments: 0,
      assignedTasks: 0,
      invitedUsers: c.invited,
      auditLogs: c.auditLogs,
    });
  }
  for (const l of llm) {
    const fp = l.updatedById ? result.get(l.updatedById) : undefined;
    if (fp) fp.llmAssignments += l._count._all;
  }
  for (const t of tasks) {
    for (const id of new Set(t.assigneeIds)) {
      const fp = result.get(id);
      if (fp) fp.assignedTasks += 1;
    }
  }
  return result;
}

/**
 * Löscht einen Nutzer, der noch nichts hinterlassen hat (Regel in
 * `deletion-rule.ts`). Mitgelöscht werden per Fremdschlüssel (Cascade):
 * Konten, Sitzungen, Wiederherstellungscodes, Projekt- und
 * Topic-Mitgliedschaften, API-Keys samt Scopes, Push-Abos, Einstellungen
 * für Erinnerungen und Kalender.
 *
 * Die Prüfung läuft in derselben Transaktion wie das Löschen, nachdem die
 * Zeile des Nutzers mit `FOR UPDATE` gesperrt ist: Wer gleichzeitig etwas
 * mit Fremdschlüssel auf ihn anlegt, wartet auf diese Sperre und scheitert
 * danach — oder war vorher fertig und wird mitgezählt.
 */
export async function deleteUser(actor: Actor, userId: string) {
  requireAdminActor(actor);
  const id = z.string().min(1).max(64).parse(userId);
  if (!canDeleteUser(actor, id)) throw new ValidationError("Dich selbst kannst du nicht löschen.");
  await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${id} FOR UPDATE`;
    if (locked.length === 0) throw new NotFoundError("Nutzer nicht gefunden.");
    const user = await tx.user.findUniqueOrThrow({ where: { id }, select: { id: true, email: true, role: true, status: true } });
    const activeAdmins = await tx.user.count({ where: { role: "ADMIN", status: { not: "BLOCKED" } } });
    const footprint = (await loadFootprints(tx, [id])).get(id) ?? EMPTY_FOOTPRINT;
    const check = deletionCheckFor(actor, user, activeAdmins, footprint);
    if (!check.ok) throw new ConflictError(check.message);
    await tx.user.delete({ where: { id } });
    // entityId ist bewusst kein Fremdschlüssel: Der Eintrag überlebt den Nutzer.
    await audit({ actor, action: "user.delete", entityType: "User", entityId: id, details: { email: user.email, role: user.role, status: user.status } }, tx);
  });
}

/** Ein Nutzer für die Detailseite der Benutzerverwaltung. */
export async function getUser(actor: Actor, userId: string) {
  requireAdminActor(actor);
  // Id aus der Adresse: Unsinn ist schlicht „nicht gefunden“.
  const parsedId = z.string().min(1).max(64).safeParse(userId);
  if (!parsedId.success) throw new NotFoundError("Nutzer nicht gefunden.");
  const user = await prisma.user.findUnique({
    where: { id: parsedId.data },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
      totpEnabledAt: true,
      invitedBy: { select: { email: true } },
    },
  });
  if (!user) throw new NotFoundError("Nutzer nicht gefunden.");
  return user;
}

/** Verhindert, dass die Instanz ohne aktiven Admin bleibt. */
async function assertAnotherAdmin(userId: string) {
  const others = await prisma.user.count({ where: { role: "ADMIN", status: { not: "BLOCKED" }, id: { not: userId } } });
  if (others === 0) throw new ValidationError("Es muss mindestens ein aktiver Admin bleiben.");
}

export async function setUserRole(actor: Actor, userId: string, role: UserRole) {
  requireAdminActor(actor);
  const r = z.enum(["ADMIN", "USER"]).parse(role);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError("Nutzer nicht gefunden.");
  if (user.role === r) return;
  if (r === "USER") await assertAnotherAdmin(userId);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { role: r } });
    await audit({ actor, action: "user.role", entityType: "User", entityId: userId, details: { from: user.role, to: r } }, tx);
  });
}

/** Sperren beendet alle Sitzungen sofort, löscht die Push-Abos; API-Keys und Repo-Zugriffstokens greifen nicht mehr (actorFromApiKey, actorFromRepoToken). */
export async function setUserBlocked(actor: Actor, userId: string, blocked: boolean) {
  requireAdminActor(actor);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError("Nutzer nicht gefunden.");
  if (blocked && userId === actor.userId) throw new ValidationError("Du kannst dich nicht selbst sperren.");
  if (blocked && user.role === "ADMIN") await assertAnotherAdmin(userId);
  const status = blocked ? "BLOCKED" : user.lastLoginAt ? "ACTIVE" : "INVITED";
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { status } });
    if (blocked) await tx.session.deleteMany({ where: { userId } });
    // Gesperrte bekommen keine Erinnerungen mehr; nach dem Entsperren schaltet die Person Push neu ein.
    if (blocked) await tx.pushSubscription.deleteMany({ where: { userId } });
    // Öffentliche Links der Person erlöschen (Entsperren bringt sie nicht zurück; lib/shares).
    if (blocked) await endPublicSharesOfBlockedUser(tx, userId, actor);
    await audit({ actor, action: blocked ? "user.block" : "user.unblock", entityType: "User", entityId: userId }, tx);
  });
}
