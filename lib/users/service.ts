/**
 * Instanzverwaltung (nur ADMIN über Web): Nutzer einladen, sperren,
 * entsperren, Rolle ändern. Einladen legt nur den User-Datensatz an — die
 * Anmeldung per GitHub/Google verknüpft sich dann über die E-Mail.
 */
import type { UserRole } from "@prisma/client";
import { z } from "zod";

import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { emailSchema } from "@/lib/auth/invite";
import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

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

export async function listUsers(actor: Actor) {
  requireAdminActor(actor);
  return prisma.user.findMany({
    orderBy: { email: "asc" },
    select: { id: true, email: true, name: true, role: true, status: true, lastLoginAt: true, createdAt: true, totpEnabledAt: true },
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

/** Sperren beendet alle Sitzungen sofort, löscht die Push-Abos; API-Keys greifen nicht mehr (actorFromApiKey). */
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
    await audit({ actor, action: blocked ? "user.block" : "user.unblock", entityType: "User", entityId: userId }, tx);
  });
}
