/**
 * Notizen (Markdown) mit Versionen — Dienste mit Akteur.
 *
 * Jede Funktion prüft über lib/access (lesen: VIEWER, ändern/löschen:
 * EDITOR am Ort der Notiz), validiert mit zod, schreibt einen AuditLog-
 * Eintrag in derselben Transaktion und stößt nach dem COMMIT die
 * Indexierung an. Genutzt von Server Actions und (später) MCP.
 *
 * Versionen: Jede Speicherung mit geändertem Titel/Inhalt erzeugt eine
 * NoteVersion; die aktuelle Fassung ist immer auch als Version vorhanden
 * (Note.version = Nummer der neuesten). Wiederherstellen legt eine NEUE
 * Version mit dem alten Stand an — nichts geht verloren. Automatisch
 * gespeicherte Stände des Editors werden zusammengefasst (siehe saveNote).
 */
import type { Note, Prisma } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { atLeast, readableWhere, readableWhereAtPlaces, requireContentRole, requireEntryRole, type Actor, type MemberRole } from "@/lib/access";
import { audit, auditAutosave } from "@/lib/audit";
import { ArchivedEntryError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";
import { moveIndex, removeIndex, requestIndex } from "@/lib/rag/indexing";
import { publish } from "@/lib/realtime/events";
// Aufgaben-Index (lib/tasks): je ein Aufruf in der Transaktion von Anlegen, Speichern, Verschieben.
import { publishLinksOfMovedNote } from "@/lib/tasks/events";
import { syncNoteTasks } from "@/lib/tasks/sync";
import { auditPublicSharesOnDelete, endPublicSharesOnMove } from "@/lib/shares/service";
import { parseTagList, TAGS_PER_SOURCE_MAX } from "@/lib/tags/normalize";
import { addTagsInTx, syncTextTags, taggedIdsWhere } from "@/lib/tags/service";
import { inboxListWhere, type InboxStatus } from "@/lib/inbox/service";
import { LIST_PAGE_SIZE, readPage, type ListPage } from "@/lib/pages";

import { entryArchivedWhere, type ArchivedFilter } from "./archive-filter";
import { publishNoteMoved } from "./events";
import { onePlace, type ListPlaces, type PlacesPage } from "./list-places";
import { bulkDetails, crossesProject, lockAtPlace, moveDetails, resolveCrossProjectTarget, type MoveOptions, type MovePlan, type MoveTarget } from "./move";
import { syncNoteReferences } from "./references";

export const NOTE_TITLE_MAX = 200;
export const NOTE_CONTENT_MAX = 1_000_000;

const title = z.string().trim().min(1, "Titel fehlt.").max(NOTE_TITLE_MAX, `Titel ist zu lang (höchstens ${NOTE_TITLE_MAX} Zeichen).`);
const content = z.string().max(NOTE_CONTENT_MAX, "Notiz ist zu lang.").transform((s) => s.replace(/\r\n?/g, "\n"));
const id = z.string().min(1).max(100);

export const createNoteInput = z.object({
  projectId: id,
  /** null/fehlend = direkt am Projekt. */
  topicId: id.nullish(),
  title,
  content: content.default(""),
  /** Kästchen als Checkliste führen (nicht unter „Aufgaben“), siehe `setNoteChecklist`. */
  checklist: z.boolean().optional(),
  /** Stichworte von Hand (lib/tags); „#wort“ im Inhalt kommt ohnehin dazu. */
  tags: z.array(z.string().max(200)).max(TAGS_PER_SOURCE_MAX).optional(),
});
export type CreateNoteInput = z.input<typeof createNoteInput>;

export const updateNoteInput = z.object({
  title: title.optional(),
  content: content.optional(),
  /**
   * Version, auf der die Änderung beruht. Ist die Notiz inzwischen weiter,
   * wird mit ConflictError abgebrochen (kein stilles Überschreiben).
   */
  baseVersion: z.number().int().positive().optional(),
  /**
   * Automatisch gespeichert (Editor, Schreibpause). Darf die letzte
   * automatische Version desselben Autors ersetzen; wirkt nur bei
   * Web-Sitzungen. Fehlt/false = explizit (immer eine feste Version).
   */
  autosave: z.boolean().optional(),
});
export type UpdateNoteInput = z.input<typeof updateNoteInput>;

/** Höchstgröße einer Speicheranfrage des Editors (1 Mio. Zeichen UTF-8 + JSON-Rahmen). */
export const NOTE_SAVE_REQUEST_MAX_BYTES = 4 * NOTE_CONTENT_MAX + 64 * 1024;

/** Zeitfenster, in dem automatische Stände die letzte Version ersetzen (ab deren Anlage). */
export const NOTE_AUTOSAVE_COALESCE_MS = 10 * 60_000;
/** Automatische Stände stellen die Indexierung so verzögert ein (gesammelt, Suche hinkt höchstens so lange nach). */
export const NOTE_AUTOSAVE_INDEX_DELAY_MS = 20_000;

export type NoteSummary = Pick<Note, "id" | "projectId" | "topicId" | "title" | "version" | "checklist" | "archivedAt" | "createdAt" | "updatedAt">;

const SUMMARY_SELECT = { id: true, projectId: true, topicId: true, title: true, version: true, checklist: true, archivedAt: true, createdAt: true, updatedAt: true } as const;

export type NoteDetail = Note & {
  /** Wirksame Rolle des Akteurs am Ort der Notiz. */
  role: MemberRole;
  canEdit: boolean;
  createdBy: { email: string; name: string | null } | null;
  updatedBy: { email: string; name: string | null } | null;
};

async function loadNoteOr404(noteId: string, db: Db = prisma) {
  const note = await db.note.findUnique({ where: { id: noteId } });
  if (!note) throw new NotFoundError("Notiz nicht gefunden.");
  return note;
}

/**
 * Notiz laden und Recht prüfen; Unsichtbares → NotFoundError. Über `min`
 * VIEWER sperrt auch das eigene Archiv der Notiz (Regel 7b,
 * `requireEntryRole`) — so sind Speichern, Abhaken, Checkliste, Löschen,
 * Verschieben und Wiederherstellen von Versionen an einer Stelle gedeckt.
 */
async function requireNote(actor: Actor, noteId: string, min: MemberRole) {
  const note = await loadNoteOr404(id.parse(noteId));
  const role = await requireEntryRole(actor, note, min);
  return { note, role };
}

function auditBase(note: Pick<Note, "id" | "projectId" | "topicId">) {
  return { entityType: "Note", entityId: note.id, projectId: note.projectId, topicId: note.topicId };
}

/**
 * Eine Seite der Notizen an einem Ort: `topicId` gesetzt = Notizen des
 * Topics, sonst die direkt am Projekt (ohne Topic). Neueste zuerst.
 * Archivierte (Regel 7b) standardmäßig nicht (`archived`: exclude | only |
 * include); `inbox` nur an einem Eingang (sonst leer). Abfrage und Rechte
 * wie `listNotesAtPlaces`.
 */
export async function pageNotes(
  actor: Actor,
  place: { projectId: string; topicId?: string | null },
  opts: { page?: number; archived?: ArchivedFilter; inbox?: InboxStatus } = {},
): Promise<ListPage<NoteSummary>> {
  return readPage(opts.page ?? 1, LIST_PAGE_SIZE, (w) => listNotesAtPlaces(actor, onePlace(place, w), { archived: opts.archived, inbox: opts.inbox }));
}

/** Zahl der archivierten Notizen an einem Ort (Zugang „Archiv (n)“). Leserecht wie `pageNotes`. */
export async function countArchivedNotes(actor: Actor, place: { projectId: string; topicId?: string | null }): Promise<number> {
  await requireContentRole(actor, place, "VIEWER");
  return prisma.note.count({ where: { projectId: place.projectId, topicId: place.topicId ?? null, archivedAt: { not: null } } });
}

/**
 * Notizen an mehreren Orten eines Projekts in einer Abfrage, neueste
 * Änderung zuerst (bei gleicher Zeit nach Id), sortiert und geblättert in
 * der Datenbank. Rechte: VIEWER je Ort (`readableWhereAtPlaces`).
 */
export async function listNotesAtPlaces(
  actor: Actor,
  places: ListPlaces,
  opts: { tags?: readonly string[]; inbox?: InboxStatus; archived?: ArchivedFilter } = {},
): Promise<PlacesPage<NoteSummary>> {
  if (places.topicIds.length === 0) return { items: [], total: 0 };
  // Stichwort- und Eingang-Filter (lib/tags, lib/inbox) stehen unter AND: immer nur als Schnittmenge mit den lesbaren Orten.
  const where: Prisma.NoteWhereInput = {
    ...(await readableWhereAtPlaces(actor, places.projectId, places.topicIds)),
    ...entryArchivedWhere(opts.archived),
    AND: [(await taggedIdsWhere("NOTE", opts.tags)) ?? {}, (await inboxListWhere("note", places.projectId, places.topicIds, opts.inbox)) ?? {}],
  };
  const [items, total] = await Promise.all([
    prisma.note.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      skip: places.skip,
      take: places.take,
      select: SUMMARY_SELECT,
    }),
    prisma.note.count({ where }),
  ]);
  return { items, total };
}

export type NoteLinkCandidate = {
  id: string;
  title: string;
  projectId: string;
  projectSlug: string;
  projectName: string;
  topicSlug: string | null;
  topicName: string | null;
};

/**
 * Notizen nach Titel für „Notiz verlinken“ im Editor: nur, was der Akteur
 * lesen darf (Filter aus lib/access), Treffer im angegebenen Projekt zuerst,
 * sonst zuletzt geänderte zuerst. Leere Suche = zuletzt geänderte.
 */
export async function searchNoteTitles(actor: Actor, raw: { query?: string; projectId?: string | null; limit?: number }): Promise<NoteLinkCandidate[]> {
  const input = z
    .object({ query: z.string().trim().max(200).default(""), projectId: id.nullish(), limit: z.number().int().min(1).max(50).default(20) })
    .parse(raw);
  const readable = await readableWhere(actor);
  const titleFilter = input.query ? { title: { contains: input.query, mode: "insensitive" as const } } : {};
  const select = {
    id: true,
    title: true,
    projectId: true,
    project: { select: { slug: true, name: true } },
    topic: { select: { slug: true, name: true } },
  } as const;
  const here = input.projectId
    ? await prisma.note.findMany({ where: { AND: [readable, titleFilter, { projectId: input.projectId }] }, orderBy: { updatedAt: "desc" }, take: input.limit, select })
    : [];
  const rest =
    here.length < input.limit
      ? await prisma.note.findMany({
          where: { AND: [readable, titleFilter, ...(input.projectId ? [{ projectId: { not: input.projectId } }] : [])] },
          orderBy: { updatedAt: "desc" },
          take: input.limit - here.length,
          select,
        })
      : [];
  return [...here, ...rest].map((n) => ({
    id: n.id,
    title: n.title,
    projectId: n.projectId,
    projectSlug: n.project.slug,
    projectName: n.project.name,
    topicSlug: n.topic?.slug ?? null,
    topicName: n.topic?.name ?? null,
  }));
}

export async function getNote(actor: Actor, noteId: string): Promise<NoteDetail> {
  // Notiz samt Autoren in einer Abfrage; zurück kommt sie erst nach der Rechteprüfung (wie requireNote).
  const author = { select: { email: true, name: true } } as const;
  const note = await prisma.note.findUnique({ where: { id: id.parse(noteId) }, include: { createdBy: author, updatedBy: author } });
  if (!note) throw new NotFoundError("Notiz nicht gefunden.");
  const role = await requireContentRole(actor, { projectId: note.projectId, topicId: note.topicId }, "VIEWER");
  // Archivierte Notiz (Regel 7b): lesbar, aber für niemanden bearbeitbar.
  return { ...note, role, canEdit: atLeast(role, "EDITOR") && note.archivedAt === null };
}

export async function createNote(actor: Actor, raw: CreateNoteInput): Promise<Note> {
  const input = createNoteInput.parse(raw);
  const tags = parseTagList(input.tags ?? []);
  await requireContentRole(actor, { projectId: input.projectId, topicId: input.topicId }, "EDITOR");
  const note = await prisma.$transaction(async (tx) => {
    const n = await tx.note.create({
      data: {
        projectId: input.projectId,
        topicId: input.topicId ?? null,
        title: input.title,
        content: input.content,
        version: 1,
        checklist: input.checklist ?? false,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await tx.noteVersion.create({ data: { noteId: n.id, version: 1, title: n.title, content: n.content, authorId: actor.userId } });
    await syncNoteReferences(tx, n.id, n.content);
    // Erst die ausdrücklich genannten, dann die aus „#wort“ (füllen nur noch freie Plätze).
    await addTagsInTx(tx, "NOTE", n, tags);
    await syncTextTags(tx, "NOTE", n, n.content);
    await audit(
      {
        actor,
        action: "note.create",
        ...auditBase(n),
        details: { title: n.title, ...(n.checklist ? { checklist: true } : {}), ...(tags.length ? { tags: tags.map((t) => t.name) } : {}) },
      },
      tx,
    );
    await publish("note.created", { noteId: n.id, projectId: n.projectId, topicId: n.topicId, version: n.version }, tx);
    await syncNoteTasks(tx, n, { actor });
    return n;
  });
  await requestIndex("NOTE", note.id);
  return note;
}

/** Ändert Titel und/oder Inhalt. Ohne inhaltliche Änderung entsteht keine neue Version. */
export async function updateNote(actor: Actor, noteId: string, raw: UpdateNoteInput): Promise<Note> {
  return (await saveNote(actor, noteId, raw)).note;
}

export type SaveNoteResult = {
  note: Note;
  /** Titel oder Inhalt hat sich geändert (Versionsnummer gestiegen). */
  changed: boolean;
  /** Die letzte (automatische) Version wurde ersetzt statt eine neue anzulegen. */
  coalesced: boolean;
};

/**
 * Wie updateNote, mit Auskunft über das Ergebnis — für den Editor.
 *
 * Automatisch gespeichert (`autosave: true`, nur Web-Sitzung): Ist die
 * letzte Version selbst automatisch gespeichert, vom selben Autor und vor
 * weniger als NOTE_AUTOSAVE_COALESCE_MS ANGELEGT, wird sie ersetzt. Die
 * Versionsnummer steigt trotzdem (die ersetzte Zeile bekommt die neue
 * Nummer), damit `baseVersion` jede Änderung erkennt (zweiter Tab,
 * Live-Hinweis, MCP); in der Versionsliste entstehen dadurch Lücken.
 * Explizites Speichern ohne Änderung macht eine eigene automatische letzte
 * Version zur festen. Das AuditLog folgt derselben Regel: Ein ersetzender
 * Stand schreibt den Eintrag des ersetzten fort. Die Indexierung wird bei
 * automatischen Ständen verzögert eingestellt (ein Job sammelt die Stände
 * der nächsten Sekunden).
 */
export async function saveNote(actor: Actor, noteId: string, raw: UpdateNoteInput): Promise<SaveNoteResult> {
  const input = updateNoteInput.parse(raw);
  await requireNote(actor, noteId, "EDITOR");
  // Zusammenfassen nur für Menschen im Editor — API-Keys (MCP) legen immer fest an.
  const autosave = Boolean(input.autosave) && actor.kind === "session";
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    // Zeile sperren: gleichzeitige Speicherungen bekommen fortlaufende Versionen.
    await tx.$executeRaw`SELECT 1 FROM "Note" WHERE "id" = ${noteId} FOR UPDATE`;
    const current = await loadNoteOr404(noteId, tx);
    // Gleichzeitig archiviert (Zeile ist gesperrt, der Stand hier zählt).
    if (current.archivedAt) throw new ArchivedEntryError();
    if (input.baseVersion !== undefined && input.baseVersion !== current.version) {
      throw new ConflictError("Die Notiz wurde inzwischen geändert. Bitte neu laden und die Änderung erneut vornehmen.");
    }
    const nextTitle = input.title ?? current.title;
    const nextContent = input.content ?? current.content;
    if (nextTitle === current.title && nextContent === current.content) {
      if (!input.autosave) {
        await tx.noteVersion.updateMany({
          where: { noteId, version: current.version, autosave: true, authorId: actor.userId },
          data: { autosave: false },
        });
      }
      return { note: current, changed: false, coalesced: false };
    }
    const version = current.version + 1;
    const note = await tx.note.update({
      where: { id: noteId },
      data: { title: nextTitle, content: nextContent, version, updatedById: actor.userId },
    });
    // Verweise für „Verwendet in“ — auch automatisch gespeicherte Stände zählen.
    if (nextContent !== current.content) {
      await syncNoteReferences(tx, noteId, nextContent);
      // „#wort“ und „Stichworte: …“ im Text (lib/tags) — auch bei automatisch gespeicherten Ständen,
      // Zwischenstände wie „#Beik“ verschwinden beim nächsten Stand wieder.
      await syncTextTags(tx, "NOTE", note, nextContent);
    }
    let coalesced = false;
    if (autosave) {
      const replaced = await tx.noteVersion.updateMany({
        where: {
          noteId,
          version: current.version,
          autosave: true,
          authorId: actor.userId,
          createdAt: { gte: new Date(now.getTime() - NOTE_AUTOSAVE_COALESCE_MS) },
        },
        data: { version, title: nextTitle, content: nextContent, updatedAt: now },
      });
      coalesced = replaced.count === 1;
    }
    if (!coalesced) {
      await tx.noteVersion.create({ data: { noteId, version, title: nextTitle, content: nextContent, authorId: actor.userId, autosave } });
    }
    const entry = { actor, action: "note.update", ...auditBase(note), details: { version, title: nextTitle } };
    if (autosave) await auditAutosave(entry, { replacedVersion: coalesced ? current.version : null, now }, tx);
    else await audit(entry, tx);
    await publish("note.updated", { noteId, projectId: note.projectId, topicId: note.topicId, version }, tx);
    await syncNoteTasks(tx, note, { at: now, actor });
    return { note, changed: true, coalesced };
  });
  if (result.changed) await requestIndex("NOTE", noteId, autosave ? { delayMs: NOTE_AUTOSAVE_INDEX_DELAY_MS } : {});
  return result;
}

/**
 * Notiz als Checkliste führen oder wieder nicht (EDITOR, nicht im
 * archivierten Projekt — lib/access). Eine Eigenschaft der Notiz, kein
 * Inhalt: keine neue Version, `updatedAt` bleibt (er ist auch Bezug der
 * Zeit-Erkennung und Sortierung „zuletzt geändert“). Der Aufgaben-Index
 * bleibt, wie er ist — die Listen filtern über die Notiz (lib/tasks).
 * AuditLog `note.checklist`; `note.updated` mit unveränderter Version lässt
 * offene Aufgabenlisten neu laden (der Editor ignoriert gleiche Versionen).
 */
export async function setNoteChecklist(actor: Actor, noteId: string, checklist: boolean): Promise<{ note: Note; changed: boolean }> {
  const value = z.boolean().parse(checklist);
  const { note } = await requireNote(actor, noteId, "EDITOR");
  if (note.checklist === value) return { note, changed: false };
  const updated = await prisma.$transaction(async (tx) => {
    const n = await tx.note.update({ where: { id: note.id }, data: { checklist: value, updatedAt: note.updatedAt } });
    await audit({ actor, action: "note.checklist", ...auditBase(n), details: { title: n.title, checklist: value } }, tx);
    await publish("note.updated", { noteId: n.id, projectId: n.projectId, topicId: n.topicId, version: n.version }, tx);
    return n;
  });
  return { note: updated, changed: true };
}

export async function deleteNote(actor: Actor, noteId: string): Promise<void> {
  const { note } = await requireNote(actor, noteId, "EDITOR");
  await prisma.$transaction(async (tx) => {
    await auditPublicSharesOnDelete(tx, "NOTE", note.id, actor);
    await tx.note.delete({ where: { id: note.id } });
    await removeIndex("NOTE", note.id, tx);
    await audit({ actor, action: "note.delete", ...auditBase(note), details: { title: note.title } }, tx);
    await publish("note.deleted", { noteId: note.id, projectId: note.projectId, topicId: note.topicId }, tx);
  });
}

/**
 * Prüfungen des Verschiebens ohne Änderung (EDITOR am alten Ort, Ziel wie
 * beim Anlegen): `to` null = liegt schon dort. Gemeinsam für `moveNote` und
 * die Vorschau des Sammel-Verschiebens (lib/content/move-many.ts).
 */
export async function planNoteMove(actor: Actor, noteId: string, target: MoveTarget): Promise<MovePlan<Note>> {
  const { note } = await requireNote(actor, noteId, "EDITOR");
  const from = { projectId: note.projectId, topicId: note.topicId };
  if (crossesProject(from, target)) return { item: note, from, to: await resolveCrossProjectTarget(actor, target) };
  const topicId = target.topicId ? id.parse(target.topicId) : null;
  if (topicId === note.topicId) return { item: note, from, to: null };
  if (topicId) {
    const t = await prisma.topic.findUnique({ where: { id: topicId }, select: { projectId: true } });
    if (!t || t.projectId !== note.projectId) throw new ValidationError("Ziel-Topic gehört nicht zu diesem Projekt.");
  }
  await requireContentRole(actor, { projectId: note.projectId, topicId }, "EDITOR");
  return { item: note, from, to: { projectId: note.projectId, topicId } };
}

/**
 * Verschiebt die Notiz in ein anderes Topic desselben Projekts (`topicId`
 * null = direkt ans Projekt) oder — mit `projectId` — in ein anderes
 * Projekt. Braucht EDITOR am alten UND am neuen Ort; ein fremdes Ziel ohne
 * Schreibrecht gilt als nicht gefunden (lib/content/move.ts). Versionen,
 * Aufgaben, Verweise, Termine und Kurzfassungen hängen an der Id und
 * wandern mit; Suchindex, Audit, Ereignisse und Aufgaben-Abgleich (Zuweisung
 * nach den Mitgliedern des neuen Orts) in derselben Transaktion.
 */
export async function moveNote(actor: Actor, noteId: string, target: MoveTarget, opts: MoveOptions = {}): Promise<Note> {
  const { item: note, from, to } = await planNoteMove(actor, noteId, target);
  if (!to) return note;
  const moved = await prisma.$transaction(async (tx) => {
    await lockAtPlace(tx, "note", note.id, from, opts);
    // Anderer Ort = einsortiert: der Gesichtet-Vermerk des Eingangs verfällt (lib/inbox).
    const n = await tx.note.update({ where: { id: note.id }, data: { projectId: to.projectId, topicId: to.topicId, updatedById: actor.userId, inboxReviewedAt: null, inboxReviewedById: null } });
    await moveIndex("NOTE", note.id, to, tx);
    // Öffentliche Links erlöschen: am neuen Ort liest eine andere Leserschaft mit (lib/shares).
    await endPublicSharesOnMove(tx, "NOTE", note.id, actor);
    await audit({ actor, action: "note.move", ...auditBase(n), details: moveDetails(from, to, bulkDetails(opts)) }, tx);
    await publishNoteMoved(note.id, from, n, tx);
    await publishLinksOfMovedNote(tx, n);
    await syncNoteTasks(tx, n, { actor });
    return n;
  });
  await requestIndex("NOTE", note.id);
  return moved;
}

export type NoteVersionSummary = {
  version: number;
  title: string;
  createdAt: Date;
  /** Letzte Änderung (zusammengefasste automatische Stände: später als createdAt). */
  updatedAt: Date;
  /** Automatisch gespeichert (kann noch durch weitere automatische Stände ersetzt werden). */
  autosave: boolean;
  author: { email: string; name: string | null } | null;
};

/** So viele Versionen zeigt die Versionsseite einer Notiz höchstens (neueste zuerst). */
export const NOTE_VERSIONS_SHOWN = 200;

/**
 * Versionen, neueste zuerst: ab `skip` höchstens `take` (Standard
 * NOTE_VERSIONS_SHOWN), dazu die Gesamtzahl. Ältere Versionen bleiben
 * einzeln lesbar (`getNoteVersion`).
 */
export async function pageNoteVersions(actor: Actor, noteId: string, opts: { skip?: number; take?: number } = {}): Promise<PlacesPage<NoteVersionSummary>> {
  const { note } = await requireNote(actor, noteId, "VIEWER");
  const where = { noteId: note.id };
  const [items, total] = await Promise.all([
    prisma.noteVersion.findMany({
      where,
      orderBy: { version: "desc" },
      skip: opts.skip ?? 0,
      take: opts.take ?? NOTE_VERSIONS_SHOWN,
      select: { version: true, title: true, createdAt: true, updatedAt: true, autosave: true, author: { select: { email: true, name: true } } },
    }),
    prisma.noteVersion.count({ where }),
  ]);
  return { items, total };
}

/** Die neuesten NOTE_VERSIONS_SHOWN Versionen, neueste zuerst. */
export async function listNoteVersions(actor: Actor, noteId: string): Promise<NoteVersionSummary[]> {
  return (await pageNoteVersions(actor, noteId)).items;
}

export async function getNoteVersion(actor: Actor, noteId: string, version: number) {
  const { note } = await requireNote(actor, noteId, "VIEWER");
  const v = await prisma.noteVersion.findUnique({
    where: { noteId_version: { noteId: note.id, version: z.number().int().positive().parse(version) } },
    include: { author: { select: { email: true, name: true } } },
  });
  if (!v) throw new NotFoundError("Version nicht gefunden.");
  return v;
}

/** Stellt eine ältere Version wieder her (als neue Version). */
export async function restoreNoteVersion(actor: Actor, noteId: string, version: number): Promise<Note> {
  const old = await getNoteVersion(actor, noteId, version);
  const current = await loadNoteOr404(noteId);
  const note = await updateNote(actor, noteId, { title: old.title, content: old.content, baseVersion: current.version });
  await audit({ actor, action: "note.restore", ...auditBase(note), details: { restoredVersion: version, newVersion: note.version } });
  return note;
}
