/**
 * Gesammelte Links („Links“ in der Oberfläche, Modell Bookmark) — Dienste
 * mit Akteur, aufgebaut wie die Notizen (lib/content/notes.ts).
 *
 * Jede Funktion prüft über lib/access (lesen: VIEWER, ändern/verschieben/
 * löschen: EDITOR am Ort des Links), validiert mit zod, schreibt AuditLog und
 * Echtzeit-Ereignis in derselben Transaktion und stößt nach dem COMMIT die
 * Indexierung an. Genutzt von Server Actions, Übersicht, Teilen-Ziel und MCP.
 *
 * Die Dienste selbst greifen nie auf die Zieladresse zu. Fehlt der Titel,
 * wählt ./title.ts ihn aus dem beim Teilen mitgegebenen Titel, dem Anfang
 * der Beschreibung oder der Adresse und merkt ihn als automatisch
 * (`titleAuto`). Hat ein Admin den Abruf der Zielseiten eingeschaltet,
 * reihen Anlegen und Adressänderung nach dem COMMIT einen Abruf im Worker
 * ein (./fetch.ts, SSRF-Schutz in ./fetch-http.ts); der darf einen
 * automatischen Titel verbessern bzw. eine leere Beschreibung füllen — nie
 * einen von einer Person gesetzten Titel.
 *
 * Keine Versionstabelle (Links sind klein, Änderungen stehen im AuditLog);
 * `version` zählt nur hoch, damit `baseVersion` Konflikte erkennt.
 */
import type { Bookmark } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { atLeast, readableWhereAtPlaces, requireContentRole, requireEntryRole, type Actor, type MemberRole } from "@/lib/access";
import { audit } from "@/lib/audit";
import type { ListPlaces, PlacesPage } from "@/lib/content/list-places";
import { archivedFilterInput, entryArchivedWhere, type ArchivedFilter } from "@/lib/content/archive-filter";
import { ArchivedEntryError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";
import { moveIndex, removeIndex, requestIndex } from "@/lib/rag/indexing";
import { parseTagList, TAGS_PER_SOURCE_MAX } from "@/lib/tags/normalize";
import { addTagsInTx, syncTextTags, taggedIdsWhere } from "@/lib/tags/service";
import { andIds, inboxIdsWhere, type InboxStatus } from "@/lib/inbox/service";
import { publish } from "@/lib/realtime/events";
import { auditPublicSharesOnDelete, endPublicSharesOnMove } from "@/lib/shares/service";

import { bulkDetails, crossesProject, lockAtPlace, moveDetails, resolveCrossProjectTarget, type MoveOptions, type MovePlan } from "@/lib/content/move";

import { publishBookmarkMoved } from "./events";
import { requestBookmarkFetchIfEnabled } from "./fetch";
import { BOOKMARK_URL_MAX, BookmarkUrlError, normalizeBookmarkUrl, titleFromUrl } from "./url";
import { youtubeVideoId } from "./youtube";
import { chooseBookmarkTitle, isGenericTitle } from "./title";

export const BOOKMARK_TITLE_MAX = 200;
export const BOOKMARK_DESCRIPTION_MAX = 2000;
/** Höchstens so viele Links liefert eine Liste (Filter statt Blättern). */
export const BOOKMARK_LIST_MAX = 500;

const id = z.string().min(1).max(100);

const url = z
  .string()
  .max(BOOKMARK_URL_MAX * 2, "Adresse ist zu lang.")
  .transform((s, ctx) => {
    try {
      return normalizeBookmarkUrl(s);
    } catch (err) {
      ctx.addIssue({ code: "custom", message: err instanceof BookmarkUrlError ? err.message : "Adresse ist ungültig." });
      return z.NEVER;
    }
  });
/** Leer = aus der Adresse bilden. */
const title = z.string().trim().max(BOOKMARK_TITLE_MAX, `Titel ist zu lang (höchstens ${BOOKMARK_TITLE_MAX} Zeichen).`);
const description = z
  .string()
  .max(BOOKMARK_DESCRIPTION_MAX, `Beschreibung ist zu lang (höchstens ${BOOKMARK_DESCRIPTION_MAX} Zeichen).`)
  .transform((s) => s.replace(/\r\n?/g, "\n").trim());

export const createBookmarkInput = z.object({
  projectId: id,
  /** null/fehlend = direkt am Projekt. */
  topicId: id.nullish(),
  url,
  title: title.optional(),
  description: description.default(""),
  /**
   * Titel, den die teilende App mitgab (fremder Text, oft nur ihr Name):
   * nur Kandidat für die automatische Titelwahl, wenn `title` leer ist.
   */
  sharedTitle: z.string().max(2000).optional(),
  /**
   * Doppelte Adresse am selben Ort ist nicht verboten, wird aber erkannt:
   * ohne `allowDuplicate` → DuplicateBookmarkError mit dem vorhandenen Link.
   */
  allowDuplicate: z.boolean().optional(),
  /** Stichworte von Hand (lib/tags); „#wort“ in der Beschreibung kommt ohnehin dazu. */
  tags: z.array(z.string().max(200)).max(TAGS_PER_SOURCE_MAX).optional(),
});
export type CreateBookmarkInput = z.input<typeof createBookmarkInput>;

export const updateBookmarkInput = z.object({
  url: url.optional(),
  /** "" = aus der (neuen) Adresse bilden. */
  title: title.optional(),
  description: description.optional(),
  /** Stand, auf dem die Änderung beruht; veraltet → ConflictError. */
  baseVersion: z.number().int().positive().optional(),
});
export type UpdateBookmarkInput = z.input<typeof updateBookmarkInput>;

export const listBookmarksInput = z.object({
  /** Einfacher Textfilter über Titel, Beschreibung und Adresse. */
  query: z.string().trim().max(200).default(""),
  limit: z.number().int().min(1).max(BOOKMARK_LIST_MAX).default(BOOKMARK_LIST_MAX),
  /** Archivierte Links (Regel 7b): Standard ausgelassen. */
  archived: archivedFilterInput,
});

/** og:site_name aus den gespeicherten Eckdaten der Zielseite (fremder Text). */
export function siteNameOf(contentMeta: unknown): string | null {
  if (!contentMeta || typeof contentMeta !== "object" || Array.isArray(contentMeta)) return null;
  const v = (contentMeta as Record<string, unknown>).siteName;
  return typeof v === "string" ? v : null;
}

/**
 * Darf der Titel automatisch ersetzt werden? Ja, wenn er als automatisch
 * gemerkt ist, leer ist oder (Bestand von vor dem Merkmal) genau dem alten
 * Titel aus der Adresse entspricht.
 */
export function isAutoTitle(b: Pick<Bookmark, "title" | "url" | "titleAuto">): boolean {
  return b.titleAuto || !b.title.trim() || b.title === titleFromUrl(b.url, BOOKMARK_TITLE_MAX);
}

type TitleBasis = Pick<Bookmark, "title" | "url" | "description" | "contentTitle" | "contentMeta" | "fetchState">;

/**
 * Automatischer Titel aus dem Gespeicherten (Seitentitel nur nach
 * erfolgreichem Abruf, Seitenname, Beschreibung, Adresse). Ein
 * nichtssagender bisheriger Titel („Reddit“) liefert nur noch die Marke für
 * den Vorsatz; ein aussagekräftiger zählt hier nicht — sonst bliebe ein
 * geleerter eigener Titel einfach stehen.
 */
function autoTitleFromStored(b: TitleBasis): string {
  const siteName = siteNameOf(b.contentMeta);
  return chooseBookmarkTitle({
    url: b.url,
    pageTitle: b.fetchState === "FETCHED" ? b.contentTitle : null,
    siteName,
    sharedTitle: isGenericTitle(b.title, b.url, siteName) ? b.title : null,
    sharedText: b.description,
  }).title;
}

/**
 * Titelvorschlag für einen vorhandenen Link mit nichtssagendem Titel (auch
 * Bestand mit altem Titel aus der Adresse) — oder null. Aussagekräftige
 * Titel, eigene wie automatische, bekommen keinen Vorschlag; automatische
 * verbessert ohnehin der nächste Abruf. „Übernehmen“ setzt den Titel leer,
 * der Dienst wählt dann genau diesen Vorschlag (`autoTitleFromStored`).
 */
export function suggestedBookmarkTitle(b: TitleBasis): string | null {
  if (!isGenericTitle(b.title, b.url, siteNameOf(b.contentMeta))) return null;
  const s = autoTitleFromStored(b);
  return s !== b.title ? s : null;
}

/** Vorhandener Link mit derselben Adresse am selben Ort. */
export class DuplicateBookmarkError extends ConflictError {
  constructor(readonly existing: { id: string; title: string }) {
    super(`Diese Adresse ist hier schon gespeichert („${existing.title}“).`);
  }
}

type UserRef = { email: string; name: string | null } | null;

export type BookmarkSummary = Pick<Bookmark, "id" | "projectId" | "topicId" | "url" | "title" | "description" | "version" | "archivedAt" | "createdAt" | "updatedAt" | "fetchState"> & {
  createdBy: UserRef;
  updatedBy: UserRef;
};

export type BookmarkDetail = Bookmark & {
  /** Wirksame Rolle des Akteurs am Ort des Links. */
  role: MemberRole;
  canEdit: boolean;
  createdBy: UserRef;
  updatedBy: UserRef;
};

const userSelect = { select: { email: true, name: true } } as const;
const summarySelect = {
  id: true,
  projectId: true,
  topicId: true,
  url: true,
  title: true,
  description: true,
  version: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
  fetchState: true,
  createdBy: userSelect,
  updatedBy: userSelect,
} as const;

async function loadOr404(bookmarkId: string, db: Db = prisma) {
  const b = await db.bookmark.findUnique({ where: { id: bookmarkId } });
  if (!b) throw new NotFoundError("Link nicht gefunden.");
  return b;
}

/** Link laden und Recht prüfen; Unsichtbares → NotFoundError. Über VIEWER sperrt auch das eigene Archiv (Regel 7b). */
async function requireBookmark(actor: Actor, bookmarkId: string, min: MemberRole) {
  const bookmark = await loadOr404(id.parse(bookmarkId));
  const role = await requireEntryRole(actor, bookmark, min);
  return { bookmark, role };
}

function auditBase(b: Pick<Bookmark, "id" | "projectId" | "topicId">) {
  return { entityType: "Bookmark", entityId: b.id, projectId: b.projectId, topicId: b.topicId };
}

function eventData(b: Pick<Bookmark, "id" | "projectId" | "topicId">) {
  return { bookmarkId: b.id, projectId: b.projectId, topicId: b.topicId };
}

/**
 * Links an einem Ort: `topicId` gesetzt = Links des Topics, sonst die direkt
 * am Projekt. Neueste Änderung zuerst; optional nach Text gefiltert.
 */
export async function listBookmarks(
  actor: Actor,
  place: { projectId: string; topicId?: string | null },
  opts: z.input<typeof listBookmarksInput> = {},
): Promise<BookmarkSummary[]> {
  const input = listBookmarksInput.parse(opts);
  await requireContentRole(actor, place, "VIEWER");
  return prisma.bookmark.findMany({
    where: { projectId: place.projectId, topicId: place.topicId ?? null, ...queryFilter(input.query), ...entryArchivedWhere(input.archived) },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: input.limit,
    select: summarySelect,
  });
}

/** Zahl der archivierten Links an einem Ort (Zugang „Archiv (n)“). Leserecht wie `listBookmarks`. */
export async function countArchivedBookmarks(actor: Actor, place: { projectId: string; topicId?: string | null }): Promise<number> {
  await requireContentRole(actor, place, "VIEWER");
  return prisma.bookmark.count({ where: { projectId: place.projectId, topicId: place.topicId ?? null, archivedAt: { not: null } } });
}

/** Einfacher Textfilter über Titel, Beschreibung und Adresse (leer = alle). */
function queryFilter(q: string) {
  if (!q) return {};
  return {
    AND: [
      {
        OR: [
          { title: { contains: q, mode: "insensitive" as const } },
          { description: { contains: q, mode: "insensitive" as const } },
          { url: { contains: q, mode: "insensitive" as const } },
        ],
      },
    ],
  };
}

/**
 * Links an mehreren Orten eines Projekts in einer Abfrage, sortiert wie
 * `listBookmarks` und geblättert in der Datenbank (MCP `list_links`).
 * Rechte wie `listBookmarks` je Ort (`readableWhereAtPlaces`). Anders als
 * dort ohne Obergrenze je Ort — geblättert wird über `skip`/`take`.
 */
export async function listBookmarksAtPlaces(
  actor: Actor,
  places: ListPlaces,
  opts: { query?: string; tags?: readonly string[]; inbox?: InboxStatus; archived?: ArchivedFilter } = {},
): Promise<PlacesPage<BookmarkSummary>> {
  const q = listBookmarksInput.shape.query.parse(opts.query ?? "");
  if (places.topicIds.length === 0) return { items: [], total: 0 };
  // Der Ortsfilter bringt sein eigenes OR mit; der Textfilter steht deshalb unter AND.
  const ids = andIds(await taggedIdsWhere("BOOKMARK", opts.tags), await inboxIdsWhere("link", places.projectId, places.topicIds, opts.inbox));
  const where = { ...(await readableWhereAtPlaces(actor, places.projectId, places.topicIds)), ...queryFilter(q), ...ids, ...entryArchivedWhere(opts.archived) };
  const [items, total] = await Promise.all([
    prisma.bookmark.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: places.skip, take: places.take, select: summarySelect }),
    prisma.bookmark.count({ where }),
  ]);
  return { items, total };
}

export async function getBookmark(actor: Actor, bookmarkId: string): Promise<BookmarkDetail> {
  // Link samt Autoren in einer Abfrage; zurück kommt er erst nach der Rechteprüfung.
  const bookmark = await prisma.bookmark.findUnique({ where: { id: id.parse(bookmarkId) }, include: { createdBy: userSelect, updatedBy: userSelect } });
  if (!bookmark) throw new NotFoundError("Link nicht gefunden.");
  const role = await requireContentRole(actor, { projectId: bookmark.projectId, topicId: bookmark.topicId }, "VIEWER");
  // Archivierter Link (Regel 7b): lesbar, aber für niemanden bearbeitbar.
  return { ...bookmark, role, canEdit: atLeast(role, "EDITOR") && bookmark.archivedAt === null };
}

/** Vorhandene Links mit genau dieser (normalisierten) Adresse am Ort — ohne Rechteprüfung, nur intern. */
async function findSameUrl(place: { projectId: string; topicId: string | null }, normalized: string) {
  return prisma.bookmark.findFirst({
    where: { projectId: place.projectId, topicId: place.topicId, url: normalized },
    orderBy: { createdAt: "asc" },
    select: { id: true, title: true },
  });
}

export async function createBookmark(actor: Actor, raw: CreateBookmarkInput): Promise<Bookmark> {
  const input = createBookmarkInput.parse(raw);
  const tags = parseTagList(input.tags ?? []);
  const place = { projectId: input.projectId, topicId: input.topicId ?? null };
  await requireContentRole(actor, place, "EDITOR");
  if (!input.allowDuplicate) {
    const existing = await findSameUrl(place, input.url);
    if (existing) throw new DuplicateBookmarkError(existing);
  }
  const bookmark = await prisma.$transaction(async (tx) => {
    const b = await tx.bookmark.create({
      data: {
        projectId: place.projectId,
        topicId: place.topicId,
        url: input.url,
        title: input.title || chooseBookmarkTitle({ url: input.url, sharedTitle: input.sharedTitle, sharedText: input.description }).title,
        titleAuto: !input.title,
        description: input.description,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await addTagsInTx(tx, "BOOKMARK", b, tags);
    await syncTextTags(tx, "BOOKMARK", b, b.description);
    await audit({ actor, action: "bookmark.create", ...auditBase(b), details: { title: b.title, url: b.url, ...(tags.length ? { tags: tags.map((t) => t.name) } : {}) } }, tx);
    await publish("bookmark.created", eventData(b), tx);
    return b;
  });
  await requestIndex("BOOKMARK", bookmark.id);
  // Zielseite abrufen, falls in der Administration eingeschaltet (./fetch.ts).
  await requestBookmarkFetchIfEnabled(bookmark.id);
  return bookmark;
}

export type UpdateBookmarkResult = { bookmark: Bookmark; changed: boolean };

/** Ändert Adresse, Titel und/oder Beschreibung. Ohne Änderung bleibt die Version gleich. */
export async function updateBookmark(actor: Actor, bookmarkId: string, raw: UpdateBookmarkInput): Promise<UpdateBookmarkResult> {
  const input = updateBookmarkInput.parse(raw);
  await requireBookmark(actor, bookmarkId, "EDITOR");
  const result = await prisma.$transaction(async (tx) => {
    // Zeile sperren: gleichzeitige Änderungen bekommen fortlaufende Versionen.
    await tx.$executeRaw`SELECT 1 FROM "Bookmark" WHERE "id" = ${bookmarkId} FOR UPDATE`;
    const current = await loadOr404(bookmarkId, tx);
    // Gleichzeitig archiviert (Zeile ist gesperrt, der Stand hier zählt).
    if (current.archivedAt) throw new ArchivedEntryError();
    if (input.baseVersion !== undefined && input.baseVersion !== current.version) {
      throw new ConflictError("Der Link wurde inzwischen geändert. Bitte neu laden und die Änderung erneut vornehmen.");
    }
    const nextUrl = input.url ?? current.url;
    const nextDescription = input.description ?? current.description;
    const urlChanged = nextUrl !== current.url;
    // Titel: leer = automatisch wählen; unverändert übernommen (das Formular
    // schickt ihn immer mit) = Merkmal bleibt, bei neuer Adresse wird ein
    // automatischer Titel neu gewählt; sonst ist es ein eigener Titel.
    const auto = () =>
      urlChanged
        ? chooseBookmarkTitle({ url: nextUrl, sharedText: nextDescription }).title
        : autoTitleFromStored({ ...current, description: nextDescription });
    let nextTitle = current.title;
    let nextTitleAuto = current.titleAuto;
    if (input.title === "") {
      nextTitle = auto();
      nextTitleAuto = true;
    } else if (input.title !== undefined && input.title !== current.title) {
      nextTitle = input.title;
      nextTitleAuto = false;
    } else if (urlChanged && isAutoTitle(current)) {
      nextTitle = auto();
      nextTitleAuto = true;
    }
    if (!urlChanged && nextTitle === current.title && nextTitleAuto === current.titleAuto && nextDescription === current.description) {
      return { bookmark: current, changed: false, urlChanged: false };
    }
    const b = await tx.bookmark.update({
      where: { id: bookmarkId },
      data: {
        url: nextUrl,
        title: nextTitle,
        titleAuto: nextTitleAuto,
        description: nextDescription,
        version: current.version + 1,
        updatedById: actor.userId,
        // Neue Adresse: Der Abruf gehörte zur alten — verwerfen (danach neu abrufen, falls eingeschaltet).
        ...(urlChanged
          ? {
              fetchState: "NEVER" as const,
              fetchedAt: null,
              fetchError: null,
              finalUrl: null,
              contentType: null,
              contentTitle: null,
              contentDescription: null,
              contentText: null,
            }
          : {}),
      },
    });
    // Anderes Video (oder kein Video mehr): das YouTube-Transkript gehörte zum alten.
    if (nextDescription !== current.description) await syncTextTags(tx, "BOOKMARK", b, nextDescription);
    if (urlChanged) await tx.bookmarkTranscript.deleteMany({ where: { bookmarkId, videoId: { not: youtubeVideoId(nextUrl) ?? "" } } });
    await audit(
      {
        actor,
        action: "bookmark.update",
        ...auditBase(b),
        details: {
          version: b.version,
          title: b.title,
          ...(urlChanged ? { fromUrl: current.url, toUrl: b.url } : {}),
          ...(nextDescription !== current.description ? { description: true } : {}),
        },
      },
      tx,
    );
    await publish("bookmark.updated", eventData(b), tx);
    return { bookmark: b, changed: true, urlChanged };
  });
  if (result.changed) await requestIndex("BOOKMARK", bookmarkId);
  if (result.urlChanged) await requestBookmarkFetchIfEnabled(bookmarkId);
  return { bookmark: result.bookmark, changed: result.changed };
}

export async function deleteBookmark(actor: Actor, bookmarkId: string): Promise<void> {
  const { bookmark } = await requireBookmark(actor, bookmarkId, "EDITOR");
  await prisma.$transaction(async (tx) => {
    await auditPublicSharesOnDelete(tx, "BOOKMARK", bookmark.id, actor);
    await tx.bookmark.delete({ where: { id: bookmark.id } });
    await removeIndex("BOOKMARK", bookmark.id, tx);
    await audit({ actor, action: "bookmark.delete", ...auditBase(bookmark), details: { title: bookmark.title, url: bookmark.url } }, tx);
    await publish("bookmark.deleted", eventData(bookmark), tx);
  });
}

/**
 * Prüfungen des Verschiebens ohne Änderung — gemeinsam für `moveBookmark`
 * und die Vorschau des Sammel-Verschiebens (lib/content/move-many.ts).
 * `to` null = liegt schon dort.
 */
export async function planBookmarkMove(actor: Actor, bookmarkId: string, target: { topicId: string | null; projectId?: string | null }): Promise<MovePlan<Bookmark>> {
  const { bookmark } = await requireBookmark(actor, bookmarkId, "EDITOR");
  const from = { projectId: bookmark.projectId, topicId: bookmark.topicId };
  if (crossesProject(from, target)) return { item: bookmark, from, to: await resolveCrossProjectTarget(actor, target) };
  const topicId = target.topicId ? id.parse(target.topicId) : null;
  if (topicId === bookmark.topicId) return { item: bookmark, from, to: null };
  if (topicId) {
    const t = await prisma.topic.findUnique({ where: { id: topicId }, select: { projectId: true } });
    if (!t || t.projectId !== bookmark.projectId) throw new ValidationError("Ziel-Topic gehört nicht zu diesem Projekt.");
  }
  await requireContentRole(actor, { projectId: bookmark.projectId, topicId }, "EDITOR");
  return { item: bookmark, from, to: { projectId: bookmark.projectId, topicId } };
}

/**
 * Verschiebt den Link in ein anderes Topic desselben Projekts (`topicId`
 * null = direkt ans Projekt) oder — mit `projectId` — in ein anderes
 * Projekt (lib/content/move.ts). Braucht EDITOR am alten UND am neuen Ort;
 * die Chunks wechseln in derselben Transaktion mit (Rechtefilter der
 * Suche). Abgerufener Seitentext steht in der Zeile selbst und wandert mit.
 * Dieselbe Adresse am Ziel ist erlaubt (wie beim Anlegen nur ein Hinweis,
 * kein Verbot).
 */
export async function moveBookmark(
  actor: Actor,
  bookmarkId: string,
  target: { topicId: string | null; projectId?: string | null },
  opts: MoveOptions = {},
): Promise<Bookmark> {
  const { item: bookmark, from, to: planned } = await planBookmarkMove(actor, bookmarkId, target);
  if (!planned) return bookmark;
  const to = planned;
  const moved = await prisma.$transaction(async (tx) => {
    await lockAtPlace(tx, "bookmark", bookmark.id, from, opts);
    // Anderer Ort = einsortiert: der Gesichtet-Vermerk des Eingangs verfällt (lib/inbox).
    const b = await tx.bookmark.update({
      where: { id: bookmark.id },
      data: { projectId: to.projectId, topicId: to.topicId, updatedById: actor.userId, inboxReviewedAt: null, inboxReviewedById: null },
    });
    await moveIndex("BOOKMARK", bookmark.id, to, tx);
    // Öffentliche Links erlöschen: am neuen Ort liest eine andere Leserschaft mit (lib/shares).
    await endPublicSharesOnMove(tx, "BOOKMARK", bookmark.id, actor);
    await audit({ actor, action: "bookmark.move", ...auditBase(b), details: moveDetails(from, to, bulkDetails(opts)) }, tx);
    await publishBookmarkMoved(bookmark.id, from, b, tx);
    return b;
  });
  await requestIndex("BOOKMARK", bookmark.id);
  return moved;
}
