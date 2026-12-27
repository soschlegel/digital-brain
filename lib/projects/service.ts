/**
 * Projekte, Topics und Mitglieder. Jede Funktion prüft die Rechte über
 * lib/access und schreibt einen AuditLog-Eintrag. Wiederverwendbar für
 * Server Actions und (später) MCP.
 */
import { Prisma, type MemberRole } from "@/lib/generated/prisma/client";
import { z } from "zod";

import {
  canAdministrate,
  canCreateProject,
  requirePrivateProjectAdminDelete,
  requireProjectManager,
  requireProjectPrivacyOwner,
  requireTopicCreator,
  requireTopicManager,
  type Actor,
} from "@/lib/access";
import { audit } from "@/lib/audit";
import { normalizeEmail } from "@/lib/auth/invite";
import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { requestCleanup } from "@/lib/maintenance/cleanup";
import { prisma } from "@/lib/prisma";
import { leastUsedColor, projectColorField } from "@/lib/projects/colors";
import { projectIconField } from "@/lib/projects/icons";
import { auditPublicSharesOnDelete, endPublicSharesOnPrivacy } from "@/lib/shares/service";
import { SLUG_MAX, SLUG_PATTERN, uniqueSlug } from "@/lib/slug";

const slugField = z
  .string()
  .trim()
  .toLowerCase()
  .max(SLUG_MAX)
  .regex(SLUG_PATTERN, "Kurzname: nur a–z, 0–9 und Bindestriche.");

export const projectInput = z.object({
  name: z.string().trim().min(1, "Name fehlt.").max(120),
  description: z.string().trim().max(2000).default(""),
  /** Leer = aus dem Namen ableiten. */
  slug: slugField.optional(),
});
export type ProjectInput = z.input<typeof projectInput>;

export const topicInput = projectInput;
export type TopicInput = ProjectInput;

/**
 * Projekt bearbeiten: zusätzlich Farbe (nur Namen der Palette; fehlt =
 * unverändert, leer = Standard) und Symbol (nur Schlüssel der festen Liste;
 * fehlt = unverändert, leer/„keins“ = kein Symbol).
 */
export const updateProjectInput = projectInput.extend({ color: projectColorField.optional(), icon: projectIconField.optional() });
export type UpdateProjectInput = z.input<typeof updateProjectInput>;

/** Anlegen: zusätzlich „privat“ (Admins sehen dann keine Inhalte). */
export const createProjectInput = projectInput.extend({ isPrivate: z.boolean().default(false), color: projectColorField.optional() });
export type CreateProjectInput = z.input<typeof createProjectInput>;

export const PROJECT_MEMBER_ROLES = ["VIEWER", "EDITOR", "MANAGER"] as const satisfies readonly MemberRole[];
export const TOPIC_MEMBER_ROLES = ["NONE", "VIEWER", "EDITOR", "MANAGER"] as const satisfies readonly MemberRole[];

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

// ---------------------------------------------------------------------------
// Projekte
// ---------------------------------------------------------------------------

export async function createProject(actor: Actor, raw: CreateProjectInput) {
  if (!canCreateProject(actor)) throw new AccessDeniedError();
  const input = createProjectInput.parse(raw);
  const slug =
    input.slug ?? (await uniqueSlug(input.name, async (s) => (await prisma.project.count({ where: { slug: s } })) > 0));
  try {
    return await prisma.$transaction(async (tx) => {
      // Ohne Wahl: die in der Instanz seltenste Palettenfarbe — so unterscheiden sich Projekte von Anfang an.
      const color = input.color ?? leastUsedColor(new Map((await tx.project.groupBy({ by: ["color"], _count: { _all: true } })).map((g) => [g.color ?? "", g._count._all])));
      const project = await tx.project.create({
        data: { name: input.name, description: input.description, slug, ownerId: actor.userId, isPrivate: input.isPrivate, color },
      });
      await audit(
        {
          actor,
          action: "project.create",
          entityType: "Project",
          entityId: project.id,
          projectId: project.id,
          details: { name: project.name, slug, isPrivate: project.isPrivate },
        },
        tx,
      );
      return project;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("Dieser Kurzname ist schon vergeben.");
    throw err;
  }
}

export async function updateProject(actor: Actor, projectId: string, raw: UpdateProjectInput) {
  await requireProjectManager(actor, projectId);
  const input = updateProjectInput.parse(raw);
  try {
    return await prisma.$transaction(async (tx) => {
      const project = await tx.project.update({
        where: { id: projectId },
        data: {
          name: input.name,
          description: input.description,
          ...(input.slug ? { slug: input.slug } : {}),
          ...(input.color !== undefined ? { color: input.color } : {}),
          ...(input.icon !== undefined ? { icon: input.icon } : {}),
        },
      });
      await audit({ actor, action: "project.update", entityType: "Project", entityId: projectId, projectId, details: input }, tx);
      return project;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("Dieser Kurzname ist schon vergeben.");
    throw err;
  }
}

/** Löscht das Projekt samt allen Inhalten (Kaskade). Nur Projekt-Manager über Web. */
export async function deleteProject(actor: Actor, projectId: string) {
  // Löschen bleibt auch im archivierten Projekt möglich (Regel 7, `lifecycle`).
  const view = await requireProjectManager(actor, projectId, "lifecycle");
  await prisma.$transaction(async (tx) => {
    await tx.project.delete({ where: { id: projectId } });
    await audit(
      { actor, action: "project.delete", entityType: "Project", entityId: projectId, projectId, details: { name: view.project.name, slug: view.project.slug } },
      tx,
    );
  });
  // Die Kaskade entfernt nur Zeilen; Dateien, Repos und Indexreste räumt der Worker weg.
  await requestCleanup(`project.delete:${projectId}`);
}

/**
 * Projekt privat schalten bzw. wieder öffnen — nur der Eigentümer über Web.
 * Privat: Admins ohne Eigentum/Mitgliedschaft sehen nur noch, dass es das
 * Projekt gibt (Name, Eigentümer, Anlagedatum).
 */
export async function setProjectPrivacy(actor: Actor, projectId: string, rawIsPrivate: boolean): Promise<{ changed: boolean }> {
  const view = await requireProjectPrivacyOwner(actor, projectId);
  const isPrivate = z.boolean().parse(rawIsPrivate);
  if (view.project.isPrivate === isPrivate) return { changed: false };
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { isPrivate } });
    // Privat: öffentliche Links anderer als des Eigentümers erlöschen endgültig (lib/shares).
    if (isPrivate) await endPublicSharesOnPrivacy(tx, projectId, view.project.ownerId, actor);
    await audit(
      { actor, action: "project.privacy", entityType: "Project", entityId: projectId, projectId, details: { from: view.project.isPrivate, to: isPrivate } },
      tx,
    );
  });
  return { changed: true };
}

/** Bestätigung der Admin-Löschung: der exakt eingetippte Projektname. */
export const adminDeletePrivateInput = z.object({ confirmName: z.string().max(200) });

/**
 * Ein privates Projekt als Admin löschen, ohne Einblick in die Inhalte
 * (z. B. verwaistes Projekt, Speicherplatz). Verlangt serverseitig den exakt
 * eingetippten Projektnamen — der Admin sieht nur den Namen, ein Versehen
 * soll nicht reichen. Sonst wie deleteProject (Kaskade + Aufräumlauf).
 */
export async function deletePrivateProjectAsAdmin(actor: Actor, projectId: string, raw: z.input<typeof adminDeletePrivateInput>) {
  const project = await requirePrivateProjectAdminDelete(actor, projectId);
  const { confirmName } = adminDeletePrivateInput.parse(raw);
  if (confirmName.trim() !== project.name) throw new ValidationError("Der eingegebene Name stimmt nicht mit dem Projektnamen überein.");
  await prisma.$transaction(async (tx) => {
    await tx.project.delete({ where: { id: projectId } });
    await audit(
      {
        actor,
        action: "project.delete",
        entityType: "Project",
        entityId: projectId,
        projectId,
        // Kennzeichen: gelöscht von einem Admin, der die Inhalte nicht sehen konnte.
        details: { name: project.name, ownerId: project.ownerId, privateAdminDelete: true },
      },
      tx,
    );
  });
  await requestCleanup(`project.delete:${projectId}`);
}

// ---------------------------------------------------------------------------
// Topics
// ---------------------------------------------------------------------------

/**
 * Topic anlegen: Projekt-Manager über Web — oder ein API-Key mit eigenem
 * Schalter und Projekt-WRITE-Scope (MCP `create_topic`, enge Ausnahme von
 * Regel 5; Entscheidung in lib/access `canCreateTopic`).
 */
export async function createTopic(actor: Actor, projectId: string, raw: TopicInput) {
  await requireTopicCreator(actor, projectId);
  const input = topicInput.parse(raw);
  const slug =
    input.slug ??
    (await uniqueSlug(input.name, async (s) => (await prisma.topic.count({ where: { projectId, slug: s } })) > 0));
  try {
    return await prisma.$transaction(async (tx) => {
      const topic = await tx.topic.create({ data: { projectId, name: input.name, description: input.description, slug } });
      await audit(
        { actor, action: "topic.create", entityType: "Topic", entityId: topic.id, projectId, topicId: topic.id, details: { name: topic.name, slug } },
        tx,
      );
      return topic;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("Dieser Kurzname ist im Projekt schon vergeben.");
    throw err;
  }
}

export async function updateTopic(actor: Actor, topicId: string, raw: TopicInput) {
  const { topic } = await requireTopicManager(actor, topicId);
  const input = topicInput.parse(raw);
  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.topic.update({
        where: { id: topicId },
        data: { name: input.name, description: input.description, ...(input.slug ? { slug: input.slug } : {}) },
      });
      await audit(
        { actor, action: "topic.update", entityType: "Topic", entityId: topicId, projectId: topic.projectId, topicId, details: input },
        tx,
      );
      return updated;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new ConflictError("Dieser Kurzname ist im Projekt schon vergeben.");
    throw err;
  }
}

/** Topic löschen ist Projektverwaltung (Projekt-Manager). Inhalte des Topics fallen mit. */
export async function deleteTopic(actor: Actor, topicId: string) {
  const topic = await prisma.topic.findUnique({ where: { id: topicId } });
  if (!topic) throw new NotFoundError("Topic nicht gefunden.");
  await requireProjectManager(actor, topic.projectId);
  await prisma.$transaction(async (tx) => {
    await auditPublicSharesOnDelete(tx, "TOPIC", topicId, actor);
    await tx.topic.delete({ where: { id: topicId } });
    await audit(
      { actor, action: "topic.delete", entityType: "Topic", entityId: topicId, projectId: topic.projectId, topicId, details: { name: topic.name } },
      tx,
    );
  });
  await requestCleanup(`topic.delete:${topicId}`);
}

// ---------------------------------------------------------------------------
// Mitglieder
// ---------------------------------------------------------------------------

async function requireMemberCandidate(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, status: true } });
  if (!user) throw new NotFoundError("Nutzer nicht gefunden.");
  if (user.status === "BLOCKED") throw new ValidationError("Gesperrte Nutzer können nicht hinzugefügt werden.");
}

const projectRole = z.enum(PROJECT_MEMBER_ROLES);
const topicRole = z.enum(TOPIC_MEMBER_ROLES);

/** Fügt hinzu oder ändert die Rolle (upsert). */
export async function setProjectMember(actor: Actor, projectId: string, userId: string, role: MemberRole) {
  const view = await requireProjectManager(actor, projectId);
  const r = projectRole.parse(role);
  await requireMemberCandidate(userId);
  if (userId === view.project.ownerId) throw new ValidationError("Der Eigentümer hat immer alle Rechte.");
  await prisma.$transaction(async (tx) => {
    await tx.projectMember.upsert({
      where: { projectId_userId: { projectId, userId } },
      create: { projectId, userId, role: r },
      update: { role: r },
    });
    await audit({ actor, action: "member.set", entityType: "ProjectMember", entityId: userId, projectId, details: { role: r } }, tx);
  });
}

export async function removeProjectMember(actor: Actor, projectId: string, userId: string) {
  await requireProjectManager(actor, projectId);
  await prisma.$transaction(async (tx) => {
    await tx.projectMember.deleteMany({ where: { projectId, userId } });
    await audit({ actor, action: "member.remove", entityType: "ProjectMember", entityId: userId, projectId }, tx);
  });
}

export async function setTopicMember(actor: Actor, topicId: string, userId: string, role: MemberRole) {
  const { view, topic } = await requireTopicManager(actor, topicId);
  const r = topicRole.parse(role);
  await requireMemberCandidate(userId);
  if (userId === view.project.ownerId) throw new ValidationError("Der Eigentümer hat immer alle Rechte.");
  await prisma.$transaction(async (tx) => {
    await tx.topicMember.upsert({
      where: { topicId_userId: { topicId, userId } },
      create: { topicId, userId, role: r },
      update: { role: r },
    });
    await audit(
      { actor, action: "member.set", entityType: "TopicMember", entityId: userId, projectId: topic.projectId, topicId, details: { role: r } },
      tx,
    );
  });
}

/**
 * Topic-Rolle entfernen. Mit `tx` läuft das Löschen samt AuditLog in der
 * Transaktion des Aufrufers (z. B. mehrere Topics auf einmal, alles oder
 * nichts); die Rechteprüfung bleibt hier und gilt auch dann.
 */
export async function removeTopicMember(actor: Actor, topicId: string, userId: string, tx?: Prisma.TransactionClient) {
  const { topic } = await requireTopicManager(actor, topicId);
  const remove = async (db: Prisma.TransactionClient) => {
    await db.topicMember.deleteMany({ where: { topicId, userId } });
    await audit({ actor, action: "member.remove", entityType: "TopicMember", entityId: userId, projectId: topic.projectId, topicId }, db);
  };
  if (tx) await remove(tx);
  else await prisma.$transaction(remove);
}

/** Mitglieder eines Projekts (für die Verwaltungsseite; nur Manager). */
export async function listProjectMembers(actor: Actor, projectId: string) {
  // Ansehen bleibt im archivierten Projekt erlaubt (Regel 7).
  await requireProjectManager(actor, projectId, "view");
  return prisma.projectMember.findMany({
    where: { projectId },
    orderBy: { user: { email: "asc" } },
    select: { role: true, user: { select: { id: true, email: true, name: true, status: true } } },
  });
}

export async function listTopicMembers(actor: Actor, topicId: string) {
  await requireTopicManager(actor, topicId, "view");
  return prisma.topicMember.findMany({
    where: { topicId },
    orderBy: { user: { email: "asc" } },
    select: { role: true, user: { select: { id: true, email: true, name: true, status: true } } },
  });
}

/**
 * Meldung, wenn zu einer Adresse kein hinzufügbarer Nutzer gehört — gleich
 * für „gibt es nicht“ und „gesperrt“. Ob eine Adresse überhaupt eingeladen
 * ist, lässt sich nicht ganz verbergen: Ein Treffer erscheint sofort in der
 * Mitgliederliste. Dafür gibt es keine Liste mehr, nur exakte Treffer.
 */
export const MEMBER_EMAIL_NOT_FOUND = "Kein eingeladener Nutzer mit dieser E-Mail-Adresse. Neue Nutzer lädt ein Admin unter „Verwaltung → Benutzerverwaltung“ ein.";

/** Nutzer-Id zu einer E-Mail (exakt, ohne Groß-/Kleinschreibung), nur eingeladen/aktiv. */
async function memberIdByEmail(rawEmail: string): Promise<string> {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new ValidationError("Bitte eine gültige E-Mail-Adresse eingeben.");
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, status: true } });
  if (!user || user.status === "BLOCKED") throw new NotFoundError(MEMBER_EMAIL_NOT_FOUND);
  return user.id;
}

/**
 * Projektmitglied über die E-Mail-Adresse hinzufügen bzw. Rolle setzen
 * (Projekt-Manager). Erst das Recht, dann die Suche — wer nicht verwalten
 * darf, erfährt nichts über Adressen.
 */
export async function addProjectMemberByEmail(actor: Actor, projectId: string, email: string, role: MemberRole) {
  await requireProjectManager(actor, projectId);
  projectRole.parse(role);
  await setProjectMember(actor, projectId, await memberIdByEmail(email), role);
}

/** Topic-Mitglied über die E-Mail-Adresse (Topic-Manager). */
export async function addTopicMemberByEmail(actor: Actor, topicId: string, email: string, role: MemberRole) {
  await requireTopicManager(actor, topicId);
  topicRole.parse(role);
  await setTopicMember(actor, topicId, await memberIdByEmail(email), role);
}

/**
 * Auswahl für „Mitglied hinzufügen“: alle nicht gesperrten Nutzer der
 * Instanz — nur für Admins (sie verwalten die Nutzer ohnehin). Projekt- und
 * Topic-Manager geben die E-Mail-Adresse ein.
 */
export async function listMemberCandidates(actor: Actor) {
  if (!canAdministrate(actor)) throw new AccessDeniedError();
  return prisma.user.findMany({
    where: { status: { not: "BLOCKED" } },
    orderBy: { email: "asc" },
    select: { id: true, email: true, name: true },
  });
}
