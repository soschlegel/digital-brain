/**
 * Stichworte an Notizen, Links und Dateien — Dienste mit Akteur
 * (docs/komponenten/stichworte.md).
 *
 * Rechte: Vergeben und Entfernen verlangt EDITOR am Ort der Quelle (im
 * archivierten Projekt gesperrt), Lesen VIEWER — beides über lib/access.
 * Stichworte sind global benannt (Schlüssel), SICHTBAR aber nur über
 * Zuordnungen an Quellen, die der Akteur lesen darf: Jede Liste, Zählung und
 * Vorschlagsliste filtert die Zuordnungen mit dem Lesefilter aus lib/access
 * (`readableScope`/`readableWhere` auf Projekt und Topic der Zeile). Namen
 * und Anzahlen aus fremden oder privaten Projekten kommen so nie heraus.
 *
 * Stichworte ändern ist keine neue Inhaltsversion (wie „Checkliste“):
 * `updatedAt` und Version der Quelle bleiben, ein AuditLog-Eintrag
 * `tag.add`/`tag.remove`/`tag.set` hält die Änderung fest.
 */
import { Prisma } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { readableScope, readableWhere, requireEntryRole, type Actor, type MemberRole } from "@/lib/access";
import { audit } from "@/lib/audit";
import { bookmarkHref, fileHref, noteHref } from "@/lib/content/links";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { LIST_PAGE_SIZE, readPage, type ListPage } from "@/lib/pages";
import { prisma, type Db } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";
import { likeEscape } from "@/lib/navigation/switcher";

import { TAG_SOURCE_TYPES, TAGS_PER_SOURCE_MAX, parseTagList, parseTagName, tagKey, type TagName, type TagSourceType } from "./normalize";
import { extractTextTags } from "./parse";

export type SourceTagView = { key: string; name: string; fromText: boolean };
export type TagPlace = { projectId: string; topicId: string | null };

const idSchema = z.string().min(1).max(100);
const typeSchema = z.enum(TAG_SOURCE_TYPES);

const ENTITY: Record<TagSourceType, string> = { NOTE: "Note", BOOKMARK: "Bookmark", FILE: "FileEntry" };

/** Deutsche Sortierung der Anzeige (ä bei a). */
const collator = new Intl.Collator("de", { sensitivity: "base", numeric: true });
function byName<T extends { name: string }>(a: T, b: T): number {
  return collator.compare(a.name, b.name);
}

// ---------------------------------------------------------------------------
// Quelle laden
// ---------------------------------------------------------------------------

type SourceRef = TagPlace & { id: string; title: string; version: number; archivedAt?: Date | null };

async function loadSourceRef(type: TagSourceType, id: string, db: Db = prisma): Promise<SourceRef | null> {
  if (type === "NOTE") {
    const n = await db.note.findUnique({ where: { id }, select: { id: true, projectId: true, topicId: true, title: true, version: true, archivedAt: true } });
    return n;
  }
  if (type === "BOOKMARK") {
    const b = await db.bookmark.findUnique({ where: { id }, select: { id: true, projectId: true, topicId: true, title: true, url: true, version: true, archivedAt: true } });
    return b ? { ...b, title: b.title || b.url } : null;
  }
  const f = await db.fileEntry.findUnique({ where: { id }, select: { id: true, projectId: true, topicId: true, name: true, version: true } });
  return f ? { ...f, title: f.name } : null;
}

/** Quelle laden und Recht am Ort prüfen; unbekannt/unsichtbar → NotFoundError. */
async function requireSource(actor: Actor, rawType: string, rawId: string, min: MemberRole): Promise<{ type: TagSourceType; source: SourceRef }> {
  const type = typeSchema.parse(rawType);
  const source = await loadSourceRef(type, idSchema.parse(rawId));
  if (!source) throw new NotFoundError();
  // Notizen und Links: auch das eigene Archiv sperrt Änderungen der Stichworte (Regel 7b).
  await requireEntryRole(actor, { projectId: source.projectId, topicId: source.topicId, archivedAt: source.archivedAt ?? null }, min);
  return { type, source };
}

// ---------------------------------------------------------------------------
// Lesen an bekannten Quellen
// ---------------------------------------------------------------------------

/**
 * Stichworte mehrerer Quellen einer Art, je Quelle nach Name sortiert.
 * OHNE Rechteprüfung: nur für Quellen aufrufen, deren Leserecht der
 * Aufrufer schon geprüft hat (Detailseite, gefilterte Listen).
 */
export async function tagsOfSources(type: TagSourceType, ids: readonly string[], db: Db = prisma): Promise<Map<string, SourceTagView[]>> {
  const out = new Map<string, SourceTagView[]>();
  if (ids.length === 0) return out;
  const rows = await db.sourceTag.findMany({
    where: { sourceType: type, sourceId: { in: [...new Set(ids)] } },
    select: { sourceId: true, key: true, name: true, fromText: true },
  });
  for (const r of rows) {
    const list = out.get(r.sourceId) ?? [];
    list.push({ key: r.key, name: r.name, fromText: r.fromText });
    out.set(r.sourceId, list);
  }
  for (const list of out.values()) list.sort(byName);
  return out;
}

/** Stichworte einer Quelle (Leserecht über lib/access). */
export async function getSourceTags(actor: Actor, type: TagSourceType, id: string): Promise<SourceTagView[]> {
  const { source } = await requireSource(actor, type, id, "VIEWER");
  return (await tagsOfSources(type, [source.id])).get(source.id) ?? [];
}

// ---------------------------------------------------------------------------
// Schreiben
// ---------------------------------------------------------------------------

async function publishTagChange(db: Db, type: TagSourceType, s: SourceRef): Promise<void> {
  // Gleiche Version: offene Ansichten laden neu, der Editor ignoriert gleiche Versionen.
  if (type === "NOTE") await publish("note.updated", { noteId: s.id, projectId: s.projectId, topicId: s.topicId, version: s.version }, db);
  else if (type === "BOOKMARK") await publish("bookmark.updated", { bookmarkId: s.id, projectId: s.projectId, topicId: s.topicId }, db);
  else await publish("file.updated", { fileId: s.id, projectId: s.projectId, topicId: s.topicId, version: s.version }, db);
}

function auditBase(type: TagSourceType, s: SourceRef) {
  return { entityType: ENTITY[type], entityId: s.id, projectId: s.projectId, topicId: s.topicId };
}

/**
 * Stichworte in einer laufenden Transaktion hinzufügen (von Hand
 * vergeben). Vorhandene bleiben; ein aus dem Text erkanntes wird dadurch
 * „von Hand“ (bleibt auch ohne „#wort“). Mehr als TAGS_PER_SOURCE_MAX
 * insgesamt → ValidationError. Liefert die neu hinzugekommenen Namen.
 * Rechte prüft der Aufrufer.
 */
export async function addTagsInTx(tx: Db, type: TagSourceType, source: TagPlace & { id: string }, tags: readonly TagName[]): Promise<string[]> {
  if (tags.length === 0) return [];
  const existing = await tx.sourceTag.findMany({ where: { sourceType: type, sourceId: source.id }, select: { key: true, fromText: true } });
  const have = new Map(existing.map((e) => [e.key, e.fromText]));
  const fresh = tags.filter((t) => !have.has(t.key));
  if (have.size + fresh.length > TAGS_PER_SOURCE_MAX) throw new ValidationError(`Höchstens ${TAGS_PER_SOURCE_MAX} Stichworte je Eintrag.`);
  const promote = tags.filter((t) => have.get(t.key) === true).map((t) => t.key);
  if (promote.length) await tx.sourceTag.updateMany({ where: { sourceType: type, sourceId: source.id, key: { in: promote } }, data: { fromText: false } });
  if (fresh.length) {
    await tx.sourceTag.createMany({
      data: fresh.map((t) => ({ sourceType: type, sourceId: source.id, key: t.key, name: t.name, projectId: source.projectId, topicId: source.topicId, fromText: false })),
      skipDuplicates: true,
    });
  }
  return fresh.map((t) => t.name);
}

export type TagChange = { tags: SourceTagView[]; changed: boolean };

/** Stichworte von Hand hinzufügen (EDITOR, nicht im Archiv). */
export async function addSourceTags(actor: Actor, type: TagSourceType, id: string, rawNames: readonly string[]): Promise<TagChange> {
  const tags = parseTagList(z.array(z.string().max(200)).min(1).max(TAGS_PER_SOURCE_MAX).parse(rawNames));
  const { type: t, source } = await requireSource(actor, type, id, "EDITOR");
  const added = await prisma.$transaction(async (tx) => {
    const names = await addTagsInTx(tx, t, source, tags);
    if (names.length) {
      await audit({ actor, action: "tag.add", ...auditBase(t, source), details: { title: source.title, tags: names } }, tx);
      await publishTagChange(tx, t, source);
    }
    return names;
  });
  return { tags: (await tagsOfSources(t, [source.id])).get(source.id) ?? [], changed: added.length > 0 };
}

/** Ein Stichwort ausdrücklich entfernen (EDITOR, nicht im Archiv) — auch ein aus dem Text erkanntes. */
export async function removeSourceTag(actor: Actor, type: TagSourceType, id: string, rawKey: string): Promise<TagChange> {
  const key = tagKey(z.string().min(1).max(200).parse(rawKey));
  const { type: t, source } = await requireSource(actor, type, id, "EDITOR");
  const removed = await prisma.$transaction(async (tx) => {
    const row = await tx.sourceTag.findUnique({ where: { sourceType_sourceId_key: { sourceType: t, sourceId: source.id, key } }, select: { name: true } });
    if (!row) return false;
    await tx.sourceTag.delete({ where: { sourceType_sourceId_key: { sourceType: t, sourceId: source.id, key } } });
    await audit({ actor, action: "tag.remove", ...auditBase(t, source), details: { title: source.title, tags: [row.name] } }, tx);
    await publishTagChange(tx, t, source);
    return true;
  });
  return { tags: (await tagsOfSources(t, [source.id])).get(source.id) ?? [], changed: removed };
}

export const editTagsInput = z
  .object({
    /** Genau diese Liste (ersetzt alle, auch aus dem Text erkannte); leer = alle entfernen. */
    set: z.array(z.string().max(200)).max(TAGS_PER_SOURCE_MAX).optional(),
    /** Hinzufügen (von Hand vergeben). */
    add: z.array(z.string().max(200)).max(TAGS_PER_SOURCE_MAX).optional(),
    /** Entfernen (Name oder Schlüssel; Unbekanntes wird übergangen). */
    remove: z.array(z.string().min(1).max(200)).max(50).optional(),
  })
  .refine((v) => !(v.set && (v.add || v.remove)), "Entweder die ganze Liste setzen oder hinzufügen/entfernen, nicht beides.");
export type EditTagsInput = z.input<typeof editTagsInput>;

/**
 * Stichworte einer Quelle in EINER Transaktion ändern (MCP): `set` ersetzt
 * die ganze Liste, sonst erst `remove`, dann `add`. EDITOR, nicht im Archiv.
 * Ein entferntes Stichwort, das noch als „#wort“ im Text steht, kommt bei der
 * nächsten Textänderung wieder (der Text bleibt maßgeblich).
 */
export async function editSourceTags(actor: Actor, type: TagSourceType, id: string, raw: EditTagsInput): Promise<TagChange> {
  const input = editTagsInput.parse(raw);
  const set = input.set ? parseTagList(input.set) : null;
  const add = parseTagList(input.add ?? []);
  const removeKeys = [...new Set((input.remove ?? []).map((r) => tagKey(r)).filter(Boolean))];
  const { type: t, source } = await requireSource(actor, type, id, "EDITOR");
  const changed = await prisma.$transaction(async (tx) => {
    const existing = await tx.sourceTag.findMany({ where: { sourceType: t, sourceId: source.id }, select: { key: true, name: true } });
    const keep = set ? new Set(set.map((x) => x.key)) : null;
    const gone = existing.filter((e) => (keep ? !keep.has(e.key) : removeKeys.includes(e.key)));
    if (gone.length) await tx.sourceTag.deleteMany({ where: { sourceType: t, sourceId: source.id, key: { in: gone.map((g) => g.key) } } });
    const added = await addTagsInTx(tx, t, source, set ?? add);
    if (gone.length === 0 && added.length === 0) return false;
    await audit({ actor, action: "tag.set", ...auditBase(t, source), details: { title: source.title, added, removed: gone.map((g) => g.name) } }, tx);
    await publishTagChange(tx, t, source);
    return true;
  });
  return { tags: (await tagsOfSources(t, [source.id])).get(source.id) ?? [], changed };
}

/**
 * Aus dem Text erkannte Stichworte („#wort“, Zeile „Stichworte: …“,
 * lib/tags/parse.ts) abgleichen — in der Transaktion, die den Text
 * speichert. Neu erkannte kommen als `fromText` hinzu, solange Platz ist;
 * aus dem Text erkannte, die dort nicht mehr stehen, gehen wieder (sonst
 * blieben Zwischenstände des automatischen Speicherns wie „#Beik“ hängen).
 * Von Hand vergebene bleiben immer. Kein Audit: Die Textänderung selbst
 * steht schon im AuditLog. Liefert, ob sich etwas geändert hat.
 */
export async function syncTextTags(tx: Db, type: TagSourceType, source: TagPlace & { id: string }, text: string): Promise<boolean> {
  const found = extractTextTags(text);
  const existing = await tx.sourceTag.findMany({ where: { sourceType: type, sourceId: source.id }, select: { key: true, fromText: true } });
  const foundKeys = new Set(found.map((f) => f.key));
  const stale = existing.filter((e) => e.fromText && !foundKeys.has(e.key)).map((e) => e.key);
  if (stale.length) await tx.sourceTag.deleteMany({ where: { sourceType: type, sourceId: source.id, key: { in: stale } } });
  const have = new Set(existing.map((e) => e.key));
  const room = TAGS_PER_SOURCE_MAX - (existing.length - stale.length);
  const fresh = found.filter((f) => !have.has(f.key)).slice(0, Math.max(0, room));
  if (fresh.length) {
    await tx.sourceTag.createMany({
      data: fresh.map((t) => ({ sourceType: type, sourceId: source.id, key: t.key, name: t.name, projectId: source.projectId, topicId: source.topicId, fromText: true })),
      skipDuplicates: true,
    });
  }
  return stale.length > 0 || fresh.length > 0;
}

// ---------------------------------------------------------------------------
// Sichtbare Stichworte (Übersicht, Vorschläge, Schnellwechsler, MCP)
// ---------------------------------------------------------------------------

export type VisibleTag = { key: string; name: string; count: number };

export const listTagsInput = z.object({
  /** Teil des Namens (ohne Groß-/Kleinschreibung). */
  query: z.string().trim().max(100).optional(),
  /** Nur Stichworte an Quellen dieses Projekts. */
  projectId: z.string().min(1).max(100).optional(),
  limit: z.number().int().min(1).max(1000).default(200),
});
export type ListTagsInput = z.input<typeof listTagsInput>;

/**
 * Stichworte, die der Akteur sieht — nur über Zuordnungen an Quellen, die er
 * lesen darf (Lesefilter aus lib/access direkt im SQL). Anzahl = sichtbare
 * Quellen; Name = Schreibweise der ältesten sichtbaren Zuordnung. Häufigste
 * zuerst, bei gleicher Anzahl nach Name.
 */
export async function listVisibleTags(actor: Actor, raw: ListTagsInput = {}): Promise<VisibleTag[]> {
  const input = listTagsInput.parse(raw);
  const scope = await readableScope(actor, { projectId: input.projectId });
  if (scope.projectIds.length === 0 && scope.topicIds.length === 0) return [];
  const conditions: Prisma.Sql[] = [
    Prisma.sql`(("projectId" = ANY(${scope.projectIds}::text[]) AND ("topicId" IS NULL OR NOT ("topicId" = ANY(${scope.hiddenTopicIds}::text[])))) OR "topicId" = ANY(${scope.topicIds}::text[]))`,
    Prisma.sql`"sourceType"::text = ANY(${[...TAG_SOURCE_TYPES]}::text[])`,
  ];
  if (input.projectId) conditions.push(Prisma.sql`"projectId" = ${input.projectId}`);
  const q = input.query ? tagKey(input.query) : "";
  if (q) conditions.push(Prisma.sql`"key" LIKE ${`%${likeEscape(q)}%`}`);
  const rows = await prisma.$queryRaw<Array<{ key: string; name: string; count: number }>>`
    SELECT "key", (array_agg("name" ORDER BY "createdAt", "name"))[1] AS "name", count(*)::int AS "count"
    FROM "SourceTag" WHERE ${Prisma.join(conditions, " AND ")}
    GROUP BY "key"
    ORDER BY ${q ? Prisma.sql`("key" LIKE ${`${likeEscape(q)}%`}) DESC,` : Prisma.empty} count(*) DESC, "key"
    LIMIT ${input.limit}`;
  return rows.map((r) => ({ key: r.key, name: r.name, count: Number(r.count) }));
}

/** Ein sichtbares Stichwort (Name, Anzahl) — oder null, wenn der Akteur es nirgends sieht. */
export async function getVisibleTag(actor: Actor, rawKey: string): Promise<VisibleTag | null> {
  const key = tagKey(z.string().min(1).max(200).parse(rawKey));
  if (!key) return null;
  const scope = await readableScope(actor);
  if (scope.projectIds.length === 0 && scope.topicIds.length === 0) return null;
  const rows = await prisma.$queryRaw<Array<{ name: string; count: number }>>`
    SELECT (array_agg("name" ORDER BY "createdAt", "name"))[1] AS "name", count(*)::int AS "count"
    FROM "SourceTag"
    WHERE "key" = ${key}
      AND "sourceType"::text = ANY(${[...TAG_SOURCE_TYPES]}::text[])
      AND (("projectId" = ANY(${scope.projectIds}::text[]) AND ("topicId" IS NULL OR NOT ("topicId" = ANY(${scope.hiddenTopicIds}::text[])))) OR "topicId" = ANY(${scope.topicIds}::text[]))`;
  const r = rows[0];
  return r && Number(r.count) > 0 ? { key, name: r.name, count: Number(r.count) } : null;
}

// ---------------------------------------------------------------------------
// Alles zu einem Stichwort
// ---------------------------------------------------------------------------

export type TaggedItem = {
  type: TagSourceType;
  id: string;
  title: string;
  href: string;
  projectId: string;
  topicId: string | null;
  projectName: string;
  topicName: string | null;
  /** Projekt archiviert (nur lesbar). */
  archived: boolean;
  updatedAt: Date;
  /** Alle Stichworte der Quelle (sie ist lesbar, also auch ihre Stichworte). */
  tags: SourceTagView[];
};

export const taggedInput = z.object({
  /** Alle diese Stichworte (UND); Schlüssel oder Schreibweise. */
  tags: z.array(z.string().min(1).max(200)).min(1).max(10),
  types: z.array(z.enum(TAG_SOURCE_TYPES)).optional(),
  projectId: z.string().min(1).max(100).optional(),
  /** Nur diese Orte eines Projekts (`null` = direkt am Projekt) — Listen von MCP. */
  topicIds: z.array(z.string().min(1).max(100).nullable()).optional(),
  limit: z.number().int().min(1).max(500).default(100),
  offset: z.number().int().min(0).default(0),
});
export type TaggedInput = z.input<typeof taggedInput>;

/** Obergrenze der Zuordnungen, die eine Abfrage betrachtet (Schutz vor Riesenlisten). */
const TAGGED_SCAN_MAX = 5000;

const placeSelect = { project: { select: { slug: true, name: true, archivedAt: true } }, topic: { select: { slug: true, name: true, archivedAt: true } } } as const;

/**
 * Notizen, Links und Dateien mit ALLEN genannten Stichworten über alle
 * Projekte und Topics, die der Akteur lesen darf — neueste Änderung zuerst.
 * Zweifach gefiltert: die Zuordnungen über ihren Ort und die Quellen selbst
 * über `readableWhere` (falls ein Ort einmal nicht nachgezogen wäre).
 */
export async function listTaggedSources(actor: Actor, raw: TaggedInput): Promise<{ items: TaggedItem[]; total: number; counts: Map<TagSourceType, number> }> {
  const input = taggedInput.parse(raw);
  const keys = [...new Set(input.tags.map((t) => tagKey(t)).filter(Boolean))];
  if (keys.length === 0) return { items: [], total: 0, counts: new Map() };
  const readable = await readableWhere(actor, { projectId: input.projectId });
  const types = input.types?.length ? input.types : [...TAG_SOURCE_TYPES];
  const placeFilter: Prisma.SourceTagWhereInput = input.topicIds
    ? { projectId: input.projectId, OR: [...(input.topicIds.includes(null) ? [{ topicId: null }] : []), { topicId: { in: input.topicIds.filter((t): t is string => t !== null) } }] }
    : {};
  const rows = await prisma.sourceTag.findMany({
    where: { AND: [readable as Prisma.SourceTagWhereInput, placeFilter, { key: { in: keys }, sourceType: { in: types } }] },
    select: { sourceType: true, sourceId: true, key: true },
    take: TAGGED_SCAN_MAX,
  });
  // Quellen mit allen Schlüsseln.
  const hits = new Map<string, { type: TagSourceType; id: string; keys: Set<string> }>();
  for (const r of rows) {
    const k = `${r.sourceType}:${r.sourceId}`;
    const h = hits.get(k) ?? { type: r.sourceType as TagSourceType, id: r.sourceId, keys: new Set<string>() };
    h.keys.add(r.key);
    hits.set(k, h);
  }
  const idsOf = (type: TagSourceType) => [...hits.values()].filter((h) => h.type === type && h.keys.size === keys.length).map((h) => h.id);
  const noteIds = idsOf("NOTE");
  const bookmarkIds = idsOf("BOOKMARK");
  const fileIds = idsOf("FILE");
  const [notes, bookmarks, files] = await Promise.all([
    noteIds.length
      ? prisma.note.findMany({ where: { AND: [readable as Prisma.NoteWhereInput, { id: { in: noteIds } }] }, select: { id: true, title: true, projectId: true, topicId: true, updatedAt: true, archivedAt: true, ...placeSelect } })
      : [],
    bookmarkIds.length
      ? prisma.bookmark.findMany({
          where: { AND: [readable as Prisma.BookmarkWhereInput, { id: { in: bookmarkIds } }] },
          select: { id: true, title: true, url: true, projectId: true, topicId: true, updatedAt: true, archivedAt: true, ...placeSelect },
        })
      : [],
    fileIds.length
      ? prisma.fileEntry.findMany({
          where: { AND: [readable as Prisma.FileEntryWhereInput, { id: { in: fileIds } }] },
          select: { id: true, name: true, folder: true, projectId: true, topicId: true, updatedAt: true, ...placeSelect },
        })
      : [],
  ]);
  type Row = {
    id: string;
    projectId: string;
    topicId: string | null;
    updatedAt: Date;
    archivedAt?: Date | null;
    project: { slug: string; name: string; archivedAt: Date | null };
    topic: { slug: string; name: string; archivedAt: Date | null } | null;
  };
  const base = (type: TagSourceType, r: Row, title: string, href: string): Omit<TaggedItem, "tags"> => ({
    type,
    id: r.id,
    title,
    href,
    projectId: r.projectId,
    topicId: r.topicId,
    projectName: r.project.name,
    topicName: r.topic?.name ?? null,
    // Projekt, Topic oder Eintrag archiviert (Regel 7/7a/7b) — gekennzeichnet und hinten.
    archived: r.project.archivedAt !== null || (r.topic?.archivedAt ?? null) !== null || (r.archivedAt ?? null) !== null,
    updatedAt: r.updatedAt,
  });
  const place = (r: Row) => ({ projectSlug: r.project.slug, topicSlug: r.topic?.slug ?? null });
  const all = [
    ...notes.map((n) => base("NOTE", n, n.title, noteHref(place(n), n.id))),
    ...bookmarks.map((b) => base("BOOKMARK", b, b.title || b.url, bookmarkHref(place(b), b.id))),
    ...files.map((f) => base("FILE", f, f.folder ? `${f.folder}/${f.name}` : f.name, fileHref(place(f), f.id))),
  ].sort((a, b) => Number(a.archived) - Number(b.archived) || b.updatedAt.getTime() - a.updatedAt.getTime() || a.id.localeCompare(b.id));
  // Je Art, über alle Treffer (Filter der Stichwort-Seite).
  const counts = new Map<TagSourceType, number>();
  for (const i of all) counts.set(i.type, (counts.get(i.type) ?? 0) + 1);
  const pageItems = all.slice(input.offset, input.offset + input.limit);
  const tagMaps = await Promise.all(TAG_SOURCE_TYPES.map((t) => tagsOfSources(t, pageItems.filter((i) => i.type === t).map((i) => i.id))));
  const tagsOf = new Map(TAG_SOURCE_TYPES.map((t, i) => [t, tagMaps[i]]));
  return { items: pageItems.map((i) => ({ ...i, tags: tagsOf.get(i.type)?.get(i.id) ?? [] })), total: all.length, counts };
}

/**
 * Eine Seite der Stichwort-Seite, optional nur eine Art. `counts` zählt je
 * Art über alle Treffer und ohne den Art-Filter (Zahlen am Umschalter).
 */
export async function pageTaggedSources(actor: Actor, key: string, type: TagSourceType | null, page: number): Promise<{ page: ListPage<TaggedItem>; counts: Map<TagSourceType, number> }> {
  let counts: Map<TagSourceType, number> | null = null;
  const result = await readPage(page, LIST_PAGE_SIZE, async (w) => {
    const r = await listTaggedSources(actor, { tags: [key], types: type ? [type] : undefined, limit: w.take, offset: w.skip });
    if (!type) counts = r.counts;
    return r;
  });
  return { page: result, counts: counts ?? (await listTaggedSources(actor, { tags: [key], limit: 1 })).counts };
}

/**
 * Ids der Quellen einer Art mit ALLEN genannten Stichworten an den
 * gegebenen Orten — für Filter in Listen, deren Orte schon über lib/access
 * geprüft sind (`readableWhereAtPlaces`). Liefert null, wenn kein Filter
 * gesetzt ist.
 */
export async function taggedIdsWhere(type: TagSourceType, rawTags: readonly string[] | undefined): Promise<{ id: { in: string[] } } | null> {
  if (!rawTags?.length) return null;
  const keys = [...new Set(rawTags.map((t) => tagKey(t)).filter(Boolean))];
  if (keys.length === 0) return null;
  const rows = await prisma.sourceTag.groupBy({
    by: ["sourceId"],
    where: { sourceType: type, key: { in: keys } },
    having: { sourceId: { _count: { equals: keys.length } } },
    orderBy: { sourceId: "asc" },
    take: TAGGED_SCAN_MAX,
  });
  return { id: { in: rows.map((r) => r.sourceId) } };
}

/** Schlüssel aus einer Eingabe (Name oder Schlüssel); ungültig → ValidationError. */
export function keyOf(raw: string): string {
  return parseTagName(raw).key;
}

export { TAG_SOURCE_TYPES, type TagSourceType } from "./normalize";
