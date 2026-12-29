/**
 * Zielseiten gespeicherter Links abrufen — Einreihen und Schalter
 * (Server und Worker). Der eigentliche Abruf läuft im Worker
 * (./fetch-run.ts, Handler worker/handlers/bookmarks.ts).
 *
 * - Nur bei eingeschaltetem Abruf (./fetch-settings.ts).
 * - Eingereiht wird nach dem COMMIT von „Link anlegen“ und „Adresse
 *   ändern“, über „Neu abrufen“ (EDITOR am Ort des Links) und beim
 *   Einschalten für den Bestand (gedrosselt: ein Abruf je
 *   `BACKFILL_SPACING_MS`).
 * - Ein Job je Link (dedupeKey); „Neu abrufen“ während eines wartenden
 *   Wiederholungsversuchs zieht diesen vor.
 * - Zustandsänderungen setzen `updatedAt` NICHT: Der Abruf ist keine
 *   Bearbeitung durch eine Person (Liste und „geändert am“ bleiben stabil).
 */
import { z } from "zod";

import { requireEntryRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { enqueue } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

import { isBookmarkFetchEnabled, writeBookmarkFetchEnabled } from "./fetch-settings";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Zielseite eines Links abrufen und auswerten (./fetch-run.ts). */
    "bookmark.fetch": { bookmarkId: string };
    /** Bestand einreihen: noch nie abgerufene Links, gedrosselt. */
    "bookmark.fetch.backfill": Record<string, never>;
  }
}

/** Versuche je Abruf (vorübergehende Fehler: Zeitlimit, 5xx, 429, DNS). */
export const FETCH_JOB_ATTEMPTS = 3;
/** Abstand der Abrufe beim Bestandsabruf. */
export const BACKFILL_SPACING_MS = 3000;
/** Links je Bestandslauf; danach stellt sich der Lauf selbst erneut ein. */
export const BACKFILL_BATCH = 500;

const bookmarkIdInput = z.string().min(1).max(100);

export function fetchDedupeKey(bookmarkId: string): string {
  return `bookmark.fetch:${bookmarkId}`;
}

/**
 * Stellt den Abruf eines Links ein (ohne Rechteprüfung — nur nach geprüften
 * Diensten aufrufen) und setzt den Zustand auf „wird abgerufen“.
 */
export async function requestBookmarkFetch(bookmarkId: string, opts: { runAt?: Date } = {}): Promise<void> {
  // Rohes SQL: `updatedAt` bleibt unverändert (Prisma setzte es sonst neu).
  // Ein Hinweis bei FETCHED heißt „Text gekürzt“: am gespeicherten Text merken, damit ihn
  // ein übersprungener Abruf zurückgeben kann (Issue #180; ./fetch-run.ts).
  await prisma.$executeRaw`UPDATE "Bookmark" SET
    "contentMeta" = CASE WHEN "fetchState" = 'FETCHED' AND "fetchError" IS NOT NULL THEN COALESCE("contentMeta", '{}'::jsonb) || '{"truncated": true}'::jsonb ELSE "contentMeta" END,
    "fetchState" = 'PENDING', "fetchError" = NULL WHERE "id" = ${bookmarkId}`;
  const job = await enqueue("bookmark.fetch", { bookmarkId }, { dedupeKey: fetchDedupeKey(bookmarkId), maxAttempts: FETCH_JOB_ATTEMPTS, runAt: opts.runAt });
  if (job.deduplicated && !opts.runAt) {
    // Wartet ein Wiederholungsversuch (Backoff), soll er jetzt laufen.
    const pulled = await prisma.job.updateMany({ where: { id: job.id, status: "PENDING", runAt: { gt: new Date() } }, data: { runAt: new Date() } });
    if (pulled.count > 0) await publish("job.enqueued", { jobType: "bookmark.fetch" });
  }
}

/** Nach Anlegen bzw. neuer Adresse: abrufen, falls eingeschaltet. */
export async function requestBookmarkFetchIfEnabled(bookmarkId: string): Promise<boolean> {
  if (!(await isBookmarkFetchEnabled())) return false;
  await requestBookmarkFetch(bookmarkId);
  return true;
}

/** „Neu abrufen“ — braucht EDITOR am Ort des Links und den eingeschalteten Abruf. */
export async function refetchBookmark(actor: Actor, bookmarkId: string): Promise<void> {
  const b = await prisma.bookmark.findUnique({ where: { id: bookmarkIdInput.parse(bookmarkId) }, select: { id: true, projectId: true, topicId: true, url: true, archivedAt: true } });
  if (!b) throw new NotFoundError("Link nicht gefunden.");
  await requireEntryRole(actor, b, "EDITOR");
  if (!(await isBookmarkFetchEnabled())) throw new ValidationError("Das Abrufen von Zielseiten ist in dieser Installation ausgeschaltet.");
  await requestBookmarkFetch(b.id);
  await audit({ actor, action: "bookmark.fetch_request", entityType: "Bookmark", entityId: b.id, projectId: b.projectId, topicId: b.topicId, details: { url: b.url } });
}

/**
 * Schalter der Administration. Beim Einschalten wird der Bestand
 * eingereiht (ein Job, der seinerseits gedrosselt einreiht).
 */
export async function setBookmarkFetch(actor: Actor, enabled: boolean): Promise<void> {
  const changed = await writeBookmarkFetchEnabled(actor, enabled);
  if (enabled && changed) await enqueue("bookmark.fetch.backfill", {}, { dedupeKey: "bookmark.fetch.backfill", maxAttempts: 3 });
}

/**
 * Bestandslauf (Worker): bis zu `BACKFILL_BATCH` noch nie abgerufene Links
 * mit wachsendem Abstand einreihen. Sind es mehr, stellt er sich nach dem
 * letzten eingereihten Abruf erneut ein. Liefert die Zahl der Links.
 */
export async function runBookmarkFetchBackfill(now = new Date()): Promise<number> {
  if (!(await isBookmarkFetchEnabled())) return 0;
  // Ohne archivierte Projekte, Topics und Links (Regel 7/7a/7b) — dort ruht der Abruf.
  const rows = await prisma.bookmark.findMany({
    where: { fetchState: "NEVER", archivedAt: null, project: { archivedAt: null }, OR: [{ topicId: null }, { topic: { archivedAt: null } }] },
    select: { id: true },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: BACKFILL_BATCH,
  });
  for (const [i, r] of rows.entries()) {
    await requestBookmarkFetch(r.id, { runAt: new Date(now.getTime() + i * BACKFILL_SPACING_MS) });
  }
  if (rows.length === BACKFILL_BATCH) {
    await enqueue("bookmark.fetch.backfill", {}, { dedupeKey: "bookmark.fetch.backfill.next", maxAttempts: 3, runAt: new Date(now.getTime() + rows.length * BACKFILL_SPACING_MS) });
  }
  return rows.length;
}
