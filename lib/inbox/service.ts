/**
 * Eingang durchsehen: „neu“ und „gesichtet“ an Einträgen im Eingang
 * (docs/komponenten/schnelleingang.md, Abschnitt „Eingang durchsehen“).
 *
 * Begriffe:
 * - **Eingang** ist ein Ort (Projekt direkt oder Topic), den mindestens eine
 *   nicht gesperrte Person als Schnelleingang eingestellt hat
 *   (`UserPreference.captureProjectId/captureTopicId`, lib/capture/settings).
 * - Ein Eintrag dort (Notiz, Link, Datei, Grafik) ist **neu**, solange
 *   `inboxReviewedAt` leer ist, sonst **gesichtet**. Der Vermerk gehört zum
 *   Eintrag, nicht zur Person: Wer dort arbeitet — die Person oder ihr
 *   Assistent —, sieht denselben Stand.
 * - **Einsortiert** ist ein Eintrag, der an einen anderen Ort verschoben
 *   wurde: Er liegt nicht mehr im Eingang, die Verschiebe-Dienste leeren den
 *   Vermerk (kommt er zurück, ist er wieder neu).
 * - Ist ein Ort kein Eingang (mehr), gibt es dort keinen Status — die Vermerke
 *   bleiben liegen und gelten wieder, sobald der Ort erneut Eingang wird.
 * - **Hilfsdateien** zählen nie: Anhänge in „Notizen-Anhänge“ und
 *   „E-Mail-Anhänge“ sowie Aufnahmen unter „Sprachnotizen“, auf die schon
 *   eine Notiz verweist (die Notiz ist der eigentliche Eintrag).
 *
 * Rechte ausschließlich über lib/access: Lesen VIEWER, Markieren EDITOR
 * (im Archiv gesperrt). Markieren ist keine Inhaltsänderung: keine Version,
 * `updatedAt` bleibt (Raw-SQL, Prisma setzte `@updatedAt` sonst neu),
 * AuditLog `inbox.reviewed`/`inbox.unreviewed`/`inbox.reviewAll`.
 */
import { z } from "zod";

import { requireContentRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { NOTE_ATTACHMENT_FOLDER } from "@/lib/content/names";
import { AccessDeniedError, ArchivedProjectError, NotFoundError, ValidationError } from "@/lib/errors";
import type { DiagramKind, Prisma } from "@/lib/generated/prisma/client";
import { MAIL_ATTACHMENT_FOLDER } from "@/lib/mail/text";
import { prisma, type Db } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";
import { tagsOfSources, type SourceTagView } from "@/lib/tags/service";

export const INBOX_TYPES = ["note", "link", "file", "diagram"] as const;
export type InboxType = (typeof INBOX_TYPES)[number];
export const INBOX_STATUSES = ["new", "reviewed"] as const;
export type InboxStatus = (typeof INBOX_STATUSES)[number];
export type InboxPlace = { projectId: string; topicId: string | null };

/** Höchstens so viele Einträge je Markier-Vorgang (Oberfläche und MCP). */
export const INBOX_MARK_MAX = 100;

/** Quellen mit Stichworten (Grafiken haben keine). */
const TAG_SOURCE = { note: "NOTE", link: "BOOKMARK", file: "FILE" } as const;
const ENTITY: Record<InboxType, string> = { note: "Note", link: "Bookmark", file: "FileEntry", diagram: "Diagram" };

const noCounts = (): Record<InboxType, number> => ({ note: 0, link: 0, file: 0, diagram: 0 });

/** Summe über alle Arten. */
export function inboxTotal(counts: Record<InboxType, number>): number {
  return INBOX_TYPES.reduce((n, t) => n + counts[t], 0);
}

/** Ordner, deren Dateien nur Beiwerk einer Notiz sind (samt Unterordnern). */
const ATTACHMENT_FOLDERS = [NOTE_ATTACHMENT_FOLDER, MAIL_ATTACHMENT_FOLDER] as const;

/**
 * Ordner der früheren Sprachnotizen (Aufnahme → Transkription → Notiz, bis
 * zum Live-Diktat im Dezember 2026). Neue Aufnahmen entstehen dort nicht
 * mehr; für den Bestand bleibt die Regel: Aufnahme mit Notiz = Hilfsdatei.
 */
const VOICE_FOLDER = "Sprachnotizen";

function inFolder(folder: string, base: string): boolean {
  return folder === base || folder.startsWith(`${base}/`);
}

function folderWhere(base: string): Prisma.FileEntryWhereInput[] {
  return [{ folder: base }, { folder: { startsWith: `${base}/` } }];
}

function samePlace(a: InboxPlace, b: InboxPlace): boolean {
  return a.projectId === b.projectId && (a.topicId ?? null) === (b.topicId ?? null);
}

// ---------------------------------------------------------------------------
// Welche Orte sind Eingang?
// ---------------------------------------------------------------------------

/**
 * Alle Eingang-Orte (optional nur eines oder mehrerer Projekte). Gesperrte Personen zählen
 * nicht. Ob die Person dort noch schreiben darf, prüft erst ihr eigener
 * Schnelleingang (lib/capture/settings) — der Status am Eintrag hängt nur
 * daran, dass jemand den Ort als Eingang führt.
 */
export async function inboxPlaces(opts: { projectId?: string | string[] } = {}, db: Db = prisma): Promise<InboxPlace[]> {
  const rows = await db.userPreference.findMany({
    where: { captureProjectId: Array.isArray(opts.projectId) ? { in: opts.projectId } : (opts.projectId ?? { not: null }), user: { status: { not: "BLOCKED" } } },
    select: { captureProjectId: true, captureTopicId: true },
    distinct: ["captureProjectId", "captureTopicId"],
  });
  return rows.flatMap((r) => (r.captureProjectId ? [{ projectId: r.captureProjectId, topicId: r.captureTopicId ?? null }] : []));
}

export async function isInboxPlace(place: InboxPlace, db: Db = prisma): Promise<boolean> {
  return (await inboxPlaces({ projectId: place.projectId }, db)).some((p) => samePlace(p, place));
}

// ---------------------------------------------------------------------------
// Abfragen
// ---------------------------------------------------------------------------

/** Sprachnotiz-Aufnahmen (unter den gegebenen Orten), auf die schon eine Notiz verweist. */
async function voiceFilesWithNote(places: InboxPlace[], db: Db = prisma): Promise<string[]> {
  if (places.length === 0) return [];
  const voice = await db.fileEntry.findMany({
    where: { OR: places.map((p) => ({ projectId: p.projectId, topicId: p.topicId })), AND: [{ OR: folderWhere(VOICE_FOLDER) }] },
    select: { id: true },
  });
  if (voice.length === 0) return [];
  const refs = await db.noteReference.findMany({
    where: { targetType: "FILE", targetId: { in: voice.map((v) => v.id) } },
    select: { targetId: true },
    distinct: ["targetId"],
  });
  return refs.map((r) => r.targetId);
}

function statusWhere(status: InboxStatus | "all"): { inboxReviewedAt?: null | { not: null } } {
  return status === "new" ? { inboxReviewedAt: null } : status === "reviewed" ? { inboxReviewedAt: { not: null } } : {};
}

/**
 * Bedingung „liegt an einem dieser Eingang-Orte, ist kein Hilfseintrag und
 * hat den Status“. Ohne Orte `null` (= nichts). Rechte prüft der Aufrufer
 * zusätzlich (Lesefilter der jeweiligen Liste).
 */
export async function inboxItemWhere(type: InboxType, places: InboxPlace[], status: InboxStatus | "all", db: Db = prisma): Promise<Record<string, unknown> | null> {
  if (places.length === 0) return null;
  const at = { OR: places.map((p) => ({ projectId: p.projectId, topicId: p.topicId })) };
  // Einzeln archivierte Notizen und Links (Regel 7b) liegen nicht mehr „im Eingang“.
  if (type === "note" || type === "link") return { AND: [at, statusWhere(status), { archivedAt: null }] };
  if (type === "diagram") return { AND: [at, statusWhere(status)] };
  const voice = await voiceFilesWithNote(places, db);
  return {
    AND: [at, statusWhere(status), { NOT: { OR: ATTACHMENT_FOLDERS.flatMap(folderWhere) } }, ...(voice.length ? [{ id: { notIn: voice } }] : [])],
  };
}

/**
 * Für Listen über Orte eines Projekts (Reiter und MCP `list_notes` & Co.):
 * Bedingung auf die Einträge mit diesem Status an den Eingang-Orten
 * darunter — als Bedingung statt als Id-Liste, damit Blättern und
 * Gesamtzahl auch bei vielen Einträgen stimmen. `null` ohne Filter; ein
 * leeres `in` = nichts passt.
 */
export async function inboxListWhere(
  type: InboxType,
  projectId: string,
  topicIds: ReadonlyArray<string | null>,
  status: InboxStatus | undefined,
): Promise<Record<string, unknown> | null> {
  if (!status) return null;
  const places = (await inboxPlaces({ projectId })).filter((p) => topicIds.includes(p.topicId));
  return (await inboxItemWhere(type, places, status)) ?? { id: { in: [] } };
}

/** Blockgröße für „alles bisherige als gesichtet markieren“. */
const IDS_SCAN_MAX = 5000;

async function findIds(type: InboxType, where: Record<string, unknown>, db: Db = prisma): Promise<string[]> {
  const args = { where, select: { id: true }, take: IDS_SCAN_MAX } as const;
  const rows =
    type === "note"
      ? await db.note.findMany(args as Prisma.NoteFindManyArgs)
      : type === "link"
        ? await db.bookmark.findMany(args as Prisma.BookmarkFindManyArgs)
        : type === "file"
          ? await db.fileEntry.findMany(args as Prisma.FileEntryFindManyArgs)
          : await db.diagram.findMany(args as Prisma.DiagramFindManyArgs);
  return rows.map((r) => r.id);
}

async function countWhere(type: InboxType, where: Record<string, unknown>, db: Db = prisma): Promise<number> {
  if (type === "note") return db.note.count({ where: where as Prisma.NoteWhereInput });
  if (type === "link") return db.bookmark.count({ where: where as Prisma.BookmarkWhereInput });
  if (type === "file") return db.fileEntry.count({ where: where as Prisma.FileEntryWhereInput });
  return db.diagram.count({ where: where as Prisma.DiagramWhereInput });
}

type StateRow = { id: string; projectId: string; topicId: string | null; inboxReviewedAt: Date | null; folder?: string };

async function stateRows(type: InboxType, ids: readonly string[], db: Db = prisma): Promise<StateRow[]> {
  const where = { id: { in: [...new Set(ids)] } };
  const select = { id: true, projectId: true, topicId: true, inboxReviewedAt: true } as const;
  // Archivierte Notizen und Links haben keinen Eingang-Status (wie inboxItemWhere).
  if (type === "note") return db.note.findMany({ where: { ...where, archivedAt: null }, select });
  if (type === "link") return db.bookmark.findMany({ where: { ...where, archivedAt: null }, select });
  if (type === "file") return db.fileEntry.findMany({ where, select: { ...select, folder: true } });
  return db.diagram.findMany({ where, select });
}

/**
 * Status je Id — nur für Einträge, die gerade in einem Eingang liegen und
 * keine Hilfsdateien sind; alle anderen fehlen in der Karte. Prüft keine
 * Rechte: nur für Einträge, die der Aufrufer schon lesen durfte.
 */
export async function inboxStatesOf(type: InboxType, ids: readonly string[], db: Db = prisma): Promise<Map<string, InboxStatus>> {
  const out = new Map<string, InboxStatus>();
  if (ids.length === 0) return out;
  const rows = await stateRows(type, ids, db);
  const projectIds = [...new Set(rows.map((r) => r.projectId))];
  const places = await inboxPlaces({ projectId: projectIds }, db);
  const inside = rows.filter((r) => places.some((p) => samePlace(p, r)));
  if (inside.length === 0) return out;
  let voice = new Set<string>();
  if (type === "file") {
    const candidates = inside.filter((r) => inFolder(r.folder ?? "", VOICE_FOLDER)).map((r) => r.id);
    if (candidates.length) {
      const refs = await db.noteReference.findMany({ where: { targetType: "FILE", targetId: { in: candidates } }, select: { targetId: true } });
      voice = new Set(refs.map((r) => r.targetId));
    }
  }
  for (const r of inside) {
    if (type === "file" && (ATTACHMENT_FOLDERS.some((f) => inFolder(r.folder ?? "", f)) || voice.has(r.id))) continue;
    out.set(r.id, r.inboxReviewedAt ? "reviewed" : "new");
  }
  return out;
}

/**
 * Für Listen und Detailseiten eines Orts: Ist er Eingang, und wie viele
 * Einträge je Art sind neu? Leserecht (VIEWER) über lib/access. `null` =
 * kein Eingang (dann zeigt die Oberfläche nichts davon).
 */
export async function inboxSummaryAt(actor: Actor, place: InboxPlace): Promise<{ newCounts: Record<InboxType, number> } | null> {
  await requireContentRole(actor, place, "VIEWER");
  if (!(await isInboxPlace(place))) return null;
  const counts = await Promise.all(
    INBOX_TYPES.map(async (type) => {
      const where = await inboxItemWhere(type, [place], "new");
      return where ? countWhere(type, where) : 0;
    }),
  );
  return { newCounts: { note: counts[0], link: counts[1], file: counts[2], diagram: counts[3] } };
}

// ---------------------------------------------------------------------------
// Der eigene Eingang (MCP list_inbox, Einstellungen)
// ---------------------------------------------------------------------------

export type MyInbox =
  | { state: "none" }
  | { state: "unavailable"; reason: string }
  | { state: "ok"; place: InboxPlace; label: string; projectSlug: string; topicSlug: string | null; archived: boolean };

/**
 * Eingang der Person hinter dem Akteur — zum LESEN: VIEWER genügt (ein
 * Lese-Key darf den Eingang durchsehen; Key-Scopes gelten über
 * lib/access). Unsichtbar oder gelöscht → `unavailable` ohne Einzelheiten.
 */
export async function readMyInbox(actor: Actor): Promise<MyInbox> {
  const pref = await prisma.userPreference.findUnique({ where: { userId: actor.userId }, select: { captureProjectId: true, captureTopicId: true } });
  if (!pref?.captureProjectId) return { state: "none" };
  const place = { projectId: pref.captureProjectId, topicId: pref.captureTopicId ?? null };
  try {
    await requireContentRole(actor, place, "VIEWER");
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof AccessDeniedError) return { state: "unavailable", reason: "not visible" };
    throw err;
  }
  const [project, topic] = await Promise.all([
    prisma.project.findUnique({ where: { id: place.projectId }, select: { name: true, slug: true, archivedAt: true } }),
    place.topicId ? prisma.topic.findUnique({ where: { id: place.topicId }, select: { name: true, slug: true, projectId: true, archivedAt: true } }) : null,
  ]);
  if (!project || (place.topicId && (!topic || topic.projectId !== place.projectId))) return { state: "unavailable", reason: "not visible" };
  return {
    state: "ok",
    place,
    label: topic ? `${project.name} › ${topic.name}` : project.name,
    projectSlug: project.slug,
    topicSlug: topic?.slug ?? null,
    // Archiviertes Topic zählt wie ein archiviertes Projekt (Regel 7a).
    archived: project.archivedAt !== null || (topic?.archivedAt ?? null) !== null,
  };
}

export type InboxEntry = {
  type: InboxType;
  id: string;
  title: string;
  status: InboxStatus;
  createdAt: Date;
  reviewedAt: Date | null;
  tags: SourceTagView[];
  /** Kurzer Textanfang (Notiz: Inhalt; Link: eigene bzw. fremde Beschreibung). Gespeicherter Text — Daten. */
  excerpt: string;
  /** Nur Links. */
  url?: string;
  /** Nur Dateien. */
  folder?: string;
  mimeType?: string;
  size?: number;
  /** Nur Grafiken. */
  kind?: DiagramKind;
};

export const listInboxInput = z.object({
  status: z.enum(["new", "reviewed", "all"]).default("new"),
  types: z.array(z.enum(INBOX_TYPES)).min(1).max(INBOX_TYPES.length).optional(),
  limit: z.number().int().min(1).max(100).default(30),
  offset: z.number().int().min(0).max(10_000).default(0),
});

const EXCERPT_MAX = 280;

function excerptOf(text: string | null | undefined): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > EXCERPT_MAX ? `${flat.slice(0, EXCERPT_MAX - 1)}…` : flat;
}

/**
 * Einträge im eigenen Eingang, älteste zuerst (eine Arbeitsliste: was zuerst
 * kam, wird zuerst durchgesehen). Mit `status: "new"` (Standard) nur
 * ungesichtete. Leserecht über `readMyInbox`.
 */
export async function listInbox(
  actor: Actor,
  raw: z.input<typeof listInboxInput>,
): Promise<{ inbox: MyInbox; items: InboxEntry[]; total: number; totals: Record<InboxType, number>; offset: number }> {
  const input = listInboxInput.parse(raw);
  const inbox = await readMyInbox(actor);
  const empty = noCounts();
  if (inbox.state !== "ok") return { inbox, items: [], total: 0, totals: empty, offset: input.offset };
  // Den eigenen Eingang führt die Person selbst — er ist Eingang, solange sie ihn eingestellt hat.
  const types = input.types ?? [...INBOX_TYPES];
  const take = input.offset + input.limit;
  const order = [{ createdAt: "asc" as const }, { id: "asc" as const }];
  const totals = { ...empty };
  const pool: InboxEntry[] = [];
  for (const type of types) {
    const where = await inboxItemWhere(type, [inbox.place], input.status);
    if (!where) continue;
    totals[type] = await countWhere(type, where);
    if (totals[type] === 0) continue;
    if (type === "note") {
      const rows = await prisma.note.findMany({
        where: where as Prisma.NoteWhereInput,
        orderBy: order,
        take,
        select: { id: true, title: true, content: true, createdAt: true, inboxReviewedAt: true },
      });
      for (const r of rows) pool.push({ type, id: r.id, title: r.title, status: r.inboxReviewedAt ? "reviewed" : "new", createdAt: r.createdAt, reviewedAt: r.inboxReviewedAt, tags: [], excerpt: excerptOf(r.content) });
    } else if (type === "link") {
      const rows = await prisma.bookmark.findMany({
        where: where as Prisma.BookmarkWhereInput,
        orderBy: order,
        take,
        select: { id: true, title: true, url: true, description: true, contentDescription: true, createdAt: true, inboxReviewedAt: true },
      });
      for (const r of rows) {
        pool.push({
          type,
          id: r.id,
          title: r.title,
          status: r.inboxReviewedAt ? "reviewed" : "new",
          createdAt: r.createdAt,
          reviewedAt: r.inboxReviewedAt,
          tags: [],
          excerpt: excerptOf(r.description || r.contentDescription),
          url: r.url,
        });
      }
    } else if (type === "file") {
      const rows = await prisma.fileEntry.findMany({
        where: where as Prisma.FileEntryWhereInput,
        orderBy: order,
        take,
        select: { id: true, name: true, folder: true, mimeType: true, size: true, createdAt: true, inboxReviewedAt: true },
      });
      for (const r of rows) {
        pool.push({
          type,
          id: r.id,
          title: r.name,
          status: r.inboxReviewedAt ? "reviewed" : "new",
          createdAt: r.createdAt,
          reviewedAt: r.inboxReviewedAt,
          tags: [],
          excerpt: "",
          folder: r.folder,
          mimeType: r.mimeType,
          size: r.size,
        });
      }
    } else {
      const rows = await prisma.diagram.findMany({
        where: where as Prisma.DiagramWhereInput,
        orderBy: order,
        take,
        select: { id: true, title: true, kind: true, createdAt: true, inboxReviewedAt: true },
      });
      for (const r of rows) pool.push({ type, id: r.id, title: r.title, status: r.inboxReviewedAt ? "reviewed" : "new", createdAt: r.createdAt, reviewedAt: r.inboxReviewedAt, tags: [], excerpt: "", kind: r.kind });
    }
  }
  pool.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const items = pool.slice(input.offset, take);
  for (const type of ["note", "link", "file"] as const) {
    const ids = items.filter((i) => i.type === type).map((i) => i.id);
    if (ids.length === 0) continue;
    const tags = await tagsOfSources(TAG_SOURCE[type], ids);
    for (const i of items) if (i.type === type) i.tags = tags.get(i.id) ?? [];
  }
  return { inbox, items, total: inboxTotal(totals), totals, offset: input.offset };
}

// ---------------------------------------------------------------------------
// Markieren
// ---------------------------------------------------------------------------

export const inboxItemRef = z.object({ type: z.enum(INBOX_TYPES), id: z.string().min(1).max(100) });
export type InboxItemRef = z.infer<typeof inboxItemRef>;

export const markInboxInput = z.object({
  items: z.array(inboxItemRef).min(1, "Bitte mindestens einen Eintrag wählen.").max(INBOX_MARK_MAX, `Höchstens ${INBOX_MARK_MAX} Einträge auf einmal.`),
  reviewed: z.boolean(),
});

export type InboxRejectCode = "NOT_FOUND" | "FORBIDDEN" | "ARCHIVED" | "NOT_IN_INBOX";
export type MarkInboxReport = {
  changed: InboxItemRef[];
  unchanged: InboxItemRef[];
  /** Ohne Titel: Für Fremdes verrät die Antwort nichts außer der eigenen Id. */
  rejected: Array<InboxItemRef & { code: InboxRejectCode; reason: string }>;
};

function rejection(err: unknown): { code: InboxRejectCode; reason: string } | null {
  if (err instanceof ArchivedProjectError) {
    return { code: "ARCHIVED", reason: err.scope === "topic" ? "Liegt in einem archivierten Topic — dort lässt sich nichts ändern." : "Liegt in einem archivierten Projekt — dort lässt sich nichts ändern." };
  }
  if (err instanceof AccessDeniedError) return { code: "FORBIDDEN", reason: "Hier darfst du nur lesen." };
  if (err instanceof NotFoundError) return { code: "NOT_FOUND", reason: "Nicht gefunden — gelöscht oder für dich nicht sichtbar." };
  return null;
}

type MarkRow = StateRow & { title: string; version: number };

async function markRow(type: InboxType, id: string): Promise<MarkRow | null> {
  const select = { id: true, projectId: true, topicId: true, inboxReviewedAt: true, version: true } as const;
  if (type === "note") return prisma.note.findUnique({ where: { id }, select: { ...select, title: true } });
  if (type === "link") return prisma.bookmark.findUnique({ where: { id }, select: { ...select, title: true } });
  if (type === "diagram") return prisma.diagram.findUnique({ where: { id }, select: { ...select, title: true } });
  const f = await prisma.fileEntry.findUnique({ where: { id }, select: { ...select, name: true, folder: true } });
  return f ? { ...f, title: f.name } : null;
}

/**
 * Setzt bzw. leert den Vermerk per Raw-SQL — ohne `updatedAt` (Prisma
 * schriebe `@updatedAt` neu, die Sortierung „zuletzt geändert“ spränge).
 * Nur, wenn der Zustand noch der erwartete ist (gleichzeitiges Markieren
 * zählt einmal).
 */
async function writeMark(db: Db, type: InboxType, ids: readonly string[], reviewed: boolean, userId: string, at: Date): Promise<number> {
  if (ids.length === 0) return 0;
  const list = [...ids];
  if (type === "note") {
    return reviewed
      ? db.$executeRaw`UPDATE "Note" SET "inboxReviewedAt" = ${at}, "inboxReviewedById" = ${userId} WHERE "id" = ANY(${list}) AND "inboxReviewedAt" IS NULL`
      : db.$executeRaw`UPDATE "Note" SET "inboxReviewedAt" = NULL, "inboxReviewedById" = NULL WHERE "id" = ANY(${list}) AND "inboxReviewedAt" IS NOT NULL`;
  }
  if (type === "link") {
    return reviewed
      ? db.$executeRaw`UPDATE "Bookmark" SET "inboxReviewedAt" = ${at}, "inboxReviewedById" = ${userId} WHERE "id" = ANY(${list}) AND "inboxReviewedAt" IS NULL`
      : db.$executeRaw`UPDATE "Bookmark" SET "inboxReviewedAt" = NULL, "inboxReviewedById" = NULL WHERE "id" = ANY(${list}) AND "inboxReviewedAt" IS NOT NULL`;
  }
  if (type === "diagram") {
    return reviewed
      ? db.$executeRaw`UPDATE "Diagram" SET "inboxReviewedAt" = ${at}, "inboxReviewedById" = ${userId} WHERE "id" = ANY(${list}) AND "inboxReviewedAt" IS NULL`
      : db.$executeRaw`UPDATE "Diagram" SET "inboxReviewedAt" = NULL, "inboxReviewedById" = NULL WHERE "id" = ANY(${list}) AND "inboxReviewedAt" IS NOT NULL`;
  }
  return reviewed
    ? db.$executeRaw`UPDATE "FileEntry" SET "inboxReviewedAt" = ${at}, "inboxReviewedById" = ${userId} WHERE "id" = ANY(${list}) AND "inboxReviewedAt" IS NULL`
    : db.$executeRaw`UPDATE "FileEntry" SET "inboxReviewedAt" = NULL, "inboxReviewedById" = NULL WHERE "id" = ANY(${list}) AND "inboxReviewedAt" IS NOT NULL`;
}

async function publishChange(db: Db, type: InboxType, r: MarkRow): Promise<void> {
  // Gleiche Version: offene Listen laden neu, der Editor ignoriert gleiche Versionen (wie Stichworte, Checkliste).
  if (type === "note") await publish("note.updated", { noteId: r.id, projectId: r.projectId, topicId: r.topicId, version: r.version }, db);
  else if (type === "link") await publish("bookmark.updated", { bookmarkId: r.id, projectId: r.projectId, topicId: r.topicId }, db);
  else if (type === "diagram") await publish("diagram.updated", { diagramId: r.id, projectId: r.projectId, topicId: r.topicId, version: r.version }, db);
  else await publish("file.updated", { fileId: r.id, projectId: r.projectId, topicId: r.topicId, version: r.version }, db);
}

/**
 * Einträge als gesichtet markieren (`reviewed: true`) bzw. wieder als neu.
 * Je Eintrag: EDITOR am Ort (lib/access; Archiv gesperrt), der Eintrag muss
 * gerade im Eingang liegen und keine Hilfsdatei sein. Ein Fehlschlag hält
 * die anderen nicht auf; jede Änderung mit eigenem Audit-Eintrag.
 */
export async function markInbox(actor: Actor, raw: z.input<typeof markInboxInput>, now = new Date()): Promise<MarkInboxReport> {
  const input = markInboxInput.parse(raw);
  const report: MarkInboxReport = { changed: [], unchanged: [], rejected: [] };
  const seen = new Set<string>();
  for (const ref of input.items) {
    const k = `${ref.type}:${ref.id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const row = await markRow(ref.type, ref.id);
    try {
      if (!row) throw new NotFoundError();
      await requireContentRole(actor, row, "EDITOR");
    } catch (err) {
      const r = rejection(err);
      if (!r) throw err;
      report.rejected.push({ ...ref, ...r });
      continue;
    }
    const state = (await inboxStatesOf(ref.type, [row.id])).get(row.id);
    if (!state) {
      report.rejected.push({ ...ref, code: "NOT_IN_INBOX", reason: "Liegt nicht in einem Eingang (oder ist ein Anhang bzw. eine Aufnahme mit Notiz)." });
      continue;
    }
    if ((state === "reviewed") === input.reviewed) {
      report.unchanged.push(ref);
      continue;
    }
    const changed = await prisma.$transaction(async (tx) => {
      const n = await writeMark(tx, ref.type, [row.id], input.reviewed, actor.userId, now);
      if (n === 0) return false;
      await audit(
        {
          actor,
          action: input.reviewed ? "inbox.reviewed" : "inbox.unreviewed",
          entityType: ENTITY[ref.type],
          entityId: row.id,
          projectId: row.projectId,
          topicId: row.topicId,
          details: { title: row.title, ...(input.items.length > 1 ? { bulk: true } : {}) },
        },
        tx,
      );
      await publishChange(tx, ref.type, row);
      return true;
    });
    (changed ? report.changed : report.unchanged).push(ref);
  }
  return report;
}

/** Ein Eintrag (Detailseite): wie `markInbox`, wirft aber den Grund statt eines Berichts. */
export async function markInboxOne(actor: Actor, type: InboxType, id: string, reviewed: boolean): Promise<boolean> {
  const row = await markRow(inboxItemRef.parse({ type, id }).type, id);
  if (!row) throw new NotFoundError();
  await requireContentRole(actor, row, "EDITOR");
  const r = await markInbox(actor, { items: [{ type, id }], reviewed });
  if (r.rejected.length) throw new ValidationError(r.rejected[0].reason);
  return r.changed.length > 0;
}

/**
 * „Alles bisherige als gesichtet markieren“: alle neuen Einträge im EIGENEN
 * Eingang, die vor `before` angelegt wurden (Standard: jetzt). EDITOR am
 * Eingang (lib/access, Archiv gesperrt). Ein Audit-Eintrag mit den Zahlen.
 * Keine Echtzeit-Ereignisse je Eintrag (bei Tausenden zu viele) — die
 * auslösende Seite lädt neu.
 */
export async function markAllInboxReviewed(actor: Actor, before: Date = new Date(), now = new Date()): Promise<{ counts: Record<InboxType, number>; label: string }> {
  const inbox = await readMyInbox(actor);
  if (inbox.state === "none") throw new ValidationError("Kein Eingang eingestellt (Einstellungen → Schnelleingang).");
  if (inbox.state !== "ok") throw new NotFoundError();
  await requireContentRole(actor, inbox.place, "EDITOR");
  const counts = noCounts();
  for (const type of INBOX_TYPES) {
    const where = await inboxItemWhere(type, [inbox.place], "new");
    if (!where) continue;
    const scoped = { AND: [where, { createdAt: { lt: before } }] };
    // Blockweise: Id-Listen bleiben klein, jede Runde ist für sich atomar.
    for (;;) {
      const ids = await findIds(type, scoped);
      if (ids.length === 0) break;
      counts[type] += await writeMark(prisma, type, ids, true, actor.userId, now);
      if (ids.length < IDS_SCAN_MAX) break;
    }
  }
  await audit({
    actor,
    action: "inbox.reviewAll",
    entityType: inbox.place.topicId ? "Topic" : "Project",
    entityId: inbox.place.topicId ?? inbox.place.projectId,
    projectId: inbox.place.projectId,
    topicId: inbox.place.topicId,
    details: { before: before.toISOString(), notes: counts.note, links: counts.link, files: counts.file, diagrams: counts.diagram },
  });
  return { counts, label: inbox.label };
}
