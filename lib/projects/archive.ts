/**
 * Projekte und einzelne Topics archivieren und wiederherstellen
 * (docs/komponenten/projekte-topics.md#archivieren). Notizen und Links
 * einzeln: lib/content/archive.ts.
 *
 * Ein archiviertes Projekt ist für ALLE schreibgeschützt — die Sperre selbst
 * entscheidet lib/access (Regel 7, `archiveCap`); hier wird nur der Zustand
 * gesetzt und geloggt. Dazu Hilfen für die Hintergrundarbeit, die für
 * archivierte Projekte ruht (Erinnerungen, Spiegel, Sicherung, KI, Abruf).
 */
import { Prisma } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { requireProjectArchiver, requireTopicArchiver, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { enqueue } from "@/lib/jobs/queue";
import { prisma, type Db } from "@/lib/prisma";

/**
 * Nach dem Wiederherstellen: Ist die Erstauswertung (lib/insights) von
 * Dateien und Links hier noch auf einem alten Regelstand, zieht der Worker
 * sie gedrosselt nach — der Lauf nach einem Update lässt Archiviertes aus.
 * Derselbe Lauf holt die Texterkennung für Scans ohne Ergebnis nach (Issue #148).
 * In der Transaktion des Wiederherstellens, deshalb ohne `dedupeKey`: Ein
 * zweiter Job fände nur nichts mehr zu tun.
 */
async function catchUpInsights(place: { projectId: string } | { topicId: string }, tx: Db): Promise<void> {
  await enqueue("insight.backfill", place, { maxAttempts: 3, db: tx });
}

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
    if (!archived) await catchUpInsights({ projectId }, tx);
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

// ---------------------------------------------------------------------------
// Einzelne Topics (Regel 7a)
// ---------------------------------------------------------------------------

/**
 * Topic archivieren (`true`) bzw. wiederherstellen (`false`). Nur, wer es
 * darf (`canArchiveTopic`: Verwalter des Topics über Web, nicht im
 * archivierten Projekt). Gleicher Zustand = nichts (kein Audit-Eintrag).
 * Der Suchindex bleibt unverändert — die Suche liest den Zustand am Topic.
 */
export async function setTopicArchived(actor: Actor, topicId: string, rawArchived: boolean, now = new Date()): Promise<{ changed: boolean }> {
  const { topic } = await requireTopicArchiver(actor, z.string().min(1).max(100).parse(topicId));
  const archived = z.boolean().parse(rawArchived);
  if ((topic.archivedAt !== null) === archived) return { changed: false };
  await prisma.$transaction(async (tx) => {
    await tx.topic.update({
      where: { id: topic.id },
      data: archived ? { archivedAt: now, archivedById: actor.userId } : { archivedAt: null, archivedById: null },
    });
    await audit(
      {
        actor,
        action: archived ? "topic.archive" : "topic.restore",
        entityType: "Topic",
        entityId: topic.id,
        projectId: topic.projectId,
        topicId: topic.id,
        details: { name: topic.name },
      },
      tx,
    );
    if (!archived) await catchUpInsights({ topicId: topic.id }, tx);
  });
  return { changed: true };
}

/**
 * Ist der Ort archiviert — Projekt oder Topic (Hintergrundjobs prüfen das
 * beim Start, statt nur `isProjectArchived`)? Unbekannt → false.
 */
export async function isPlaceArchived(place: { projectId: string; topicId?: string | null }, db: Db = prisma): Promise<boolean> {
  const [p, t] = await Promise.all([
    db.project.findUnique({ where: { id: place.projectId }, select: { archivedAt: true } }),
    place.topicId ? db.topic.findUnique({ where: { id: place.topicId }, select: { archivedAt: true } }) : null,
  ]);
  return p?.archivedAt != null || t?.archivedAt != null;
}

/** Ids aller archivierten Topics (für Filter in Listen und Jobs; wenige Zeilen). */
export async function archivedTopicIds(db: Db = prisma): Promise<string[]> {
  return (await db.topic.findMany({ where: { archivedAt: { not: null } }, select: { id: true } })).map((t) => t.id);
}

/** Wer wann das Topic archiviert hat — für den Hinweis im Topic. */
export async function topicArchiveInfo(topicId: string): Promise<{ at: Date; by: string | null } | null> {
  const t = await prisma.topic.findUnique({
    where: { id: topicId },
    select: { archivedAt: true, archivedBy: { select: { name: true, email: true } } },
  });
  if (!t?.archivedAt) return null;
  return { at: t.archivedAt, by: t.archivedBy ? (t.archivedBy.name ?? t.archivedBy.email) : null };
}

/**
 * Ruht die Hintergrundarbeit für diese Quelle? Ja, wenn ihr Projekt oder
 * Topic archiviert ist oder sie selbst (Notiz, Link — `archivedAt` aus
 * `SourceProvider.scope`). Für KI-Kurzfassungen, Vorschläge, Abruf.
 */
export async function isScopeArchived(scope: { projectId: string; topicId?: string | null; archivedAt?: Date | null }, db: Db = prisma): Promise<boolean> {
  return scope.archivedAt != null || (await isPlaceArchived(scope, db));
}

/**
 * SQL-Bedingung für Nachzieh-Läufe über die Tabellen der Quellen (Alias
 * `s`): Topic nicht archiviert und — bei Notizen und Links — die Quelle
 * selbst nicht. Archivierte Projekte lassen die Läufe schon über ihre
 * Zuweisungen aus.
 */
export function activeSourceSql(type: "NOTE" | "BOOKMARK" | "FILE" | "DIAGRAM" | "REPO", alias = "s"): Prisma.Sql {
  const topic = activeTopicSql(alias);
  return type === "NOTE" || type === "BOOKMARK" ? Prisma.sql`${topic} AND ${Prisma.raw(`"${alias}"`)}."archivedAt" IS NULL` : topic;
}

/** Nur der Ort: Topic der Zeile (Alias `alias`, fester Bezeichner im Code) nicht archiviert. */
export function activeTopicSql(alias = "s"): Prisma.Sql {
  const a = Prisma.raw(`"${alias}"`);
  return Prisma.sql`(${a}."topicId" IS NULL OR NOT EXISTS (SELECT 1 FROM "Topic" xt WHERE xt."id" = ${a}."topicId" AND xt."archivedAt" IS NOT NULL))`;
}
