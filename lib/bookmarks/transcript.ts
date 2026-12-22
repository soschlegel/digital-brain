/**
 * Transkript eines Links aus den vorhandenen YouTube-Untertiteln (Issue #98)
 * — Dienste mit Akteur.
 *
 * - Lesen: Leserecht am Ort des Links (VIEWER).
 * - Holen (nur auf Knopfdruck): EDITOR am Ort, nicht im archivierten Projekt
 *   (Regel 7, über `requireContentRole`), Instanz-Schalter „Links abrufen“
 *   an, Anfragegrenze je Nutzer bzw. API-Key. Jeder Versuch steht im
 *   AuditLog (`bookmark.transcript_fetch`) mit Ergebnis.
 * - Erneutes Holen ersetzt das Transkript; ein Fehlversuch lässt ein
 *   vorhandenes Transkript stehen und merkt sich nur den Fehler.
 * - Als Notiz übernehmen: `createNote` am Ort des Links (EDITOR dort).
 *
 * Der Abruf läuft synchron in der Anfrage (zwei kleine Anfragen bei YouTube,
 * je höchstens 15 s) — keine Warteschlange nötig, die Antwort zeigt sofort,
 * ob es ging. Netz: ./youtube-fetch.ts.
 */
import { Prisma, type BookmarkTranscript } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { atLeast, requireContentRole, requireEntryRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { createNote } from "@/lib/content/notes";
import { formatGermanDate, zonedDate } from "@/lib/dates/zone";
import { referenceMarkdown } from "@/lib/content/reference-parse";
import { AppError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { isPlaceArchived } from "@/lib/projects/archive";
import { requestIndex } from "@/lib/rag/indexing";
import { checkRate } from "@/lib/rate-limit";
import { publish } from "@/lib/realtime/events";
import { transcriptNoteMarkdown, transcriptText, type TranscriptSegment } from "@/lib/transcription/format";
import { segmentsFromJson } from "@/lib/transcription/parse";

import { isBookmarkFetchEnabled } from "./fetch-settings";
import { youtubeVideoId, type CaptionTrackInfo } from "./youtube";
import { fetchYoutubeCaptions, type YoutubeErrorCode, type YoutubeHttp } from "./youtube-fetch";

const idInput = z.string().min(1).max(100);
const trackIdInput = z
  .string()
  .max(120)
  .regex(/^[A-Za-z0-9._~-]+$/, "Ungültige Spur.");

export const YOUTUBE_FETCH_DISABLED = "Links abrufen ist ausgeschaltet – ein Admin kann es unter Verwaltung → Administration einschalten.";
export const NOT_YOUTUBE = "Dieser Link ist kein YouTube-Video.";

const trackSchema = z.array(z.object({ id: z.string(), language: z.string(), name: z.string(), kind: z.enum(["MANUAL", "AUTO"]) }));

function tracksFromJson(v: unknown): CaptionTrackInfo[] {
  const r = trackSchema.safeParse(v);
  return r.success ? r.data : [];
}

export type BookmarkTranscriptInfo = {
  videoId: string;
  segments: TranscriptSegment[];
  language: string | null;
  languageName: string | null;
  kind: BookmarkTranscript["kind"];
  fetchedAt: Date | null;
};

export type BookmarkTranscriptView = {
  /** Video-Id der aktuellen Adresse; null = kein YouTube-Video (Abschnitt entfällt). */
  videoId: string | null;
  /** Gespeichertes Transkript zu genau diesem Video. */
  transcript: BookmarkTranscriptInfo | null;
  /** Letzter Fehlversuch (zu diesem Video). */
  error: { code: string | null; message: string; at: Date | null } | null;
  /** Beim letzten Abruf angebotene Spuren. */
  tracks: CaptionTrackInfo[];
  /** Darf holen (EDITOR, nicht archiviert). */
  canFetch: boolean;
  /** Darf als Notiz übernehmen (EDITOR, nicht archiviert). */
  canWrite: boolean;
  archived: boolean;
  /** Instanz-Schalter „Links abrufen“. */
  enabled: boolean;
};

async function loadBookmark(bookmarkId: string) {
  const b = await prisma.bookmark.findUnique({ where: { id: idInput.parse(bookmarkId) }, include: { transcript: true } });
  if (!b) throw new NotFoundError("Link nicht gefunden.");
  return b;
}

/** Gilt das gespeicherte Transkript für das Video der aktuellen Adresse? */
function currentRow(row: BookmarkTranscript | null, videoId: string | null): BookmarkTranscript | null {
  return row && videoId && row.videoId === videoId ? row : null;
}

function infoOf(row: BookmarkTranscript): BookmarkTranscriptInfo | null {
  if (row.text === null) return null;
  return { videoId: row.videoId, segments: segmentsFromJson(row.segments), language: row.language, languageName: row.languageName, kind: row.kind, fetchedAt: row.fetchedAt };
}

/** Transkript-Abschnitt der Detailseite bzw. MCP (Leserecht am Link). */
export async function getBookmarkTranscript(actor: Actor, bookmarkId: string): Promise<BookmarkTranscriptView> {
  const b = await loadBookmark(bookmarkId);
  const role = await requireContentRole(actor, { projectId: b.projectId, topicId: b.topicId }, "VIEWER");
  const videoId = youtubeVideoId(b.url);
  const row = currentRow(b.transcript, videoId);
  // Archiv des Orts (Projekt, Topic) oder des Links selbst (Regel 7/7a/7b).
  const archived = b.archivedAt !== null || (await isPlaceArchived(b));
  const editor = atLeast(role, "EDITOR") && !archived;
  return {
    videoId,
    transcript: row ? infoOf(row) : null,
    error: row?.error ? { code: row.errorCode, message: row.error, at: row.errorAt } : null,
    tracks: row ? tracksFromJson(row.tracks) : [],
    canFetch: editor && videoId !== null,
    canWrite: editor,
    archived,
    enabled: await isBookmarkFetchEnabled(),
  };
}

export type FetchTranscriptResult = { ok: true; language: string; kind: "MANUAL" | "AUTO"; segments: number } | { ok: false; code: YoutubeErrorCode; message: string };

/**
 * „Transkript von YouTube holen“ (EDITOR). `trackId` = gewünschte Spur aus
 * der Sprachwahl, sonst die Vorgabe (deutsch manuell → Original manuell →
 * automatisch erzeugt). Fehler beim Abruf sind ein Ergebnis (`ok: false`),
 * kein Wurf; fehlende Rechte, Archiv, Schalter aus und Anfragegrenze werfen.
 */
export async function fetchBookmarkTranscript(
  actor: Actor,
  bookmarkId: string,
  opts: { trackId?: string | null } = {},
  deps: { http?: YoutubeHttp } = {},
): Promise<FetchTranscriptResult> {
  const trackId = opts.trackId ? trackIdInput.parse(opts.trackId) : null;
  const b = await loadBookmark(bookmarkId);
  const place = { projectId: b.projectId, topicId: b.topicId };
  await requireEntryRole(actor, { ...place, archivedAt: b.archivedAt }, "EDITOR");
  const videoId = youtubeVideoId(b.url);
  if (!videoId) throw new ValidationError(NOT_YOUTUBE);
  if (!(await isBookmarkFetchEnabled())) throw new ValidationError(YOUTUBE_FETCH_DISABLED);
  const rate = checkRate("youtubeTranscript", actor.kind === "apiKey" ? `key:${actor.apiKeyId}` : actor.userId);
  if (!rate.ok) throw new AppError(`Zu viele Abrufe bei YouTube. Bitte in ${rate.retryAfter} s erneut versuchen.`, 429);

  const res = await fetchYoutubeCaptions(videoId, { trackId, http: deps.http });
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    // Adresse inzwischen geändert? Dann gehört das Ergebnis zu keinem Video mehr.
    const fresh = await tx.bookmark.findUnique({ where: { id: b.id }, select: { url: true, projectId: true, topicId: true } });
    if (!fresh || youtubeVideoId(fresh.url) !== videoId) throw new ValidationError("Die Adresse des Links wurde inzwischen geändert. Bitte neu laden.");
    const existing = await tx.bookmarkTranscript.findUnique({ where: { bookmarkId: b.id } });
    const keep = currentRow(existing, videoId);
    if (res.ok) {
      const data = {
        videoId,
        source: "YOUTUBE",
        text: transcriptText(res.segments),
        segments: res.segments as unknown as Prisma.InputJsonArray,
        language: res.track.language,
        languageName: res.track.name,
        kind: res.track.kind,
        fetchedAt: now,
        fetchedById: actor.userId,
        tracks: res.tracks as unknown as Prisma.InputJsonArray,
        errorCode: null,
        error: null,
        errorAt: null,
      };
      await tx.bookmarkTranscript.upsert({ where: { bookmarkId: b.id }, create: { bookmarkId: b.id, ...data }, update: data });
    } else {
      // Fehlversuch: ein vorhandenes Transkript zu diesem Video bleibt stehen.
      const err = { errorCode: res.code, error: res.message.slice(0, 1000), errorAt: now, ...(res.tracks ? { tracks: res.tracks as unknown as Prisma.InputJsonArray } : {}) };
      const reset = { videoId, text: null, segments: Prisma.DbNull, language: null, languageName: null, kind: null, fetchedAt: null, fetchedById: null, tracks: Prisma.DbNull };
      if (keep) await tx.bookmarkTranscript.update({ where: { bookmarkId: b.id }, data: err });
      else await tx.bookmarkTranscript.upsert({ where: { bookmarkId: b.id }, create: { bookmarkId: b.id, ...reset, ...err }, update: { ...reset, ...err } });
    }
    await audit(
      {
        actor,
        action: "bookmark.transcript_fetch",
        entityType: "Bookmark",
        entityId: b.id,
        projectId: fresh.projectId,
        topicId: fresh.topicId,
        details: res.ok
          ? { videoId, ok: true, language: res.track.language, kind: res.track.kind, segments: res.segments.length, replaced: Boolean(keep?.text) }
          : { videoId, ok: false, code: res.code },
      },
      tx,
    );
    await publish("bookmark.fetched", { bookmarkId: b.id, projectId: fresh.projectId, topicId: fresh.topicId }, tx);
    return res;
  });
  if (!result.ok) return { ok: false, code: result.code, message: result.message };
  await requestIndex("BOOKMARK", b.id);
  return { ok: true, language: result.track.language, kind: result.track.kind, segments: result.segments.length };
}

/** Herkunftszeile für Notiz und Oberfläche. */
export function youtubeOriginLine(t: Pick<BookmarkTranscriptInfo, "languageName" | "language" | "kind" | "fetchedAt">): string {
  const lang = t.languageName || t.language || "unbekannte Sprache";
  const kind = t.kind === "AUTO" ? "automatisch erzeugt" : "vom Kanal";
  const at = t.fetchedAt ? `, abgerufen am ${formatGermanDate(zonedDate(t.fetchedAt))}` : "";
  const warn = t.kind === "AUTO" ? " Automatisch erzeugte Untertitel können Fehler enthalten." : "";
  return `Text aus den YouTube-Untertiteln (${lang}, ${kind})${at}.${warn}`;
}

/** „Als Notiz übernehmen“: Notiz am Ort des Links, verlinkt den gespeicherten Link. */
export async function bookmarkTranscriptToNote(actor: Actor, bookmarkId: string): Promise<{ noteId: string; projectId: string; topicId: string | null }> {
  const view = await getBookmarkTranscript(actor, bookmarkId);
  const t = view.transcript;
  if (!t || t.segments.length === 0) throw new ValidationError("Es gibt noch kein Transkript.");
  const b = await loadBookmark(bookmarkId);
  const content = transcriptNoteMarkdown({
    sourceLink: referenceMarkdown({ type: "BOOKMARK", id: b.id, title: b.title }),
    originLine: youtubeOriginLine(t),
    segments: t.segments,
  });
  const note = await createNote(actor, { projectId: b.projectId, topicId: b.topicId, title: `Transkript: ${b.title}`.slice(0, 200), content });
  return { noteId: note.id, projectId: note.projectId, topicId: note.topicId };
}
