/**
 * Projekte archivieren und wiederherstellen (docs/komponenten/projekte-topics.md#archivieren).
 *
 * Ein archiviertes Projekt ist für ALLE schreibgeschützt — die Sperre selbst
 * entscheidet lib/access (Regel 7, `archiveCap`); hier wird nur der Zustand
 * gesetzt und geloggt. Dazu Hilfen für die Hintergrundarbeit, die für
 * archivierte Projekte ruht (Erinnerungen, Spiegel, Sicherung, KI, Abruf).
 */
import { z } from "zod";

import { requireProjectArchiver, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { prisma, type Db } from "@/lib/prisma";

/**
 * Archivieren (`true`) bzw. wiederherstellen (`false`). Nur, wer es darf
 * (`canArchiveProject`: Verwaltende über Web, privat nur der Eigentümer).
 * Ist der Zustand schon so, ändert sich nichts (kein zweiter Audit-Eintrag).
 */
export async function setProjectArchived(actor: Actor, projectId: string, rawArchived: boolean, now = new Date()): Promise<{ changed: boolean }> {
  const view = await requireProjectArchiver(actor, projectId);
  const archived = z.boolean().parse(rawArchived);
  if (view.archived === archived) return { changed: false };
  await prisma.$transaction(async (tx) => {
    await tx.project.update({
      where: { id: projectId },
      data: archived ? { archivedAt: now, archivedById: actor.userId } : { archivedAt: null, archivedById: null },
    });
    await audit(
      {
        actor,
        action: archived ? "project.archive" : "project.restore",
        entityType: "Project",
        entityId: projectId,
        projectId,
        details: { name: view.project.name },
      },
      tx,
    );
  });
  return { changed: true };
}

/** Ist das Projekt archiviert? (Hintergrundjobs prüfen das beim Start.) Unbekannt → false. */
export async function isProjectArchived(projectId: string, db: Db = prisma): Promise<boolean> {
  const p = await db.project.findUnique({ where: { id: projectId }, select: { archivedAt: true } });
  return p?.archivedAt != null;
}

/** Ids aller archivierten Projekte (für Filter in Listen und Jobs; wenige Zeilen). */
export async function archivedProjectIds(db: Db = prisma): Promise<string[]> {
  return (await db.project.findMany({ where: { archivedAt: { not: null } }, select: { id: true } })).map((p) => p.id);
}

/** Wer wann archiviert hat — für den Hinweis im Projekt (Name oder E-Mail). */
export async function archiveInfo(projectId: string): Promise<{ at: Date; by: string | null } | null> {
  const p = await prisma.project.findUnique({
    where: { id: projectId },
    select: { archivedAt: true, archivedBy: { select: { name: true, email: true } } },
  });
  if (!p?.archivedAt) return null;
  return { at: p.archivedAt, by: p.archivedBy ? (p.archivedBy.name ?? p.archivedBy.email) : null };
}
