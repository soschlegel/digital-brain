/**
 * Private Projekte: Privat-Schalter und die Aufsicht durch Admins.
 */
import { AccessDeniedError, ArchivedProjectError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { canDeletePrivateProjectAsAdmin, canOverseePrivateProjects, canSeeProject, canSetProjectPrivacy } from "./rules";
import type { Actor } from "./types";
import { buildContext, topicRolesIn } from "./context";
import { requireProjectView, type ProjectView } from "./views";

/**
 * Privat-Schalter eines Projekts: nur der Eigentümer über Web
 * (`canSetProjectPrivacy`). Unsichtbar → 404, sichtbar ohne Recht → 403.
 */
export async function requireProjectPrivacyOwner(actor: Actor, projectId: string): Promise<ProjectView> {
  const view = await requireProjectView(actor, projectId);
  if (view.archived && actor.kind === "session" && actor.userId === view.project.ownerId) throw new ArchivedProjectError();
  if (!canSetProjectPrivacy(actor, view.ctx)) throw new AccessDeniedError("Nur der Eigentümer kann ein Projekt privat schalten.");
  return view;
}

/** Was ein Admin von einem privaten Projekt erfährt — bewusst nicht mehr. */
export type HiddenPrivateProject = {
  id: string;
  name: string;
  owner: { name: string | null; email: string };
  createdAt: Date;
};

/**
 * Private Projekte, die der Admin NICHT ohnehin sehen darf (kein Eigentum,
 * keine Mitgliedschaft mit Leserecht) — nur Id, Name, Eigentümer und
 * Anlagedatum. Keine Beschreibung, kein Kurzname (keine Adresse), keine
 * Topics, keine Zähler, keine Mitglieder.
 */
export async function listHiddenPrivateProjects(actor: Actor): Promise<HiddenPrivateProject[]> {
  if (!canOverseePrivateProjects(actor)) throw new AccessDeniedError();
  const [rows, topicMembers] = await Promise.all([
    prisma.project.findMany({
      where: { isPrivate: true },
      orderBy: [{ name: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        name: true,
        ownerId: true,
        isPrivate: true,
        archivedAt: true,
        createdAt: true,
        owner: { select: { name: true, email: true } },
        topics: { select: { id: true, archivedAt: true } },
        members: { where: { userId: actor.userId }, select: { role: true } },
      },
    }),
    prisma.topicMember.findMany({ where: { userId: actor.userId, topic: { project: { isPrivate: true } } }, select: { topicId: true, role: true } }),
  ]);
  const topicRoles = new Map(topicMembers.map((m) => [m.topicId, m.role]));
  const out: HiddenPrivateProject[] = [];
  for (const r of rows) {
    const ctx = buildContext(r, r.members[0]?.role ?? null, topicRolesIn(r.topics, topicRoles));
    if (canSeeProject(actor, ctx)) continue;
    out.push({ id: r.id, name: r.name, owner: { name: r.owner.name, email: r.owner.email }, createdAt: r.createdAt });
  }
  return out;
}

/**
 * Löschen eines privaten Projekts durch einen Admin ohne Einblick
 * (`canDeletePrivateProjectAsAdmin`). Nicht private oder unbekannte Projekte:
 * NotFoundError — die gewöhnliche Löschung läuft über requireProjectManager.
 * Liefert nur, was die Bestätigung braucht.
 */
export async function requirePrivateProjectAdminDelete(actor: Actor, projectId: string): Promise<{ id: string; name: string; ownerId: string }> {
  if (!canOverseePrivateProjects(actor)) throw new AccessDeniedError();
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, ownerId: true, isPrivate: true } });
  if (!p || !canDeletePrivateProjectAsAdmin(actor, p)) throw new NotFoundError("Privates Projekt nicht gefunden.");
  return { id: p.id, name: p.name, ownerId: p.ownerId };
}
