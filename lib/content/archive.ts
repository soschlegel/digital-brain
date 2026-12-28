/**
 * Notizen und Links einzeln archivieren bzw. wiederherstellen (Regel 7b in
 * lib/access/rules.ts; Beschreibung docs/komponenten/projekte-topics.md,
 * Abschnitt „Archivieren“). Topics: lib/projects/archive.ts.
 *
 * - Recht: `requireEntryArchiver` (EDITOR am Ort, nicht in einem
 *   archivierten Projekt/Topic — das übergeordnete Archiv hat Vorrang).
 * - Ein Merkmal am Eintrag (`archivedAt`/`archivedById`), keine
 *   Inhaltsversion; `updatedAt` bleibt (Sortierung „zuletzt geändert“).
 * - Kein Neu-Einbetten: Die Suche liest den Zustand über die Quelle
 *   (lib/rag/search.ts), Listen filtern über `archivedAt`.
 * - Sammelaktion `archiveMany`: je Eintrag derselbe Einzel-Dienst (keine
 *   zweite Rechte-Logik), Ergebnis je Eintrag wie beim Sammel-Verschieben.
 */
import { randomUUID } from "node:crypto";

import { z } from "zod";

import { readableWhere, requireEntryArchiver, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { AppError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

import { rejectionOf, type MoveManyRejectCode } from "./move-many";

export const ARCHIVE_ENTRY_TYPES = ["note", "link"] as const;
export type ArchiveEntryType = (typeof ARCHIVE_ENTRY_TYPES)[number];

/** Höchstens so viele Einträge je Sammelaktion (wie beim Verschieben). */
export const ARCHIVE_MANY_MAX = 100;

const id = z.string().min(1).max(100);

async function loadEntry(type: ArchiveEntryType, entryId: string) {
  const select = { id: true, projectId: true, topicId: true, title: true, archivedAt: true, updatedAt: true } as const;
  const row = type === "note" ? await prisma.note.findUnique({ where: { id: entryId }, select }) : await prisma.bookmark.findUnique({ where: { id: entryId }, select });
  if (!row) throw new NotFoundError(type === "note" ? "Notiz nicht gefunden." : "Link nicht gefunden.");
  return row;
}

/**
 * Archiviert (`true`) bzw. stellt wieder her (`false`). Gleicher Zustand =
 * nichts (kein zweiter Audit-Eintrag). AuditLog `note.archive`/`note.restore`
 * bzw. `bookmark.archive`/`bookmark.restore`; ein `*.updated`-Ereignis mit
 * unveränderter Version lässt offene Listen und Seiten neu laden.
 */
export async function setEntryArchived(
  actor: Actor,
  type: ArchiveEntryType,
  entryId: string,
  rawArchived: boolean,
  opts: { now?: Date; bulkId?: string } = {},
): Promise<{ changed: boolean; title: string; topicId: string | null }> {
  const kind = z.enum(ARCHIVE_ENTRY_TYPES).parse(type);
  const archived = z.boolean().parse(rawArchived);
  const entry = await loadEntry(kind, id.parse(entryId));
  await requireEntryArchiver(actor, entry);
  if ((entry.archivedAt !== null) === archived) return { changed: false, title: entry.title, topicId: entry.topicId };
  const now = opts.now ?? new Date();
  // updatedAt bleibt: Archivieren ist keine inhaltliche Änderung (Sortierung „zuletzt geändert“).
  const data = archived
    ? { archivedAt: now, archivedById: actor.userId, updatedAt: entry.updatedAt }
    : { archivedAt: null, archivedById: null, updatedAt: entry.updatedAt };
  await prisma.$transaction(async (tx) => {
    let version = 0;
    if (kind === "note") version = (await tx.note.update({ where: { id: entry.id }, data, select: { version: true } })).version;
    else await tx.bookmark.update({ where: { id: entry.id }, data });
    await audit(
      {
        actor,
        action: `${kind === "note" ? "note" : "bookmark"}.${archived ? "archive" : "restore"}`,
        entityType: kind === "note" ? "Note" : "Bookmark",
        entityId: entry.id,
        projectId: entry.projectId,
        topicId: entry.topicId,
        details: { title: entry.title, ...(opts.bulkId ? { bulk: true, bulkId: opts.bulkId } : {}) },
      },
      tx,
    );
    if (kind === "note") {
      await publish("note.updated", { noteId: entry.id, projectId: entry.projectId, topicId: entry.topicId, version }, tx);
    } else {
      await publish("bookmark.updated", { bookmarkId: entry.id, projectId: entry.projectId, topicId: entry.topicId }, tx);
    }
  });
  return { changed: true, title: entry.title, topicId: entry.topicId };
}

export const archiveManyInput = z.object({
  items: z
    .array(z.object({ type: z.enum(ARCHIVE_ENTRY_TYPES), id }))
    .min(1, "Bitte mindestens einen Eintrag wählen.")
    .max(ARCHIVE_MANY_MAX, `Höchstens ${ARCHIVE_MANY_MAX} Einträge auf einmal.`),
  archived: z.boolean(),
});
export type ArchiveManyInput = z.input<typeof archiveManyInput>;

export type ArchiveManyEntry = {
  type: ArchiveEntryType;
  id: string;
  /** Titel — null, wenn der Eintrag nicht (mehr) sichtbar ist. */
  title: string | null;
  /** `done` = geändert, `same` = war schon so, `rejected` = nicht möglich. */
  status: "done" | "same" | "rejected";
  code?: MoveManyRejectCode;
  reason?: string;
};

export type ArchiveManyReport = {
  archived: boolean;
  bulkId: string;
  entries: ArchiveManyEntry[];
  counts: { done: number; same: number; rejected: number };
};

/** Gründe der Ablehnung — wie beim Verschieben, mit eigenem Wortlaut für „zu wenig Recht“. */
function archiveRejection(err: unknown): { code: MoveManyRejectCode; reason: string } {
  const r = rejectionOf(err);
  if (r.code === "FORBIDDEN") return { code: r.code, reason: "Hier darfst du nur lesen — archivieren darf, wer bearbeiten darf." };
  if (r.code === "ARCHIVED") return { code: r.code, reason: "Liegt in einem archivierten Projekt oder Topic — dort lässt sich einzeln nichts archivieren oder wiederherstellen." };
  return r;
}

/**
 * Mehrere Notizen und Links auf einmal archivieren bzw. wiederherstellen.
 * Je Eintrag `setEntryArchived` (prüft selbst); ein Fehlschlag bricht die
 * anderen nicht ab. Titel abgelehnter Einträge nur, wenn lesbar.
 */
export async function archiveMany(actor: Actor, raw: ArchiveManyInput): Promise<ArchiveManyReport> {
  const input = archiveManyInput.parse(raw);
  const bulkId = randomUUID();
  const seen = new Set<string>();
  const items = input.items.filter((i) => (seen.has(`${i.type}:${i.id}`) ? false : (seen.add(`${i.type}:${i.id}`), true)));
  const entries: ArchiveManyEntry[] = [];
  for (const item of items) {
    try {
      const r = await setEntryArchived(actor, item.type, item.id, input.archived, { bulkId });
      entries.push({ ...item, title: r.title, status: r.changed ? "done" : "same" });
    } catch (err) {
      if (!(err instanceof AppError) && !(err instanceof z.ZodError)) console.error("[archive-many]", err);
      entries.push({ ...item, title: null, status: "rejected", ...archiveRejection(err) });
    }
  }
  const rejected = entries.filter((e) => e.status === "rejected");
  if (rejected.length) {
    // Keine Auskunft über Unsichtbares: Titel nur über den Lesefilter.
    const readable = await readableWhere(actor);
    const ids = (t: ArchiveEntryType) => rejected.filter((e) => e.type === t).map((e) => e.id);
    const [notes, links] = await Promise.all([
      ids("note").length ? prisma.note.findMany({ where: { AND: [readable, { id: { in: ids("note") } }] }, select: { id: true, title: true } }) : [],
      ids("link").length ? prisma.bookmark.findMany({ where: { AND: [readable, { id: { in: ids("link") } }] }, select: { id: true, title: true } }) : [],
    ]);
    const titles = new Map([...notes.map((n) => [`note:${n.id}`, n.title] as const), ...links.map((l) => [`link:${l.id}`, l.title] as const)]);
    for (const e of rejected) e.title = titles.get(`${e.type}:${e.id}`) ?? null;
  }
  return {
    archived: input.archived,
    bulkId,
    entries,
    counts: {
      done: entries.filter((e) => e.status === "done").length,
      same: entries.filter((e) => e.status === "same").length,
      rejected: rejected.length,
    },
  };
}

/**
 * Wer wann den Eintrag archiviert hat — für den Hinweis auf der Detailseite.
 * Ohne Rechteprüfung: nur für Einträge aufrufen, die der Aufrufer schon lesen durfte.
 */
export async function entryArchiveInfo(type: ArchiveEntryType, entryId: string): Promise<{ at: Date; by: string | null } | null> {
  const select = { archivedAt: true, archivedBy: { select: { name: true, email: true } } } as const;
  const row = type === "note" ? await prisma.note.findUnique({ where: { id: entryId }, select }) : await prisma.bookmark.findUnique({ where: { id: entryId }, select });
  if (!row?.archivedAt) return null;
  return { at: row.archivedAt, by: row.archivedBy ? (row.archivedBy.name ?? row.archivedBy.email) : null };
}
