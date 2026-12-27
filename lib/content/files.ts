/**
 * Dateien mit Ordnern und Versionen — Dienste mit Akteur.
 *
 * Rechte über lib/access (lesen: VIEWER, ändern/löschen: EDITOR am Ort der
 * Datei), AuditLog in derselben Transaktion, Indexierung nach dem COMMIT.
 * Der Inhalt liegt inhaltsadressiert in der Ablage (storage.ts); jede
 * Version merkt sich ihren Hash. Inhalte werden erst entfernt, wenn keine
 * Datei und keine Version mehr auf den Hash zeigt.
 *
 * Genutzt von Route-Handlern (Upload/Download), Server Actions und später
 * MCP bzw. Transfer (`createFile` nimmt Buffer oder Stream).
 */
import type { FileEntry, FileVersion, Prisma } from "@/lib/generated/prisma/client";
import type { Readable } from "node:stream";
import { z } from "zod";

import { atLeast, readableWhereAtPlaces, requireContentRole, type Actor, type MemberRole } from "@/lib/access";
import { audit } from "@/lib/audit";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";
import { moveIndex, removeIndex, requestIndex } from "@/lib/rag/indexing";
import { parseTagList, type TagName } from "@/lib/tags/normalize";
import { addTagsInTx, taggedIdsWhere } from "@/lib/tags/service";
import { inboxListWhere, type InboxStatus } from "@/lib/inbox/service";
import { LIST_PAGE_SIZE, readPage, type ListPage } from "@/lib/pages";
import { publish } from "@/lib/realtime/events";
import { auditPublicSharesOnDelete, endPublicSharesOnMove } from "@/lib/shares/service";
import { autoTranscribe } from "@/lib/transcription/service";

import { publishFileMoved } from "./events";
import { onePlace, type ListPlaces, type PlacesPage } from "./list-places";
import { bulkDetails, crossesProject, lockAtPlace, moveDetails, resolveCrossProjectTarget, type MoveOptions, type MovePlan } from "./move";

import { guessMimeType } from "./mime";
import { normalizeFileName, normalizeFolder } from "./names";
import {
  commitBlob,
  discardBlob,
  lockBlob,
  maxUploadBytes,
  openBlob,
  readBlob,
  removeUnreferencedBlobs,
  stageBlob,
  type BlobSource,
  type StagedBlob,
} from "./storage";

const id = z.string().min(1).max(100);

/**
 * Inhalt eines Uploads: direkt oder als Funktion, die ihn erst NACH der
 * Rechteprüfung beschafft — so geht etwa der Abruf einer fremden Adresse
 * (MCP `url`, ./url-upload.ts) erst hinaus, wenn das Ziel beschreibbar ist.
 */
export type ContentSource = BlobSource | (() => Promise<BlobSource>);

async function resolveSource(content: ContentSource): Promise<BlobSource> {
  return typeof content === "function" ? content() : content;
}

/** Ein schon geöffneter Datenstrom wird geschlossen, wenn er nicht gelesen wird (Rechte, Name). */
function dropSource(content: ContentSource): void {
  if (typeof content === "function" || Buffer.isBuffer(content) || content instanceof Uint8Array) return;
  if ("destroy" in content) content.destroy();
  else void content.cancel().catch(() => undefined);
}

/** Zusätzliche Audit-Angaben zur Herkunft eines Uploads (Adresse, Upload-Ticket). */
export type AuditExtra = Record<string, string | number | boolean | null>;

const FILE_CONFLICT = "Die Datei wurde inzwischen geändert. Bitte neu laden und die Änderung erneut vornehmen.";

export type FileSummary = Pick<FileEntry, "id" | "projectId" | "topicId" | "name" | "folder" | "mimeType" | "size" | "version" | "createdAt" | "updatedAt">;

export type FileVersionSummary = Pick<FileVersion, "version" | "name" | "mimeType" | "size" | "sha256" | "createdAt"> & {
  author: { email: string; name: string | null } | null;
};

/** So viele Versionen zeigen Dateiseite und MCP `get_file` höchstens (neueste zuerst). */
export const FILE_VERSIONS_SHOWN = 200;

const versionNumber = z.number().int().positive().max(2_147_483_647);

const fileVersionSelect = { version: true, name: true, mimeType: true, size: true, sha256: true, createdAt: true, author: { select: { email: true, name: true } } } as const;

export type FileDetail = FileEntry & {
  role: MemberRole;
  canEdit: boolean;
  /** Die neuesten Versionen, höchstens FILE_VERSIONS_SHOWN. */
  versions: FileVersionSummary[];
  /** Zahl aller Versionen (größer als `versions.length`, wenn ältere fehlen). */
  versionsTotal: number;
  /** Mit `getFile(…, { version })`: genau diese Version, sonst null (auch wenn es sie nicht gibt). */
  requestedVersion: FileVersionSummary | null;
};

export type CreateFileInput = {
  projectId: string;
  /** null/fehlend = direkt am Projekt. */
  topicId?: string | null;
  /** Ordnerpfad "a/b"; "" = Wurzel. */
  folder?: string;
  name: string;
  /** Vom Client gemeldeter Typ — nur Rückfall, maßgeblich ist die Endung. */
  mimeType?: string | null;
  /** Inhalt als Buffer, Node- oder Web-Stream — oder Funktion, die ihn nach der Rechteprüfung liefert. */
  content: ContentSource;
  /** Abweichendes Größenlimit (Standard MAX_UPLOAD_BYTES). */
  maxBytes?: number;
  /** Zusätzliche Angaben für den AuditLog-Eintrag (Herkunft, z. B. Adresse oder Upload-Ticket). */
  auditDetails?: AuditExtra;
  /** Stichworte (lib/tags), z. B. von MCP `upload_file`. */
  tags?: readonly string[];
};

async function loadFileOr404(fileId: string, db: Db = prisma) {
  const file = await db.fileEntry.findUnique({ where: { id: id.parse(fileId) } });
  if (!file) throw new NotFoundError("Datei nicht gefunden.");
  return file;
}

async function requireFile(actor: Actor, fileId: string, min: MemberRole) {
  const file = await loadFileOr404(fileId);
  const role = await requireContentRole(actor, { projectId: file.projectId, topicId: file.topicId }, min);
  return { file, role };
}

function auditBase(f: Pick<FileEntry, "id" | "projectId" | "topicId">) {
  return { entityType: "FileEntry", entityId: f.id, projectId: f.projectId, topicId: f.topicId };
}

async function assertNameFree(db: Db, place: { projectId: string; topicId: string | null; folder: string }, name: string, exceptId?: string, message?: string) {
  const clash = await db.fileEntry.findFirst({
    where: { projectId: place.projectId, topicId: place.topicId, folder: place.folder, name, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (clash) throw new ConflictError(message ?? `„${name}“ gibt es in diesem Ordner schon.`);
}

const fileSummarySelect = { id: true, projectId: true, topicId: true, name: true, folder: true, mimeType: true, size: true, version: true, createdAt: true, updatedAt: true } as const;

/** Reihenfolge der Dateilisten; die Id nur, damit beim Blättern nichts doppelt oder gar nicht kommt. */
const FILE_ORDER = [{ folder: "asc" }, { name: "asc" }, { id: "asc" }] as const satisfies Prisma.FileEntryOrderByWithRelationInput[];

/**
 * Eine Seite der Dateien an einem Ort (`topicId` gesetzt = Topic, sonst
 * direkt am Projekt). Mit `folder` nur die Dateien genau dieses Ordners;
 * `folders` enthält immer ALLE Ordnerpfade des Orts (für Unterordner).
 * `inbox` nur an einem Eingang (sonst leer).
 */
export async function pageFiles(
  actor: Actor,
  place: { projectId: string; topicId?: string | null },
  opts: { page?: number; folder?: string; inbox?: InboxStatus } = {},
): Promise<ListPage<FileSummary> & { folders: string[] }> {
  await requireContentRole(actor, place, "VIEWER");
  const [page, folders] = await Promise.all([
    readPage(opts.page ?? 1, LIST_PAGE_SIZE, (w) => listFilesAtPlaces(actor, onePlace(place, w), { folder: opts.folder, inbox: opts.inbox })),
    prisma.fileEntry.groupBy({ by: ["folder"], where: { projectId: place.projectId, topicId: place.topicId ?? null } }),
  ]);
  return { ...page, folders: withParentFolders(folders.map((f) => f.folder)) };
}

/** Ordnerpfade samt Elternordnern ("a/b" → auch "a"), sortiert. */
function withParentFolders(folders: Iterable<string>): string[] {
  const all = new Set<string>();
  for (const f of folders) {
    const parts = f.split("/").filter(Boolean);
    for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join("/"));
  }
  return [...all].sort();
}

/**
 * Dateien an mehreren Orten eines Projekts (MCP `list_files`), Ort für
 * Ort nacheinander: Orte in der übergebenen Reihenfolge, darin nach Ordner
 * und Name. Statt jeden Ort ganz zu laden,
 * zählt eine Abfrage die Dateien je Ort, danach werden nur die Orte gelesen,
 * die in den Ausschnitt `skip`/`take` fallen — und dort nur dieser Teil.
 * `folders` (nur ohne `folder`) je Ort, aus einer Abfrage. Rechte: VIEWER je
 * Ort (`readableWhereAtPlaces`).
 */
export async function listFilesAtPlaces(
  actor: Actor,
  places: ListPlaces,
  opts: { folder?: string; tags?: readonly string[]; inbox?: InboxStatus } = {},
): Promise<PlacesPage<FileSummary> & { folders: Map<string | null, string[]> }> {
  const folders = new Map<string | null, string[]>();
  if (places.topicIds.length === 0) return { items: [], total: 0, folders };
  const where = await readableWhereAtPlaces(actor, places.projectId, places.topicIds);
  const folder = opts.folder === undefined ? undefined : normalizeFolder(opts.folder);
  // Stichwort- und Eingang-Filter (lib/tags, lib/inbox) stehen unter AND: immer nur als Schnittmenge mit den lesbaren Orten oben.
  const folderWhere: Prisma.FileEntryWhereInput = {
    ...(folder !== undefined ? { folder } : {}),
    AND: [(await taggedIdsWhere("FILE", opts.tags)) ?? {}, (await inboxListWhere("file", places.projectId, places.topicIds, opts.inbox)) ?? {}],
  };
  const [counts, folderRows] = await Promise.all([
    prisma.fileEntry.groupBy({ by: ["topicId"], where: { ...where, ...folderWhere }, _count: { _all: true } }),
    folder === undefined ? prisma.fileEntry.findMany({ where, distinct: ["topicId", "folder"], select: { topicId: true, folder: true } }) : [],
  ]);
  const countOf = new Map(counts.map((c) => [c.topicId, c._count._all]));
  // Ausschnitt je Ort: Ort für Ort aufaddieren und nur überlappende lesen.
  const reads: Array<{ topicId: string | null; skip: number; take: number }> = [];
  let before = 0;
  const end = places.skip + places.take;
  for (const topicId of places.topicIds) {
    const n = countOf.get(topicId) ?? 0;
    const from = Math.max(places.skip, before);
    const to = Math.min(end, before + n);
    if (to > from) reads.push({ topicId, skip: from - before, take: to - from });
    before += n;
  }
  const parts = await Promise.all(
    reads.map((r) =>
      prisma.fileEntry.findMany({
        where: { projectId: places.projectId, topicId: r.topicId, ...folderWhere },
        orderBy: FILE_ORDER,
        skip: r.skip,
        take: r.take,
        select: fileSummarySelect,
      }),
    ),
  );
  for (const topicId of places.topicIds) {
    const own = folderRows.filter((f) => f.topicId === topicId).map((f) => f.folder);
    if (own.length) folders.set(topicId, withParentFolders(own));
  }
  return { items: parts.flat(), total: before, folders };
}

/**
 * Datei mit den neuesten `FILE_VERSIONS_SHOWN` Versionen (`versionsTotal`
 * zählt alle). Mit `opts.version` liefert `requestedVersion` genau diese
 * Version, auch wenn sie in der gekürzten Liste fehlt — Vorschau und MCP
 * `get_file` erreichen so weiterhin jede ältere Fassung.
 */
export async function getFile(actor: Actor, fileId: string, opts: { version?: number } = {}): Promise<FileDetail> {
  const { file, role } = await requireFile(actor, fileId, "VIEWER");
  const versions = await prisma.fileVersion.findMany({
    where: { fileId: file.id },
    orderBy: { version: "desc" },
    take: FILE_VERSIONS_SHOWN,
    select: fileVersionSelect,
  });
  // Ungültige Nummer (auch jenseits von int4) wie „gibt es nicht“.
  const wanted = opts.version === undefined ? undefined : versionNumber.safeParse(opts.version).data;
  const [versionsTotal, requestedVersion] = await Promise.all([
    versions.length < FILE_VERSIONS_SHOWN ? versions.length : prisma.fileVersion.count({ where: { fileId: file.id } }),
    wanted === undefined
      ? null
      : (versions.find((v) => v.version === wanted) ??
        prisma.fileVersion.findUnique({ where: { fileId_version: { fileId: file.id, version: wanted } }, select: fileVersionSelect })),
  ]);
  return { ...file, role, canEdit: atLeast(role, "EDITOR"), versions, versionsTotal, requestedVersion };
}

/**
 * Vorabprüfung für eine NEUE Datei ohne Inhalt (Upload-Ticket, MCP
 * `request_file_upload`): dieselben Prüfungen wie `createFile` vor dem Lesen
 * — EDITOR am Ort, gültiger Name/Ordner, Name im Ordner frei. Liefert die
 * normalisierten Werte. `createFile` prüft beim Einlösen alles erneut.
 */
export async function checkNewFileTarget(
  actor: Actor,
  input: { projectId: string; topicId?: string | null; folder?: string; name: string },
): Promise<{ projectId: string; topicId: string | null; folder: string; name: string }> {
  const projectId = id.parse(input.projectId);
  const topicId = input.topicId ? id.parse(input.topicId) : null;
  const folder = normalizeFolder(input.folder);
  const name = normalizeFileName(input.name);
  await requireContentRole(actor, { projectId, topicId }, "EDITOR");
  await assertNameFree(prisma, { projectId, topicId, folder }, name);
  return { projectId, topicId, folder, name };
}

/**
 * Vorabprüfung für eine neue VERSION ohne Inhalt: EDITOR an der Datei,
 * `baseVersion` aktuell (sonst ConflictError), neuer Name frei.
 * `replaceFile` prüft beim Einlösen alles erneut (unter Zeilensperre).
 */
export async function checkReplaceTarget(actor: Actor, fileId: string, input: { baseVersion: number; name?: string }): Promise<{ file: FileEntry; name: string | null }> {
  const { file } = await requireFile(actor, fileId, "EDITOR");
  if (input.baseVersion !== file.version) throw new ConflictError(FILE_CONFLICT);
  const name = input.name ? normalizeFileName(input.name) : null;
  if (name && name !== file.name) await assertNameFree(prisma, file, name, file.id);
  return { file, name };
}

/**
 * Legt eine Datei an (Version 1). Rechte werden VOR dem Lesen des Inhalts
 * geprüft; der Inhalt wird gestreamt (Größenlimit), gehasht und atomar
 * abgelegt.
 */
export async function createFile(actor: Actor, input: CreateFileInput): Promise<FileEntry> {
  const projectId = id.parse(input.projectId);
  const topicId = input.topicId ? id.parse(input.topicId) : null;
  const folder = normalizeFolder(input.folder);
  const name = normalizeFileName(input.name);
  let tags: TagName[] = [];
  try {
    tags = parseTagList(input.tags ?? []);
    await requireContentRole(actor, { projectId, topicId }, "EDITOR");
    await assertNameFree(prisma, { projectId, topicId, folder }, name);
  } catch (err) {
    dropSource(input.content);
    throw err;
  }
  const mimeType = guessMimeType(name, input.mimeType);

  const staged = await stageBlob(await resolveSource(input.content), input.maxBytes ?? maxUploadBytes());
  let file: FileEntry;
  try {
    file = await withBlob(staged, async (tx) => {
      await assertNameFree(tx, { projectId, topicId, folder }, name);
      const f = await tx.fileEntry.create({
        data: { projectId, topicId, folder, name, mimeType, size: staged.size, sha256: staged.sha256, version: 1, createdById: actor.userId },
      });
      await tx.fileVersion.create({
        data: { fileId: f.id, version: 1, name, mimeType, size: staged.size, sha256: staged.sha256, authorId: actor.userId },
      });
      await addTagsInTx(tx, "FILE", f, tags);
      await audit(
        { actor, action: "file.create", ...auditBase(f), details: { name, folder, size: staged.size, ...input.auditDetails, ...(tags.length ? { tags: tags.map((t) => t.name).join(", ") } : {}) } },
        tx,
      );
      await publish("file.created", { fileId: f.id, projectId: f.projectId, topicId: f.topicId, version: f.version }, tx);
      return f;
    });
  } catch (err) {
    await discardBlob(staged);
    // Lag der Inhalt schon an seinem Platz, aber die Zeile kam nicht zustande.
    await removeUnreferencedBlobs([staged.sha256]).catch(() => undefined);
    throw err;
  }
  await requestIndex("FILE", file.id);
  // Automatik je Ort (Upload, Teilen-Ziel, Posteingang, MCP — alle kommen hier vorbei).
  await autoTranscribe(file.id);
  return file;
}

/** Transaktion mit Sperre auf den Hash; die Datei kommt an ihren Platz, bevor die Zeile entsteht. */
async function withBlob<T>(staged: StagedBlob, fn: (tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await lockBlob(tx, staged.sha256);
      await commitBlob(staged);
      return fn(tx);
    },
    { timeout: 30_000 },
  );
}

/**
 * Ersetzt den Inhalt (neue Version). Optional mit neuem Namen (z. B. wenn
 * die hochgeladene Datei anders heißt) — standardmäßig bleibt der Name.
 */
export async function replaceFile(
  actor: Actor,
  fileId: string,
  input: {
    content: ContentSource;
    name?: string;
    mimeType?: string | null;
    maxBytes?: number;
    /** Version, auf der die Änderung beruht (z. B. MCP); ist die Datei weiter → ConflictError. */
    baseVersion?: number;
    /** Zusätzliche Angaben für den AuditLog-Eintrag (Herkunft). */
    auditDetails?: AuditExtra;
  },
): Promise<FileEntry> {
  let file: FileEntry;
  let name: string;
  try {
    ({ file } = await requireFile(actor, fileId, "EDITOR"));
    if (input.baseVersion !== undefined && input.baseVersion !== file.version) throw new ConflictError(FILE_CONFLICT);
    name = input.name ? normalizeFileName(input.name) : file.name;
    if (name !== file.name) await assertNameFree(prisma, file, name, file.id);
  } catch (err) {
    dropSource(input.content);
    throw err;
  }
  const mimeType = guessMimeType(name, input.mimeType ?? file.mimeType);
  const staged = await stageBlob(await resolveSource(input.content), input.maxBytes ?? maxUploadBytes());
  let updated: FileEntry;
  try {
    updated = await withBlob(staged, async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "FileEntry" WHERE "id" = ${file.id} FOR UPDATE`;
      const current = await loadFileOr404(file.id, tx);
      if (input.baseVersion !== undefined && input.baseVersion !== current.version) throw new ConflictError(FILE_CONFLICT);
      const version = current.version + 1;
      const f = await tx.fileEntry.update({
        where: { id: file.id },
        data: { name, mimeType, size: staged.size, sha256: staged.sha256, version },
      });
      await tx.fileVersion.create({
        data: { fileId: file.id, version, name, mimeType, size: staged.size, sha256: staged.sha256, authorId: actor.userId },
      });
      await audit({ actor, action: "file.replace", ...auditBase(f), details: { version, name, size: staged.size, ...input.auditDetails } }, tx);
      await publish("file.updated", { fileId: f.id, projectId: f.projectId, topicId: f.topicId, version }, tx);
      return f;
    });
  } catch (err) {
    await discardBlob(staged);
    // Lag der Inhalt schon an seinem Platz, aber die Zeile kam nicht zustande.
    await removeUnreferencedBlobs([staged.sha256]).catch(() => undefined);
    throw err;
  }
  await requestIndex("FILE", file.id);
  // Neue Version: eigenes Transkript, wenn der Ort automatisch transkribiert.
  await autoTranscribe(file.id);
  return updated;
}

export async function renameFile(actor: Actor, fileId: string, newName: string): Promise<FileEntry> {
  const { file } = await requireFile(actor, fileId, "EDITOR");
  const name = normalizeFileName(newName);
  if (name === file.name) return file;
  const f = await prisma.$transaction(async (tx) => {
    await assertNameFree(tx, file, name, file.id);
    const f = await tx.fileEntry.update({ where: { id: file.id }, data: { name, mimeType: guessMimeType(name, file.mimeType) } });
    await audit({ actor, action: "file.rename", ...auditBase(f), details: { from: file.name, to: name } }, tx);
    await publish("file.updated", { fileId: f.id, projectId: f.projectId, topicId: f.topicId, version: f.version }, tx);
    return f;
  });
  // Name fließt in Titel und Textauszug (Dateityp) ein.
  await requestIndex("FILE", file.id);
  return f;
}

/**
 * Prüfungen des Verschiebens ohne Änderung — gemeinsam für `moveFile` und
 * die Vorschau des Sammel-Verschiebens (lib/content/move-many.ts). `to`
 * null = nichts zu tun (gleicher Ort und Ordner). Ein gleichnamiger Eintrag
 * im Zielordner wird hier schon gemeldet (ohne Sperre; die Transaktion von
 * `moveFile` prüft erneut).
 */
export async function planFileMove(
  actor: Actor,
  fileId: string,
  target: { folder?: string; topicId?: string | null; projectId?: string | null },
): Promise<MovePlan<FileEntry> & { folder: string }> {
  const { file } = await requireFile(actor, fileId, "EDITOR");
  const from = { projectId: file.projectId, topicId: file.topicId };
  const folder = target.folder === undefined ? file.folder : normalizeFolder(target.folder);
  let to: { projectId: string; topicId: string | null };
  if (crossesProject(from, { projectId: target.projectId, topicId: target.topicId ?? null })) {
    to = await resolveCrossProjectTarget(actor, { projectId: target.projectId, topicId: target.topicId ?? null });
  } else {
    const topicId = target.topicId === undefined ? file.topicId : target.topicId ? id.parse(target.topicId) : null;
    if (folder === file.folder && topicId === file.topicId) return { item: file, from, to: null, folder };
    if (topicId !== file.topicId) {
      if (topicId) {
        const t = await prisma.topic.findUnique({ where: { id: topicId }, select: { projectId: true } });
        if (!t || t.projectId !== file.projectId) throw new ValidationError("Ziel-Topic gehört nicht zu diesem Projekt.");
      }
      await requireContentRole(actor, { projectId: file.projectId, topicId }, "EDITOR");
    }
    to = { projectId: file.projectId, topicId };
  }
  await assertNameFree(prisma, { ...to, folder }, file.name, file.id, nameTakenMessage(file.name, from, to));
  return { item: file, from, to, folder };
}

function nameTakenMessage(name: string, from: { projectId: string; topicId: string | null }, to: { projectId: string; topicId: string | null }): string | undefined {
  const placeChanged = to.projectId !== from.projectId || to.topicId !== from.topicId;
  return placeChanged ? `„${name}“ gibt es am Ziel in diesem Ordner schon. Bitte die Datei vorher umbenennen oder einen anderen Ordner wählen.` : undefined;
}

/**
 * Verschiebt in einen anderen Ordner und/oder ein anderes Topic desselben
 * Projekts (`topicId: null` = direkt ans Projekt, fehlend = unverändert)
 * oder — mit `projectId` — in ein anderes Projekt (lib/content/move.ts).
 * Braucht EDITOR am alten und am neuen Ort. Gibt es den Namen im Zielordner
 * schon, wird abgelehnt (nichts umbenannt). Der Inhalt liegt nach Hash in
 * der Ablage, nicht nach Ort — Versionen und Ablage bleiben unberührt.
 */
export async function moveFile(
  actor: Actor,
  fileId: string,
  target: { folder?: string; topicId?: string | null; projectId?: string | null },
  opts: MoveOptions = {},
): Promise<FileEntry> {
  const { item: file, from, to: planned, folder } = await planFileMove(actor, fileId, target);
  if (!planned) return file;
  const to = planned;
  const placeChanged = to.projectId !== from.projectId || to.topicId !== from.topicId;
  const moved = await prisma.$transaction(async (tx) => {
    await lockAtPlace(tx, "file", file.id, from, opts);
    await assertNameFree(
      tx,
      { ...to, folder },
      file.name,
      file.id,
      nameTakenMessage(file.name, from, to),
    );
    // Anderer Ort = einsortiert: der Gesichtet-Vermerk des Eingangs verfällt (lib/inbox); nur der Ordner = bleibt.
    const f = await tx.fileEntry.update({
      where: { id: file.id },
      data: { folder, projectId: to.projectId, topicId: to.topicId, ...(placeChanged ? { inboxReviewedAt: null, inboxReviewedById: null } : {}) },
    });
    // Nur der Ordner wechselt: gleiche Leserschaft, öffentliche Links laufen weiter.
    if (placeChanged) {
      await moveIndex("FILE", file.id, to, tx);
      await endPublicSharesOnMove(tx, "FILE", file.id, actor);
    }
    await audit({ actor, action: "file.move", ...auditBase(f), details: moveDetails(from, to, { fromFolder: file.folder, toFolder: folder, ...bulkDetails(opts) }) }, tx);
    await publishFileMoved(file.id, from, f, tx);
    return f;
  });
  await requestIndex("FILE", file.id);
  return moved;
}

/** Löscht die Datei samt Versionen; Inhalte ohne weitere Verweise verschwinden aus der Ablage. */
export async function deleteFile(actor: Actor, fileId: string): Promise<void> {
  const { file } = await requireFile(actor, fileId, "EDITOR");
  const hashes = await prisma.$transaction(async (tx) => {
    const versions = await tx.fileVersion.findMany({ where: { fileId: file.id }, select: { sha256: true } });
    await auditPublicSharesOnDelete(tx, "FILE", file.id, actor);
    await tx.fileEntry.delete({ where: { id: file.id } });
    await removeIndex("FILE", file.id, tx);
    await audit({ actor, action: "file.delete", ...auditBase(file), details: { name: file.name, folder: file.folder } }, tx);
    await publish("file.deleted", { fileId: file.id, projectId: file.projectId, topicId: file.topicId }, tx);
    return [file.sha256, ...versions.map((v) => v.sha256)];
  });
  await removeUnreferencedBlobs(hashes);
}

export type FileContentMeta = { id: string; name: string; mimeType: string; size: number; sha256: string; version: number; projectId: string; topicId: string | null };

async function resolveVersion(actor: Actor, fileId: string, version?: number): Promise<FileContentMeta> {
  const { file } = await requireFile(actor, fileId, "VIEWER");
  if (version === undefined || version === file.version) {
    return { id: file.id, name: file.name, mimeType: file.mimeType, size: file.size, sha256: file.sha256, version: file.version, projectId: file.projectId, topicId: file.topicId };
  }
  const v = await prisma.fileVersion.findUnique({ where: { fileId_version: { fileId: file.id, version: z.number().int().positive().parse(version) } } });
  if (!v) throw new NotFoundError("Version nicht gefunden.");
  return { id: file.id, name: v.name, mimeType: v.mimeType, size: v.size, sha256: v.sha256, version: v.version, projectId: file.projectId, topicId: file.topicId };
}

type ContentRange = { start: number; end: number };

/**
 * Inhalt als Stream (Download/Vorschau). `version` fehlt = aktuelle.
 * `range` (Ende einschließlich) darf eine Funktion der Dateigröße sein —
 * so kann die Range-Kopfzeile erst nach der Rechteprüfung ausgewertet werden.
 */
export async function openFileContent(
  actor: Actor,
  fileId: string,
  opts: { version?: number; range?: ContentRange | ((size: number) => ContentRange | null) } = {},
): Promise<{ meta: FileContentMeta; stream: Readable; range: ContentRange | null }> {
  const meta = await resolveVersion(actor, fileId, opts.version);
  const range = (typeof opts.range === "function" ? opts.range(meta.size) : opts.range) ?? null;
  return { meta, range, stream: openBlob(meta.sha256, range ?? undefined) };
}

/** Inhalt als Buffer (z. B. für MCP); `maxBytes` liest nur den Anfang. */
export async function readFileContent(
  actor: Actor,
  fileId: string,
  opts: { version?: number; maxBytes?: number } = {},
): Promise<{ meta: FileContentMeta; content: Buffer; truncated: boolean }> {
  const meta = await resolveVersion(actor, fileId, opts.version);
  const content = await readBlob(meta.sha256, opts.maxBytes);
  return { meta, content, truncated: opts.maxBytes !== undefined && meta.size > opts.maxBytes };
}
