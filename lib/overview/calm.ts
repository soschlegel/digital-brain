/**
 * Ruhige Startansicht (docs/komponenten/uebersicht.md#ruhige-startansicht):
 * höchstens drei fällige Dinge und ein Fundstück. Wunsch einer Anwenderin,
 * die sich von Zählern und langen Listen gestresst fühlt — deshalb lädt
 * diese Ansicht nur, was sie zeigt.
 *
 * Rechte ausschließlich über lib/access: Aufgaben über `listTasks`
 * (`readableWhere` in der Abfrage), Wiedervorlagen über `listResurfacing`
 * (dto.), das Fundstück mit `readableWhere` direkt in Zählung und Auswahl.
 */
import { createHash } from "node:crypto";

import { readableWhere, type Actor } from "@/lib/access";
import type { Prisma } from "@/lib/generated/prisma/client";
import { ACTIVE_TOPIC_WHERE } from "@/lib/content/archive-filter";
import { bookmarkHref, noteHref, type ContentPlace } from "@/lib/content/links";
import { addDays, formatIsoDate, zonedDate, DEFAULT_TIME_ZONE } from "@/lib/dates/zone";
import { quietProjectIdsOfRender } from "@/lib/navigation/hidden";
import { prisma } from "@/lib/prisma";
import { projectColorOf, type ProjectColor } from "@/lib/projects/colors";
import { markdownToPlain } from "@/lib/rag/excerpt";
import { dueTasksToday } from "@/lib/reminders/today";
import { listResurfacing, type ResurfaceItem } from "@/lib/resurface/service";
import { TASK_COLLECTION_TITLE } from "@/lib/tasks/parse";
import type { TaskItem } from "@/lib/tasks/service";

/** Höchstens so viele Zeilen unter „Heute“. */
export const CALM_MAX = 3;

export type CalmEntry = { kind: "task"; task: TaskItem } | { kind: "resurface"; item: ResurfaceItem };

/** Wohin „Mehr ansehen“ führt (Anker der vollen Übersicht), null = kein Link. */
export type CalmMore = "heute" | "wieder-da" | null;

/**
 * Auswahl (rein): zuerst Aufgaben — mir zugewiesene vor nicht zugewiesenen,
 * darin überfällige vor heutigen (früheste Fälligkeit, dann Uhrzeit; Termine
 * sind Aufgaben mit Uhrzeit und stehen damit an ihrer Stelle des Tages) —,
 * danach „Wieder da“. Begründung: Was jemand mir aufgetragen hat oder was
 * schon wartet, ist dringlicher als eine Erinnerung an einen Gedanken;
 * Wiedervorlagen werden nie „überfällig“.
 */
export function pickCalmToday(tasks: readonly TaskItem[], resurfacing: readonly ResurfaceItem[]): { entries: CalmEntry[]; more: CalmMore } {
  const ordered = [...tasks.filter((t) => t.mine), ...tasks.filter((t) => !t.mine)];
  const entries: CalmEntry[] = ordered.slice(0, CALM_MAX).map((task) => ({ kind: "task", task }));
  for (const item of resurfacing) {
    if (entries.length >= CALM_MAX) break;
    entries.push({ kind: "resurface", item });
  }
  const more: CalmMore = tasks.length > CALM_MAX ? "heute" : tasks.length + resurfacing.length > CALM_MAX ? "wieder-da" : null;
  return { entries, more };
}

/**
 * „Heute“ der ruhigen Ansicht. Die Wiedervorlagen werden nur gefragt, wenn
 * die Aufgaben die drei Plätze nicht schon füllen (eine Abfrage weniger an
 * vollen Tagen); geladen wird eine mehr als frei ist — genug für „Mehr
 * ansehen“, ohne zu zählen. Ein Fehler bei den Wiedervorlagen blendet sie
 * nur aus (wie auf der vollen Übersicht).
 */
export async function calmToday(actor: Actor, now = new Date()): Promise<{ entries: CalmEntry[]; more: CalmMore }> {
  const tasks = await dueTasksToday(actor, now);
  if (tasks.length > CALM_MAX) return pickCalmToday(tasks, []);
  const free = CALM_MAX - tasks.length;
  const resurfacing = await listResurfacing(actor, { due: true, now, limit: free + 1 }).catch(() => ({ items: [] as ResurfaceItem[] }));
  return pickCalmToday(tasks, resurfacing.items);
}

// ---------------------------------------------------------------------------
// Fundstück
// ---------------------------------------------------------------------------

/** Was jünger ist, kennt man noch — kein „Fundstück“. */
export const FIND_MIN_AGE_DAYS = 14;
/** Länge des Textanfangs (Zeichen). */
export const FIND_EXCERPT_MAX = 220;
/** Obergrenze für „Anderes zeigen“ (Schutz der Adresse, keine fachliche Grenze). */
export const FIND_SHIFT_MAX = 1000;

export type FindItem = {
  type: "NOTE" | "BOOKMARK";
  id: string;
  title: string;
  href: string;
  projectName: string;
  projectColor: ProjectColor;
  topicName: string | null;
  excerpt: string;
};

function hashIndex(seed: string, total: number): number {
  return createHash("sha256").update(seed).digest().readUInt32BE(0) % total;
}

/**
 * Platz des Fundstücks unter `total` Kandidaten (rein). Gleich für dieselbe
 * Person am selben Tag (Zufall aus Nutzer-Id und Datum) — sonst wechselte es
 * bei jedem Öffnen und wirkte unruhig. „Anderes zeigen“ zählt `shift` weiter;
 * es zeigt dann nie dasselbe wie eben (bei mehr als einem Kandidaten).
 */
export function findIndex(userId: string, day: string, shift: number, total: number): number {
  if (total <= 1) return 0;
  // Jeder Schritt springt um 1 … total−1 Plätze weiter (nie 0) — so wechselt es sicher.
  let idx = hashIndex(`${userId}|${day}|0`, total);
  for (let s = 1; s <= shift; s++) idx = (idx + 1 + hashIndex(`${userId}|${day}|${s}`, total - 1)) % total;
  return idx;
}

/** Textanfang ohne Markdown, an einer Wortgrenze gekürzt. */
export function findExcerpt(text: string, markdown: boolean, max = FIND_EXCERPT_MAX): string {
  const plain = (markdown ? markdownToPlain(text, { dropHeadings: true }) : text).replace(/\s+/g, " ").trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()} …`;
}

const placeSelect = {
  id: true,
  projectId: true,
  topicId: true,
  project: { select: { slug: true, name: true, color: true } },
  topic: { select: { slug: true, name: true } },
} as const;

/**
 * Ein zufälliger eigener, lesbarer Eintrag (Notiz oder Link), stabil über
 * den Tag. Ausgeschlossen: fremde Einträge (das Fundstück soll an EIGENES
 * erinnern), Unlesbares (Rechte in der Abfrage), ausgeblendete und
 * archivierte Projekte, Checklisten, die Sammel-Notiz „Aufgaben“, leere
 * Notizen und alles, was jünger als `FIND_MIN_AGE_DAYS` Tage ist (Grenze ab
 * Tagesbeginn, damit der Bestand über den Tag gleich bleibt).
 *
 * Auswahl ohne `ORDER BY random()` über die ganze Tabelle: zwei Zählungen
 * mit derselben Bedingung, dann genau EINE Zeile per Offset in fester
 * Reihenfolge (Primärschlüssel). Das kostet drei kleine Anweisungen und liest
 * höchstens bis zum Offset — statt jede Kandidatenzeile mit einer Zufallszahl
 * zu sortieren. Ist der Text der getroffenen Notiz nach dem Bereinigen leer
 * (nur Leerzeichen, nur Markdown-Zeichen), wird die nächste versucht
 * (höchstens zwei weitere).
 */
export async function pickFind(actor: Actor, opts: { now?: Date; shift?: number } = {}): Promise<FindItem | null> {
  const now = opts.now ?? new Date();
  const shift = Math.min(Math.max(0, Math.trunc(opts.shift ?? 0)), FIND_SHIFT_MAX);
  const today = zonedDate(now, DEFAULT_TIME_ZONE);
  const day = formatIsoDate(today);
  const before = new Date(`${formatIsoDate(addDays(today, -FIND_MIN_AGE_DAYS))}T00:00:00.000Z`);
  const [readable, quiet] = await Promise.all([readableWhere(actor), quietProjectIdsOfRender(actor.userId)]);
  // Einzeln archivierte Notizen und Links sowie Inhalte archivierter Topics sind kein Fundstück (wie archivierte Projekte).
  const active = { AND: [{ archivedAt: null }, ACTIVE_TOPIC_WHERE] };
  const common = { createdById: actor.userId, createdAt: { lt: before }, ...(quiet.length ? { projectId: { notIn: [...quiet] } } : {}) };
  const noteWhere: Prisma.NoteWhereInput = { AND: [readable, common, active as Prisma.NoteWhereInput, { checklist: false, title: { not: TASK_COLLECTION_TITLE }, content: { not: "" } }] };
  const bookmarkWhere: Prisma.BookmarkWhereInput = { AND: [readable, common, active as Prisma.BookmarkWhereInput] };
  const [notes, bookmarks] = await Promise.all([prisma.note.count({ where: noteWhere }), prisma.bookmark.count({ where: bookmarkWhere })]);
  const total = notes + bookmarks;
  if (total === 0) return null;
  const start = findIndex(actor.userId, day, shift, total);
  for (let attempt = 0; attempt < Math.min(3, total); attempt++) {
    const i = (start + attempt) % total;
    const item = i < notes ? await noteAt(noteWhere, i) : await bookmarkAt(bookmarkWhere, i - notes);
    if (item) return item;
  }
  return null;
}

type PlaceRow = { id: string; projectId: string; topicId: string | null; project: { slug: string; name: string; color: string | null }; topic: { slug: string; name: string } | null };

function placeOf(r: PlaceRow): { place: ContentPlace; projectName: string; projectColor: ProjectColor; topicName: string | null } {
  return {
    place: { projectSlug: r.project.slug, topicSlug: r.topic?.slug ?? null },
    projectName: r.project.name,
    projectColor: projectColorOf({ id: r.projectId, color: r.project.color }),
    topicName: r.topic?.name ?? null,
  };
}

async function noteAt(where: Prisma.NoteWhereInput, skip: number): Promise<FindItem | null> {
  const n = await prisma.note.findFirst({ where, orderBy: { id: "asc" }, skip, select: { ...placeSelect, title: true, content: true } });
  if (!n) return null;
  const excerpt = findExcerpt(n.content, true);
  if (!excerpt) return null;
  const { place, ...rest } = placeOf(n);
  return { type: "NOTE", id: n.id, title: n.title || "Ohne Titel", href: noteHref(place, n.id), excerpt, ...rest };
}

async function bookmarkAt(where: Prisma.BookmarkWhereInput, skip: number): Promise<FindItem | null> {
  const b = await prisma.bookmark.findFirst({
    where,
    orderBy: { id: "asc" },
    skip,
    select: { ...placeSelect, title: true, url: true, description: true, contentDescription: true },
  });
  if (!b) return null;
  const { place, ...rest } = placeOf(b);
  // Eigene Beschreibung zuerst; sonst die der Zielseite (fremder Text, nur als Text gezeigt).
  const excerpt = findExcerpt(b.description || b.contentDescription || "", false);
  return { type: "BOOKMARK", id: b.id, title: b.title || b.url, href: bookmarkHref(place, b.id), excerpt, ...rest };
}
