/**
 * Persönliche Wiedervorlage „Später wieder zeigen“ an Notizen, Links und Dateien
 * (docs/komponenten/wiedervorlage.md).
 *
 * Eine Wiedervorlage gehört EINER Person (Zeile je Person und Quelle). Sie
 * ist keine Aufgabe und kein Termin: kein Zähler, nie überfällig, nicht im
 * Kalender. Ab dem Tag steht die Quelle auf der Übersicht unter „Wieder da“,
 * bis die Person „Gesehen“ wählt (Zeile gelöscht) oder „Später“ (neuer Tag).
 *
 * Rechte (alles über lib/access): Setzen, Ändern, Entfernen und Lesen
 * verlangen nur LESERECHT an der Quelle — auch im archivierten Projekt (es
 * ändert nichts am Ort, nur einen eigenen Merker). Listen filtern die Quellen
 * bei JEDEM Lesen mit `readableWhere`: Verliert jemand das Leserecht oder
 * landet die Quelle an einem Ort ohne Leserecht, erscheint die Wiedervorlage
 * nicht mehr (kein Titel sickert durch); bekommt er es zurück, ist sie wieder
 * da. Die Zeile trägt deshalb keinen Ort, und Verschieben braucht nichts.
 */
import { z } from "zod";

import { readableWhere, requireContentRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { bookmarkHref, fileHref, noteHref, type ContentPlace } from "@/lib/content/links";
import { formatIsoDate, parseIsoDate, zonedDate, DEFAULT_TIME_ZONE, type LocalDate } from "@/lib/dates/zone";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";

import {
  checkRange,
  choiceDate,
  columnOfLocalDate,
  formatResurfaceDate,
  localDateOfColumn,
  parseResurfaceInput,
  RESURFACE_CHOICE_KEYS,
  RESURFACE_INPUT_MAX,
  type ResurfaceChoice,
} from "./when";

/** Quellarten mit Wiedervorlage (Aufräumen: RESURFACE_TYPES in lib/maintenance/cleanup.ts). */
export const RESURFACE_SOURCE_TYPES = ["NOTE", "BOOKMARK", "FILE"] as const;
export type ResurfaceSourceType = (typeof RESURFACE_SOURCE_TYPES)[number];

/** Obergrenze je Person beim Laden einer Liste (Schutz, keine fachliche Grenze). */
const LIST_MAX = 1000;

const typeSchema = z.enum(RESURFACE_SOURCE_TYPES);
const idSchema = z.string().min(1).max(100);

/** Wann: genau eines von Schnellwahl, freiem Text oder ISO-Datum. */
export const resurfaceWhenInput = z.union([
  z.object({ choice: z.enum(RESURFACE_CHOICE_KEYS) }),
  z.object({ text: z.string().max(RESURFACE_INPUT_MAX + 20) }),
  z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Datum als JJJJ-MM-TT.") }),
]);
export type ResurfaceWhen = z.infer<typeof resurfaceWhenInput>;

const setInput = z.object({
  type: typeSchema,
  id: idSchema,
  when: resurfaceWhenInput,
  /** Fehlt = unverändert (neu: aus). */
  notify: z.boolean().optional(),
});
export type SetResurfaceInput = z.input<typeof setInput>;

export type ResurfaceView = {
  showFrom: LocalDate;
  /** „2027-02-01“ */
  iso: string;
  /** „1.2.2027“ */
  label: string;
  notify: boolean;
  /** Tag erreicht: steht unter „Wieder da“. */
  due: boolean;
};

function todayOf(now: Date): LocalDate {
  return zonedDate(now, DEFAULT_TIME_ZONE);
}

function viewOf(row: { showFrom: Date; notify: boolean }, today: LocalDate): ResurfaceView {
  const showFrom = localDateOfColumn(row.showFrom);
  const iso = formatIsoDate(showFrom);
  return { showFrom, iso, label: formatResurfaceDate(showFrom), notify: row.notify, due: iso <= formatIsoDate(today) };
}

type SourceRef = { id: string; title: string; projectId: string; topicId: string | null };

async function loadSource(type: ResurfaceSourceType, id: string): Promise<SourceRef | null> {
  if (type === "NOTE") return prisma.note.findUnique({ where: { id }, select: { id: true, title: true, projectId: true, topicId: true } });
  if (type === "FILE") {
    const f = await prisma.fileEntry.findUnique({ where: { id }, select: { id: true, name: true, projectId: true, topicId: true } });
    return f ? { id: f.id, title: f.name, projectId: f.projectId, topicId: f.topicId } : null;
  }
  const b = await prisma.bookmark.findUnique({ where: { id }, select: { id: true, title: true, url: true, projectId: true, topicId: true } });
  return b ? { id: b.id, title: b.title || b.url, projectId: b.projectId, topicId: b.topicId } : null;
}

/** Quelle laden und LESERECHT prüfen (unbekannt/unsichtbar → NotFoundError). */
async function requireReadableSource(actor: Actor, rawType: string, rawId: string): Promise<{ type: ResurfaceSourceType; source: SourceRef }> {
  const type = typeSchema.parse(rawType);
  const source = await loadSource(type, idSchema.parse(rawId));
  if (!source) throw new NotFoundError();
  // Nur Lesen: ein eigener Merker ändert nichts am Ort (deshalb auch im Archiv).
  await requireContentRole(actor, { projectId: source.projectId, topicId: source.topicId }, "VIEWER");
  return { type, source };
}

/** Wann → Kalendertag; ungültig → ValidationError mit verständlicher Meldung. */
export function resolveWhen(when: ResurfaceWhen, now: Date): LocalDate {
  const today = todayOf(now);
  if ("choice" in when) return choiceDate(when.choice as ResurfaceChoice, today);
  if ("date" in when) {
    const d = parseIsoDate(when.date);
    if (!d) throw new ValidationError("Ungültiges Datum.");
    const r = checkRange(d, today);
    if (!r.ok) throw new ValidationError(r.error);
    return r.date;
  }
  const r = parseResurfaceInput(when.text, now);
  if (!r.ok) throw new ValidationError(r.error);
  return r.date;
}

/** Wie die übrigen Audit-Einträge der jeweiligen Quelle. */
const AUDIT_ENTITY = { NOTE: "Note", BOOKMARK: "Bookmark", FILE: "FileEntry" } as const satisfies Record<ResurfaceSourceType, string>;

function auditBase(type: ResurfaceSourceType, s: SourceRef) {
  return { entityType: AUDIT_ENTITY[type], entityId: s.id, projectId: s.projectId, topicId: s.topicId };
}

// ---------------------------------------------------------------------------
// Eine Quelle
// ---------------------------------------------------------------------------

/** Eigene Wiedervorlage an einer Quelle (Leserecht über lib/access) oder null. */
export async function getMyResurface(actor: Actor, type: string, id: string, now = new Date()): Promise<ResurfaceView | null> {
  const { type: t, source } = await requireReadableSource(actor, type, id);
  const row = await prisma.resurface.findUnique({
    where: { userId_sourceType_sourceId: { userId: actor.userId, sourceType: t, sourceId: source.id } },
    select: { showFrom: true, notify: true },
  });
  return row ? viewOf(row, todayOf(now)) : null;
}

/**
 * Setzen oder ändern (je Person und Quelle eine Zeile). „Später“ auf der
 * Übersicht ist dasselbe mit neuem Tag. Ohne `notify` bleibt die bisherige
 * Wahl (neu: aus).
 */
export async function setResurface(actor: Actor, raw: SetResurfaceInput, now = new Date()): Promise<ResurfaceView> {
  const input = setInput.parse(raw);
  const { type, source } = await requireReadableSource(actor, input.type, input.id);
  const date = resolveWhen(input.when, now);
  const showFrom = columnOfLocalDate(date);
  const row = await prisma.resurface.upsert({
    where: { userId_sourceType_sourceId: { userId: actor.userId, sourceType: type, sourceId: source.id } },
    create: { userId: actor.userId, sourceType: type, sourceId: source.id, showFrom, notify: input.notify ?? false },
    update: { showFrom, ...(input.notify !== undefined ? { notify: input.notify } : {}) },
    select: { showFrom: true, notify: true },
  });
  await audit({ actor, action: "resurface.set", ...auditBase(type, source), details: { showFrom: formatIsoDate(date), notify: row.notify } });
  return viewOf(row, todayOf(now));
}

/**
 * Entfernen bzw. „Gesehen“ (beides löscht die Zeile; ein erneutes Setzen
 * fängt neu an). Liefert, ob es eine gab.
 */
export async function clearResurface(actor: Actor, type: string, id: string, opts: { seen?: boolean } = {}): Promise<boolean> {
  const { type: t, source } = await requireReadableSource(actor, type, id);
  const res = await prisma.resurface.deleteMany({ where: { userId: actor.userId, sourceType: t, sourceId: source.id } });
  if (res.count > 0) await audit({ actor, action: opts.seen ? "resurface.seen" : "resurface.clear", ...auditBase(t, source) });
  return res.count > 0;
}

// ---------------------------------------------------------------------------
// Listen
// ---------------------------------------------------------------------------

/**
 * Eigene Wiedervorlagen mehrerer Quellen einer Art (Etikett in den Listen,
 * eine Abfrage je Seite). OHNE Rechteprüfung an der Quelle: nur für Quellen
 * aufrufen, deren Leserecht der Aufrufer schon geprüft hat (gefilterte
 * Listen). Fremde Wiedervorlagen kommen nie zurück (`userId`).
 */
export async function myResurfaceOfSources(actor: Actor, type: ResurfaceSourceType, ids: readonly string[], now = new Date()): Promise<Map<string, ResurfaceView>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.resurface.findMany({
    where: { userId: actor.userId, sourceType: type, sourceId: { in: [...ids] } },
    select: { sourceId: true, showFrom: true, notify: true },
  });
  const today = todayOf(now);
  return new Map(rows.map((r) => [r.sourceId, viewOf(r, today)]));
}

export type ResurfaceItem = ResurfaceView & {
  type: ResurfaceSourceType;
  id: string;
  title: string;
  href: string;
  projectId: string;
  topicId: string | null;
  projectName: string;
  projectColor: ProjectColor;
  topicName: string | null;
  place: ContentPlace;
  archived: boolean;
};

type PlaceRow = {
  id: string;
  projectId: string;
  topicId: string | null;
  /** Fehlt bei Dateien: Sie lassen sich nicht einzeln archivieren. */
  archivedAt?: Date | null;
  project: { slug: string; name: string; color: string | null; archivedAt: Date | null };
  topic: { slug: string; name: string; archivedAt: Date | null } | null;
};

const placeSelect = {
  id: true,
  projectId: true,
  topicId: true,
  project: { select: { slug: true, name: true, color: true, archivedAt: true } },
  topic: { select: { slug: true, name: true, archivedAt: true } },
} as const;

const HREF = { NOTE: noteHref, BOOKMARK: bookmarkHref, FILE: fileHref } as const satisfies Record<ResurfaceSourceType, (place: ContentPlace, id: string) => string>;

function itemOf(type: ResurfaceSourceType, src: PlaceRow & { title: string }, row: { showFrom: Date; notify: boolean }, today: LocalDate): ResurfaceItem {
  const place: ContentPlace = { projectSlug: src.project.slug, topicSlug: src.topic?.slug ?? null };
  return {
    ...viewOf(row, today),
    type,
    id: src.id,
    title: src.title,
    href: HREF[type](place, src.id),
    projectId: src.projectId,
    topicId: src.topicId,
    projectName: src.project.name,
    projectColor: projectColorOf({ id: src.projectId, color: src.project.color }),
    topicName: src.topic?.name ?? null,
    place,
    // Projekt, Topic oder der Eintrag selbst archiviert (Regel 7/7a/7b): bleibt in der Liste, gekennzeichnet; Mitteilungen ruhen.
    archived: src.project.archivedAt !== null || (src.topic?.archivedAt ?? null) !== null || (src.archivedAt ?? null) !== null,
  };
}

/**
 * Eigene Wiedervorlagen, deren Quelle der Akteur JETZT lesen darf.
 * `due`: nur fällige (Tag erreicht), neueste Wiedervorlage zuerst — so steht
 * frisch Fälliges oben, auch wenn Älteres liegen bleibt. Sonst alle, die
 * nächste zuerst. `total` zählt nach dem Rechtefilter.
 */
export async function listResurfacing(
  actor: Actor,
  opts: { due?: boolean; now?: Date; limit?: number; offset?: number } = {},
): Promise<{ items: ResurfaceItem[]; total: number }> {
  const now = opts.now ?? new Date();
  const today = todayOf(now);
  const rows = await prisma.resurface.findMany({
    where: { userId: actor.userId, ...(opts.due ? { showFrom: { lte: columnOfLocalDate(today) } } : {}) },
    orderBy: [{ showFrom: opts.due ? "desc" : "asc" }, { createdAt: "asc" }],
    take: LIST_MAX,
    select: { sourceType: true, sourceId: true, showFrom: true, notify: true },
  });
  if (rows.length === 0) return { items: [], total: 0 };
  const idsOf = (t: ResurfaceSourceType) => rows.filter((r) => r.sourceType === t).map((r) => r.sourceId);
  const noteIds = idsOf("NOTE");
  const bookmarkIds = idsOf("BOOKMARK");
  const fileIds = idsOf("FILE");
  // Rechtefilter IN der Abfrage — Quellen ohne Leserecht kommen gar nicht erst zurück.
  const where = await readableWhere(actor);
  const [notes, bookmarks, files] = await Promise.all([
    noteIds.length ? prisma.note.findMany({ where: { id: { in: noteIds }, AND: [where] }, select: { ...placeSelect, archivedAt: true, title: true } }) : [],
    bookmarkIds.length ? prisma.bookmark.findMany({ where: { id: { in: bookmarkIds }, AND: [where] }, select: { ...placeSelect, archivedAt: true, title: true, url: true } }) : [],
    fileIds.length ? prisma.fileEntry.findMany({ where: { id: { in: fileIds }, AND: [where] }, select: { ...placeSelect, name: true } }) : [],
  ]);
  const noteById = new Map(notes.map((n) => [n.id, n]));
  const bookmarkById = new Map(bookmarks.map((b) => [b.id, b]));
  const fileById = new Map(files.map((f) => [f.id, f]));
  const all: ResurfaceItem[] = [];
  for (const r of rows) {
    if (r.sourceType === "NOTE") {
      const n = noteById.get(r.sourceId);
      if (n) all.push(itemOf("NOTE", n, r, today));
    } else if (r.sourceType === "BOOKMARK") {
      const b = bookmarkById.get(r.sourceId);
      if (b) all.push(itemOf("BOOKMARK", { ...b, title: b.title || b.url }, r, today));
    } else if (r.sourceType === "FILE") {
      const f = fileById.get(r.sourceId);
      if (f) all.push(itemOf("FILE", { ...f, title: f.name }, r, today));
    }
  }
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = opts.limit ?? all.length;
  return { items: all.slice(offset, offset + limit), total: all.length };
}
