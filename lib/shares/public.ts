/**
 * ÖFFENTLICHER Lesepfad der Teilen-Links (/s/<token>) — ohne Anmeldung,
 * ohne Akteur des Lesers. Bewusst eng und eigenständig:
 *
 * - Geladen wird ausschließlich das EINE geteilte Objekt über seine Id aus
 *   der Freigabe, mit fest gewählten Feldern (Titel, Text bzw. Adresse und
 *   Beschreibung). Kein `readableWhere`, keine Dienste aus lib/content oder
 *   lib/bookmarks, die Autoren, Versionen, Orte, „Verwendet in“, Aufgaben
 *   oder Kurzfassungen mitliefern könnten.
 * - Gültig ist eine Freigabe nur, wenn ALLES stimmt: Token im richtigen
 *   Format, Funktion eingeschaltet, Eintrag gefunden (über den SHA-256),
 *   nicht widerrufen, nicht abgelaufen, Inhalt noch am Ort der Freigabe und
 *   der Ersteller darf sie noch tragen (Regel 8 in lib/access,
 *   `publicShareStillEntitled`). Jeder Fehlschlag ist dasselbe „missing“ —
 *   die Seite antwortet dann immer gleich (404), egal warum.
 * - Ratenbegrenzung je Client-Adresse (TRUST_PROXY beachtet): Abrufe
 *   insgesamt und Fehlschläge („Tokens raten“); über der Grenze ist jeder
 *   Link „missing“.
 * - Mitgelieferte Dateien: siehe `publicFilesOf` — nur, was der AKTUELLE
 *   Notiztext einbindet, nur vom selben Ort wie die Notiz.
 * - Kein Token und kein Passwort in Logs, Fehlermeldungen oder im AuditLog.
 */
import type { FileEntry } from "@/lib/generated/prisma/client";

import { publicShareStillEntitled } from "@/lib/access";
import { referencesOf } from "@/lib/content/references";
import { fileKind } from "@/lib/content/mime";
import { prisma } from "@/lib/prisma";
import { checkRate, rateExceeded } from "@/lib/rate-limit";

import type { PublicFileKind } from "./render";
import { isPublicSharingEnabled } from "./settings";
import { hashShareToken, isShareToken, shareOpen, verifyShareAccess } from "./token";

/** Die Felder einer Freigabe, die der öffentliche Pfad braucht. */
export type PublicShareRow = {
  id: string;
  kind: "NOTE" | "BOOKMARK";
  noteId: string | null;
  bookmarkId: string | null;
  projectId: string;
  topicId: string | null;
  passwordHash: string | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdById: string;
};

export type PublicNote = { title: string; content: string; updatedAt: Date; projectId: string; topicId: string | null; id: string };
export type PublicBookmark = { title: string; url: string; description: string };

export type PublicView =
  | { state: "missing" }
  /** Gültig, aber mit Passwort und ohne gültiges Zugangs-Cookie. */
  | { state: "password"; share: PublicShareRow }
  | { state: "note"; share: PublicShareRow; note: PublicNote }
  | { state: "bookmark"; share: PublicShareRow; bookmark: PublicBookmark };

const MISSING: PublicView = { state: "missing" };

/**
 * Freigabe zum Token, sofern sie jetzt gilt (ohne Passwortprüfung und ohne
 * Inhalt) — sonst null. Zählt keine Raten; das machen die Aufrufer.
 */
export async function findValidShare(token: string, now = new Date()): Promise<PublicShareRow | null> {
  if (!isShareToken(token)) return null;
  if (!(await isPublicSharingEnabled())) return null;
  const share = await prisma.publicShare.findUnique({
    where: { tokenHash: hashShareToken(token) },
    select: { id: true, kind: true, noteId: true, bookmarkId: true, projectId: true, topicId: true, passwordHash: true, expiresAt: true, revokedAt: true, createdById: true },
  });
  if (!share || !shareOpen(share, now)) return null;
  if (!(await publicShareStillEntitled(share))) return null;
  return share;
}

/** Gilt das Zugangs-Cookie für diese Freigabe (bzw. braucht sie keines)? */
export function shareUnlocked(share: Pick<PublicShareRow, "id" | "passwordHash">, cookie: string | undefined, now = Date.now()): boolean {
  if (!share.passwordHash) return true;
  return verifyShareAccess(cookie, { id: share.id, passwordHash: share.passwordHash }, now);
}

/** Notiz der Freigabe — nur, solange sie am Ort der Freigabe liegt. */
async function loadNote(share: PublicShareRow): Promise<PublicNote | null> {
  if (share.kind !== "NOTE" || !share.noteId) return null;
  const note = await prisma.note.findUnique({ where: { id: share.noteId }, select: { id: true, title: true, content: true, updatedAt: true, projectId: true, topicId: true } });
  if (!note || note.projectId !== share.projectId || note.topicId !== share.topicId) return null;
  return note;
}

/** Gespeicherter Link der Freigabe — nur Titel, Adresse, Beschreibung (kein abgerufener Seitentext). */
async function loadBookmark(share: PublicShareRow): Promise<PublicBookmark | null> {
  if (share.kind !== "BOOKMARK" || !share.bookmarkId) return null;
  const b = await prisma.bookmark.findUnique({ where: { id: share.bookmarkId }, select: { title: true, url: true, description: true, projectId: true, topicId: true } });
  if (!b || b.projectId !== share.projectId || b.topicId !== share.topicId) return null;
  return { title: b.title, url: b.url, description: b.description };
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

/**
 * Was die Seite /s/<token> zeigt. `cookie` = Wert des Zugangs-Cookies (nur
 * bei Passwort). Zählt Abrufe und Fehlschläge je Client.
 */
export async function resolvePublicView(token: string, cookie: string | undefined, clientIp: string): Promise<PublicView> {
  if (!publicRateAllows(clientIp)) return MISSING;
  const share = await findValidShare(token);
  const content = share ? (share.kind === "NOTE" ? await loadNote(share) : await loadBookmark(share)) : null;
  if (!share || !content) {
    countPublicMiss(clientIp);
    return MISSING;
  }
  if (!shareUnlocked(share, cookie)) return { state: "password", share };
  return share.kind === "NOTE" ? { state: "note", share, note: content as PublicNote } : { state: "bookmark", share, bookmark: content as PublicBookmark };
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

/**
 * Regel für mitgelieferte Dateien (streng): Eine Datei wird nur ausgeliefert,
 * wenn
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
export async function publicFilesOf(note: PublicNote): Promise<Map<string, FileRow & { kind: PublicFileKind }>> {
  const ids = [...new Set(referencesOf(note.id, note.content).filter((r) => r.type === "FILE").map((r) => r.id))];
  const out = new Map<string, FileRow & { kind: PublicFileKind }>();
  if (ids.length === 0) return out;
  const rows = await prisma.fileEntry.findMany({
    where: { id: { in: ids.slice(0, 500) }, projectId: note.projectId, topicId: note.topicId },
    select: { id: true, name: true, mimeType: true, size: true, sha256: true, projectId: true, topicId: true },
  });
  for (const f of rows) {
    const isRaster = fileKind(f.name, f.mimeType) === "image" && !/\.svg$/i.test(f.name);
    out.set(f.id, { ...f, kind: isRaster ? "image" : "download" });
  }
  return out;
}

/** Eine Datei über /s/<token>/datei/<id> — oder null (dann 404, egal warum). */
export async function resolvePublicFile(token: string, cookie: string | undefined, fileId: string, clientIp: string): Promise<(FileRow & { kind: PublicFileKind }) | null> {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(fileId)) return null;
  const view = await resolvePublicView(token, cookie, clientIp);
  if (view.state !== "note") return null;
  return (await publicFilesOf(view.note)).get(fileId) ?? null;
}
