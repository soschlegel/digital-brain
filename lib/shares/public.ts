/**
 * ÖFFENTLICHER Lesepfad der Teilen-Links (/s/<token>) — ohne Anmeldung,
 * ohne Akteur des Lesers. Bewusst eng und eigenständig:
 *
 * - Geladen wird ausschließlich, was die Freigabe zeigt — das EINE geteilte
 *   Objekt bzw. bei einem Topic seine Einträge —, mit fest gewählten Feldern
 *   (Titel, Text, Adresse, Beschreibung, Dateiname …). Kein `readableWhere`,
 *   keine Dienste aus lib/content, lib/bookmarks oder lib/diagrams, die
 *   Autoren, Versionen, „Verwendet in“, Aufgaben oder Kurzfassungen
 *   mitliefern könnten.
 * - OB ein Eintrag gezeigt wird, entscheidet bei JEDER Anfrage lib/access
 *   (`publicShareCovers`, für Listen `publicTopicWhere`) am Stand der
 *   Datenbank: Eine Id aus der Adresse allein bringt nichts.
 * - Gültig ist eine Freigabe nur, wenn ALLES stimmt: Token im richtigen
 *   Format, Funktion eingeschaltet, Eintrag gefunden (über den SHA-256),
 *   nicht widerrufen, nicht abgelaufen, Inhalt noch am Ort der Freigabe und
 *   der Ersteller darf sie noch tragen (Regel 8 in lib/access,
 *   `publicShareStillEntitled`). Jeder Fehlschlag ist dasselbe „missing“ —
 *   die Seite antwortet dann immer gleich (404), egal warum.
 * - Ratenbegrenzung je Client-Adresse (TRUST_PROXY beachtet): Abrufe
 *   insgesamt und Fehlschläge („Tokens raten“); über der Grenze ist jeder
 *   Link „missing“.
 * - Mitgelieferte Dateien einer einzeln geteilten Notiz: siehe
 *   `publicFilesOf` — nur, was der AKTUELLE Notiztext einbindet, nur vom
 *   selben Ort wie die Notiz.
 * - Kein Token und kein Passwort in Logs, Fehlermeldungen oder im AuditLog.
 */
import type { DiagramKind, FileEntry, PublicShareKind } from "@/lib/generated/prisma/client";

import { publicShareCovers, publicShareStillEntitled, publicTopicWhere, type PublicEntryRef } from "@/lib/access";
import { canPreviewHtml } from "@/lib/content/html-preview";
import { previewKind } from "@/lib/content/mime";
import { NOTE_ATTACHMENT_FOLDER } from "@/lib/content/names";
import { referencesOf } from "@/lib/content/references";
import { readBlob } from "@/lib/content/storage";
import { LIST_PAGE_SIZE, readPage, type ListPage } from "@/lib/pages";
import { prisma } from "@/lib/prisma";
import { decodeText } from "@/lib/rag/extract";
import { checkRate, rateExceeded } from "@/lib/rate-limit";

import { SHARE_TARGET_COLUMN, type PublicEntryType } from "./kinds";
import { publicEntryKey, type PublicFileKind } from "./render";
import { isPublicSharingEnabled } from "./settings";
import { hashShareToken, isShareToken, readSharePreview, shareOpen, signSharePreview, verifyShareAccess } from "./token";

/** Die Felder einer Freigabe, die der öffentliche Pfad braucht. */
export type PublicShareRow = {
  id: string;
  kind: PublicShareKind;
  /** Id des geteilten Inhalts bzw. des Topics. */
  targetId: string;
  projectId: string;
  topicId: string | null;
  passwordHash: string | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdById: string;
};

export type PublicNote = { title: string; content: string; updatedAt: Date; projectId: string; topicId: string | null; id: string };
export type PublicBookmark = { title: string; url: string; description: string };
export type PublicFile = Pick<FileEntry, "id" | "name" | "mimeType" | "size" | "sha256" | "updatedAt" | "projectId" | "topicId">;
export type PublicDiagram = { id: string; title: string; kind: DiagramKind; content: string; updatedAt: Date };
export type PublicTopic = { name: string; description: string };

/** Ein gezeigter Inhalt — einzeln geteilt oder Eintrag eines geteilten Topics. */
export type PublicEntryView =
  | { state: "note"; share: PublicShareRow; note: PublicNote }
  | { state: "bookmark"; share: PublicShareRow; bookmark: PublicBookmark }
  | { state: "file"; share: PublicShareRow; file: PublicFile }
  | { state: "diagram"; share: PublicShareRow; diagram: PublicDiagram };

export type PublicView =
  | { state: "missing" }
  /** Gültig, aber mit Passwort und ohne gültiges Zugangs-Cookie. */
  | { state: "password"; share: PublicShareRow }
  | { state: "topic"; share: PublicShareRow; topic: PublicTopic }
  | PublicEntryView;

const MISSING = { state: "missing" } as const satisfies PublicView;

/**
 * Freigabe zum Token, sofern sie jetzt gilt (ohne Passwortprüfung und ohne
 * Inhalt) — sonst null. Zählt keine Raten; das machen die Aufrufer.
 */
export async function findValidShare(token: string, now = new Date()): Promise<PublicShareRow | null> {
  if (!isShareToken(token)) return null;
  return loadValidShare({ tokenHash: hashShareToken(token) }, now);
}

async function loadValidShare(where: { tokenHash: string } | { id: string }, now: Date): Promise<PublicShareRow | null> {
  if (!(await isPublicSharingEnabled())) return null;
  const share = await prisma.publicShare.findUnique({
    where,
    select: {
      id: true,
      kind: true,
      noteId: true,
      bookmarkId: true,
      fileId: true,
      diagramId: true,
      projectId: true,
      topicId: true,
      passwordHash: true,
      expiresAt: true,
      revokedAt: true,
      createdById: true,
    },
  });
  if (!share || !shareOpen(share, now)) return null;
  if (!(await publicShareStillEntitled(share))) return null;
  const { noteId, bookmarkId, fileId, diagramId, ...rest } = share;
  const targetId = { noteId, bookmarkId, fileId, diagramId, topicId: share.topicId }[SHARE_TARGET_COLUMN[share.kind]];
  return targetId ? { ...rest, targetId } : null;
}

/** Gilt das Zugangs-Cookie für diese Freigabe (bzw. braucht sie keines)? */
export function shareUnlocked(share: Pick<PublicShareRow, "id" | "passwordHash">, cookie: string | undefined, now = Date.now()): boolean {
  if (!share.passwordHash) return true;
  return verifyShareAccess(cookie, { id: share.id, passwordHash: share.passwordHash }, now);
}

/**
 * EIN Eintrag, wenn die Freigabe ihn zeigt (`publicShareCovers`) — sonst null,
 * ohne Unterschied zwischen „gibt es nicht“, „liegt woanders“ und „archiviert“.
 * Einziger Weg, auf dem Inhalte nach draußen geladen werden — außer den
 * Anhängen einer einzeln geteilten Notiz (`publicFilesOf`, eigene Regel).
 */
async function loadEntry(share: PublicShareRow, type: PublicEntryType, id: string): Promise<PublicEntryView | null> {
  const where = { id };
  const place = { id: true, projectId: true, topicId: true } as const;
  const shown = (row: Omit<PublicEntryRef, "type">) => publicShareCovers(share, { ...row, type });
  switch (type) {
    case "NOTE": {
      const row = await prisma.note.findUnique({ where, select: { ...place, title: true, content: true, updatedAt: true, archivedAt: true } });
      if (!row || !shown(row)) return null;
      const { archivedAt: _a, ...note } = row;
      return { state: "note", share, note };
    }
    case "BOOKMARK": {
      // Nur Titel, Adresse, Beschreibung — kein abgerufener Seitentext.
      const row = await prisma.bookmark.findUnique({ where, select: { ...place, title: true, url: true, description: true, archivedAt: true } });
      if (!row || !shown(row)) return null;
      return { state: "bookmark", share, bookmark: { title: row.title, url: row.url, description: row.description } };
    }
    case "FILE": {
      const row = await prisma.fileEntry.findUnique({ where, select: { ...place, folder: true, name: true, mimeType: true, size: true, sha256: true, updatedAt: true } });
      if (!row) return null;
      const { folder, ...file } = row;
      const unusedAttachment = share.kind === "TOPIC" && folder === NOTE_ATTACHMENT_FOLDER && !(await usedAttachments(share, [id])).has(id);
      if (!shown({ ...file, archivedAt: null, unusedAttachment })) return null;
      return { state: "file", share, file };
    }
    case "DIAGRAM": {
      const row = await prisma.diagram.findUnique({ where, select: { ...place, title: true, kind: true, content: true, updatedAt: true } });
      if (!row || !shown({ ...row, archivedAt: null })) return null;
      return { state: "diagram", share, diagram: { id: row.id, title: row.title, kind: row.kind, content: row.content, updatedAt: row.updatedAt } };
    }
  }
}

/**
 * Welche dieser Anhänge bindet eine SICHTBARE Notiz des geteilten Topics ein?
 * Anhänge liegen als gewöhnliche Dateien im Topic und haben kein eigenes
 * Archiv: Ohne diese Frage bliebe das Bild einer archivierten Notiz — oder
 * eines, das jemand aus dem Text genommen hat — über das Topic abrufbar.
 */
async function usedAttachments(share: PublicShareRow, fileIds: string[]): Promise<Set<string>> {
  if (fileIds.length === 0) return new Set();
  const refs = await prisma.noteReference.findMany({ where: { targetType: "FILE", targetId: { in: fileIds }, note: publicTopicWhere(share).archivable }, select: { targetId: true } });
  return new Set(refs.map((r) => r.targetId));
}

/** Name und Beschreibung des geteilten Topics (auch für den Rücksprung aus einem Eintrag). */
export async function loadTopic(share: PublicShareRow): Promise<PublicTopic | null> {
  return prisma.topic.findUnique({ where: { id: share.targetId, projectId: share.projectId }, select: { name: true, description: true } });
}

/**
 * Ratenbegrenzung VOR jeder Datenbankabfrage: Abrufe insgesamt und frühere
 * Fehlschläge je Client. `false` → wie „nicht gefunden“ behandeln.
 */
export function publicRateAllows(clientIp: string): boolean {
  if (rateExceeded("shareMiss", clientIp)) return false;
  return checkRate("shareView", clientIp).ok;
}

/** Fehlschlag zählen (für `shareMiss`). */
export function countPublicMiss(clientIp: string): void {
  checkRate("shareMiss", clientIp);
}

/** Der geteilte Inhalt einer gültigen Freigabe (ohne Passwortprüfung). */
async function viewOfShare(share: PublicShareRow): Promise<PublicView | null> {
  if (share.kind !== "TOPIC") return loadEntry(share, share.kind, share.targetId);
  const topic = await loadTopic(share);
  return topic && { state: "topic", share, topic };
}

/**
 * Was die Seite /s/<token> zeigt. `cookie` = Wert des Zugangs-Cookies (nur
 * bei Passwort). Zählt Abrufe und Fehlschläge je Client.
 */
export async function resolvePublicView(token: string, cookie: string | undefined, clientIp: string): Promise<PublicView> {
  if (!publicRateAllows(clientIp)) return MISSING;
  const share = await findValidShare(token);
  const view = share && (await viewOfShare(share));
  if (!share || !view) {
    countPublicMiss(clientIp);
    return MISSING;
  }
  if (!shareUnlocked(share, cookie)) return { state: "password", share };
  return view;
}

/**
 * Ein Eintrag eines geteilten TOPICS (/s/<token>/eintrag/<art>/<id>). Bei
 * jeder anderen Freigabe „missing“. Fehlt nur das Passwort, antwortet er ohne
 * Blick auf den Eintrag — die Antwort verrät nicht, ob es ihn gibt.
 */
export async function resolvePublicEntry(
  token: string,
  cookie: string | undefined,
  type: PublicEntryType,
  entryId: string,
  clientIp: string,
): Promise<{ state: "missing" } | { state: "password"; share: PublicShareRow } | PublicEntryView> {
  if (!ENTRY_ID.test(entryId) || !publicRateAllows(clientIp)) return MISSING;
  const share = await findValidShare(token);
  if (!share) {
    countPublicMiss(clientIp);
    return MISSING;
  }
  if (share.kind !== "TOPIC") return MISSING;
  if (!shareUnlocked(share, cookie)) return { state: "password", share };
  return (await loadEntry(share, type, entryId)) ?? MISSING;
}

const ENTRY_ID = /^[A-Za-z0-9_-]{1,100}$/;

export type PublicTopicContents = {
  NOTE: ListPage<{ id: string; title: string; updatedAt: Date }>;
  BOOKMARK: ListPage<{ id: string; title: string; url: string; description: string }>;
  FILE: ListPage<{ id: string; name: string; folder: string; mimeType: string; size: number }>;
  DIAGRAM: ListPage<{ id: string; title: string; kind: DiagramKind; updatedAt: Date }>;
};

/**
 * Inhalt eines geteilten Topics, je Art eine Seite (`pages`), immer im
 * aktuellen Stand. Anhänge von Notizen stehen nicht in der Dateiliste — sie
 * erscheinen in ihrer Notiz.
 */
export async function publicTopicContents(share: PublicShareRow, pages: Record<PublicEntryType, number>, size = LIST_PAGE_SIZE): Promise<PublicTopicContents> {
  const { archivable, plain } = publicTopicWhere(share);
  const files = { ...plain, folder: { not: NOTE_ATTACHMENT_FOLDER } };
  const [notes, bookmarks, fileList, diagrams] = await Promise.all([
    readPage(pages.NOTE, size, async (w) => {
      const [items, total] = await Promise.all([
        prisma.note.findMany({ where: archivable, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], ...w, select: { id: true, title: true, updatedAt: true } }),
        prisma.note.count({ where: archivable }),
      ]);
      return { items, total };
    }),
    readPage(pages.BOOKMARK, size, async (w) => {
      const [items, total] = await Promise.all([
        prisma.bookmark.findMany({ where: archivable, orderBy: [{ createdAt: "desc" }, { id: "asc" }], ...w, select: { id: true, title: true, url: true, description: true } }),
        prisma.bookmark.count({ where: archivable }),
      ]);
      return { items, total };
    }),
    readPage(pages.FILE, size, async (w) => {
      const [items, total] = await Promise.all([
        prisma.fileEntry.findMany({ where: files, orderBy: [{ folder: "asc" }, { name: "asc" }, { id: "asc" }], ...w, select: { id: true, name: true, folder: true, mimeType: true, size: true } }),
        prisma.fileEntry.count({ where: files }),
      ]);
      return { items, total };
    }),
    readPage(pages.DIAGRAM, size, async (w) => {
      const [items, total] = await Promise.all([
        prisma.diagram.findMany({ where: plain, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], ...w, select: { id: true, title: true, kind: true, updatedAt: true } }),
        prisma.diagram.count({ where: plain }),
      ]);
      return { items, total };
    }),
  ]);
  return { NOTE: notes, BOOKMARK: bookmarks, FILE: fileList, DIAGRAM: diagrams };
}

/** Was in einem gezeigten Text (Notiz, Markdown-Datei) verlinkt bzw. eingebettet werden darf. */
export type PublicLinks = {
  /** Datei-Id → Auslieferung über /s/<token>/datei/<id>. */
  files: ReadonlyMap<string, PublicFileKind>;
  /** Einträge desselben geteilten Topics (`publicEntryKey`), für Besucher klickbar. */
  entries: ReadonlySet<string>;
};

/**
 * Verweise eines Texts, die Besucher nutzen dürfen: im geteilten Topic alles,
 * was es selbst zeigt; bei einer einzeln geteilten Notiz nur ihre Anhänge
 * (`publicFilesOf`); sonst nichts. Alles andere wird auf der Seite Text.
 */
export async function publicLinksOf(share: PublicShareRow, text: { id: string; content: string }): Promise<PublicLinks> {
  if (share.kind === "NOTE") {
    const files = await publicFilesOf({ ...text, projectId: share.projectId, topicId: share.topicId });
    return { files: new Map([...files].map(([id, f]) => [id, f.kind])), entries: new Set() };
  }
  if (share.kind !== "TOPIC") return { files: new Map(), entries: new Set() };
  const { archivable, plain } = publicTopicWhere(share);
  const refs = referencesOf(text.id, text.content);
  const ids = (type: PublicEntryType) => refs.filter((r) => r.type === type).map((r) => r.id).slice(0, 500);
  const [notes, bookmarks, fileRows, diagrams] = await Promise.all([
    prisma.note.findMany({ where: { ...archivable, id: { in: ids("NOTE") } }, select: { id: true } }),
    prisma.bookmark.findMany({ where: { ...archivable, id: { in: ids("BOOKMARK") } }, select: { id: true } }),
    prisma.fileEntry.findMany({ where: { ...plain, id: { in: ids("FILE") } }, select: { id: true, name: true, mimeType: true, folder: true } }),
    prisma.diagram.findMany({ where: { ...plain, id: { in: ids("DIAGRAM") } }, select: { id: true } }),
  ]);
  const used = await usedAttachments(share, fileRows.filter((f) => f.folder === NOTE_ATTACHMENT_FOLDER).map((f) => f.id));
  const files = fileRows.filter((f) => f.folder !== NOTE_ATTACHMENT_FOLDER || used.has(f.id));
  return {
    files: new Map(files.map((f) => [f.id, publicFileKind(f)])),
    entries: new Set([
      ...notes.map((r) => publicEntryKey("NOTE", r.id)),
      ...bookmarks.map((r) => publicEntryKey("BOOKMARK", r.id)),
      ...files.map((r) => publicEntryKey("FILE", r.id)),
      ...diagrams.map((r) => publicEntryKey("DIAGRAM", r.id)),
    ]),
  };
}

/** Abruf zählen (ohne IP, ohne Token): Zeitpunkt und Zähler. Fehler sind unkritisch. */
export async function recordPublicAccess(shareId: string): Promise<void> {
  try {
    await prisma.publicShare.update({ where: { id: shareId }, data: { accessCount: { increment: 1 }, lastAccessAt: new Date() } });
  } catch {
    // Zähler sind Komfort — die Seite soll daran nie scheitern.
  }
}

type FileRow = Pick<FileEntry, "id" | "name" | "mimeType" | "size" | "sha256" | "projectId" | "topicId">;

/** Rasterbilder dürfen eingebettet werden, alles andere (auch SVG) nur als Download. */
function publicFileKind(f: Pick<FileEntry, "name" | "mimeType">): PublicFileKind {
  return previewKind(f.name, f.mimeType) === "image" && !/\.svg$/i.test(f.name) ? "image" : "download";
}

/** So viel Text einer Datei zeigt die öffentliche Seite höchstens. */
export const PUBLIC_TEXT_BYTES = 512 * 1024;

/** Text einer gezeigten Datei für die Ansicht; null = Binärdaten. */
export async function publicFileText(file: PublicFile): Promise<{ text: string; truncated: boolean } | null> {
  const text = decodeText(await readBlob(file.sha256, PUBLIC_TEXT_BYTES));
  return text === null ? null : { text, truncated: file.size > PUBLIC_TEXT_BYTES };
}

/**
 * Regel für Dateien einer einzeln geteilten NOTIZ (streng): Eine Datei wird
 * nur ausgeliefert, wenn
 *  1. der AKTUELLE Text der geteilten Notiz auf sie verweist (Parser aus
 *     lib/content/reference-parse.ts, bei jedem Abruf neu — ein entfernter
 *     Verweis wirkt sofort),
 *  2. sie am SELBEN Ort liegt wie die Notiz (gleiches Projekt UND gleiches
 *     Topic bzw. beide direkt am Projekt) — so ist die Leserschaft der Datei
 *     dieselbe wie die der Notiz, und der Ersteller (EDITOR dort, Regel 8)
 *     darf sie lesen. Dateien aus anderen Topics/Projekten bleiben außen vor,
 *     auch wenn der Ersteller sie lesen dürfte.
 * Nur die aktuelle Fassung, keine älteren Versionen. Rasterbilder dürfen
 * eingebettet werden, alles andere nur als Download.
 */
export async function publicFilesOf(note: Pick<PublicNote, "id" | "content" | "projectId" | "topicId">): Promise<Map<string, FileRow & { kind: PublicFileKind }>> {
  const ids = [...new Set(referencesOf(note.id, note.content).filter((r) => r.type === "FILE").map((r) => r.id))];
  const out = new Map<string, FileRow & { kind: PublicFileKind }>();
  if (ids.length === 0) return out;
  const rows = await prisma.fileEntry.findMany({
    where: { id: { in: ids.slice(0, 500) }, projectId: note.projectId, topicId: note.topicId },
    select: { id: true, name: true, mimeType: true, size: true, sha256: true, projectId: true, topicId: true },
  });
  for (const f of rows) {
    out.set(f.id, { ...f, kind: publicFileKind(f) });
  }
  return out;
}

/**
 * Eine Datei über /s/<token>/datei/<id> — oder null (dann 404, egal warum):
 * die geteilte Datei selbst, ein Anhang der geteilten Notiz oder eine Datei
 * des geteilten Topics. Je Anfrage neu geprüft, immer die aktuelle Fassung.
 */
export async function resolvePublicFile(token: string, cookie: string | undefined, fileId: string, clientIp: string): Promise<(FileRow & { kind: PublicFileKind }) | null> {
  if (!ENTRY_ID.test(fileId)) return null;
  return fileOfView(await resolvePublicView(token, cookie, clientIp), fileId);
}

async function fileOfView(view: PublicView, fileId: string): Promise<(FileRow & { kind: PublicFileKind }) | null> {
  switch (view.state) {
    case "note":
      return (await publicFilesOf(view.note)).get(fileId) ?? null;
    case "file":
      return view.file.id === fileId ? { ...view.file, kind: publicFileKind(view.file) } : null;
    case "topic": {
      const entry = await loadEntry(view.share, "FILE", fileId);
      return entry?.state === "file" ? { ...entry.file, kind: publicFileKind(entry.file) } : null;
    }
    default:
      return null;
  }
}

/**
 * HTML-Vorschau, Schritt 1 (/s/<token>/vorschau/<id>): dieselben Prüfungen wie
 * `resolvePublicFile` samt Passwort. Liefert ein kurzlebiges Ticket statt des
 * Inhalts, damit die Adresse, die das HTML von sich selbst lesen kann, das
 * Token nicht enthält. Null = 404, egal warum.
 */
export async function publicPreviewTicket(token: string, cookie: string | undefined, fileId: string, clientIp: string): Promise<string | null> {
  if (!ENTRY_ID.test(fileId)) return null;
  const view = await resolvePublicView(token, cookie, clientIp);
  const file = await fileOfView(view, fileId);
  if (!file || view.state === "missing" || !canPreviewHtml(file)) return null;
  return signSharePreview(view.share.id, file.id);
}

/**
 * HTML-Vorschau, Schritt 2 (/s/vorschau/<ticket>): Inhalt zum Ticket. Das
 * Passwort hat Schritt 1 geprüft; Widerruf, Ablauf, Schalter, Berechtigung des
 * Erstellers und ob die Freigabe die Datei noch zeigt, gelten hier noch einmal.
 */
export async function resolvePublicPreview(ticket: string, clientIp: string): Promise<Buffer | null> {
  const claim = readSharePreview(ticket);
  if (!claim || !publicRateAllows(clientIp)) return null;
  const share = await loadValidShare({ id: claim.shareId }, new Date());
  const view = share && (await viewOfShare(share));
  const file = view && (await fileOfView(view, claim.fileId));
  return file && canPreviewHtml(file) ? readBlob(file.sha256) : null;
}
