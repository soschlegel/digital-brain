/**
 * Der Abruf einer Zielseite im Worker (Job "bookmark.fetch").
 *
 * Ablauf: Schalter prüfen → Höflichkeitsabstand je Host und begrenzte
 * Parallelität → `safeFetch` (SSRF-Schutz, ./fetch-http.ts) → Text gewinnen
 * (./page-text.ts) → Ergebnis unter Zeilensperre speichern, nur wenn die
 * Adresse noch dieselbe ist → Index neu aufbauen.
 *
 * Den Titel wählt der Abruf NUR neu (./title.ts, Seitentitel zuerst), wenn
 * er automatisch vergeben war (`titleAuto` bzw. alter Titel aus der
 * Adresse); die Beschreibung füllt er nur, wenn sie leer ist — Eingaben von
 * Personen bleiben unangetastet. Füllt er etwas, zählt `version` hoch (ein offenes
 * Bearbeiten-Formular bekommt dann einen Konflikt statt zu überschreiben).
 *
 * Vorübergehende Fehler (Zeitlimit, 5xx, 429, DNS, Verbindung) wirft der
 * Lauf weiter, damit die Warteschlange mit Backoff wiederholt — höchstens
 * `FETCH_JOB_ATTEMPTS` Versuche. Endgültige Ergebnisse (abgerufen,
 * fehlgeschlagen, blockiert, nicht unterstützt) beenden den Job.
 */
import { Prisma, type Bookmark, type BookmarkFetchState } from "@/lib/generated/prisma/client";

import { audit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { requestIndex } from "@/lib/rag/indexing";
import { publish } from "@/lib/realtime/events";

import { PageFetchError, safeFetch, testAllowedOrigins, type SafeFetchOptions } from "./fetch-http";
import { isBookmarkFetchEnabled } from "./fetch-settings";
import { extractPage, PAGE_TEXT_MAX, type PageMeta } from "./page-text";
import { BOOKMARK_DESCRIPTION_MAX, isAutoTitle } from "./service";
import { chooseBookmarkTitle, isGenericTitle, readableUrlTitle } from "./title";
import { bookmarkHost } from "./url";

/** Mindestabstand zweier Abrufe beim selben Host (je Worker-Prozess). */
export const HOST_GAP_MS = 2000;
/** Höchstens so viele Abrufe gleichzeitig (je Worker-Prozess). */
export const MAX_PARALLEL_FETCHES = 2;
const MESSAGE_MAX = 300;
const TRUNCATED_NOTE = `Sehr lange Seite: Nur die ersten ${PAGE_TEXT_MAX.toLocaleString("de-DE")} Zeichen sind gespeichert und durchsuchbar.`;

export type FetchRunOutcome = "fetched" | "failed" | "blocked" | "unsupported" | "skipped" | "gone" | "stale";

export type RunFetchOptions = {
  signal?: AbortSignal;
  log?: (msg: string) => void;
  /** Nur Tests: Optionen für den Abruf (DNS, Ursprünge, Limits). */
  fetch?: Omit<SafeFetchOptions, "signal">;
  /** Nur Tests: Höflichkeitsabstand. */
  hostGapMs?: number;
};

// ---------------------------------------------------------------------------
// Höflichkeit: Abstand je Host, begrenzte Parallelität (im Prozess)
// ---------------------------------------------------------------------------

const nextSlot = new Map<string, number>();

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** Reserviert synchron den nächsten freien Zeitpunkt für den Host und wartet bis dahin. */
async function waitForHost(host: string, gapMs: number, signal?: AbortSignal): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(host) ?? 0);
  nextSlot.set(host, at + gapMs);
  if (nextSlot.size > 1000) for (const [h, t] of nextSlot) if (t < now) nextSlot.delete(h);
  if (at > now) await sleep(at - now, signal);
}

let active = 0;
const waiting: Array<() => void> = [];

async function withFetchSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_PARALLEL_FETCHES) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

// ---------------------------------------------------------------------------
// Ergebnis speichern
// ---------------------------------------------------------------------------

type Result = {
  state: Exclude<BookmarkFetchState, "NEVER" | "PENDING">;
  message: string | null;
  finalUrl: string | null;
  contentType: string | null;
  title: string | null;
  description: string | null;
  text: string | null;
  /** Eckdaten der Seite für die Erstauswertung (lib/insights). */
  meta: PageMeta | null;
};

function short(s: string): string {
  return s.length > MESSAGE_MAX ? `${s.slice(0, MESSAGE_MAX - 1)}…` : s;
}

/**
 * Neuer automatischer Titel nach einem Abruf. Der bisherige automatische
 * Titel bleibt Kandidat (er kam evtl. aus dem beim Teilen mitgegebenen
 * Titel, der sonst verloren wäre) — außer er ist nur aus der Adresse
 * gebildet oder nichtssagend, dann darf der Anfang der Beschreibung ran.
 */
function autoTitleAfterFetch(current: Pick<Bookmark, "title" | "url">, r: Result, description: string): string {
  const siteName = r.meta?.siteName ?? null;
  const previous = current.title !== readableUrlTitle(current.url) && !isGenericTitle(current.title, current.url, siteName) ? current.title : null;
  return chooseBookmarkTitle({ url: current.url, pageTitle: r.title, siteName, sharedTitle: previous, sharedText: description }).title;
}

async function save(bookmarkId: string, fetchedUrl: string, r: Result): Promise<{ stale: boolean; reindex: boolean }> {
  return prisma.$transaction(async (tx) => {
    // Zeilensperre: gleichzeitiges Bearbeiten wartet bzw. wird erkannt.
    await tx.$executeRaw`SELECT 1 FROM "Bookmark" WHERE "id" = ${bookmarkId} FOR UPDATE`;
    const current = await tx.bookmark.findUnique({ where: { id: bookmarkId } });
    // Adresse inzwischen geändert: Das Ergebnis gehört zur alten (ein neuer Abruf ist eingereiht).
    if (!current || current.url !== fetchedUrl) return { stale: true, reindex: false };
    const ok = r.state === "FETCHED";
    const description = ok && r.description && !current.description.trim() ? r.description.slice(0, BOOKMARK_DESCRIPTION_MAX).trim() : current.description;
    const title = ok && isAutoTitle(current) ? autoTitleAfterFetch(current, r, description) : current.title;
    const filled = title !== current.title || description !== current.description;
    await tx.bookmark.update({
      where: { id: bookmarkId },
      data: {
        fetchState: r.state,
        fetchedAt: new Date(),
        fetchError: r.message ? short(r.message) : null,
        finalUrl: r.finalUrl,
        contentType: r.contentType,
        contentTitle: ok ? r.title : null,
        contentDescription: ok ? r.description : null,
        contentText: ok ? r.text : null,
        contentMeta: ok && r.meta ? (r.meta as Prisma.InputJsonObject) : Prisma.DbNull,
        // Kein Bearbeiten durch eine Person: Änderungszeit bleibt.
        updatedAt: current.updatedAt,
        // Ein neu gewählter Titel bleibt automatisch (ein späterer Abruf darf ihn wieder verbessern).
        ...(filled ? { title, description, version: current.version + 1, ...(title !== current.title ? { titleAuto: true } : {}) } : {}),
      },
    });
    await audit(
      {
        actor: null,
        action: "bookmark.fetch",
        entityType: "Bookmark",
        entityId: bookmarkId,
        projectId: current.projectId,
        topicId: current.topicId,
        details: {
          state: r.state,
          host: r.finalUrl ? bookmarkHost(r.finalUrl) : bookmarkHost(fetchedUrl),
          ...(r.message ? { reason: short(r.message) } : {}),
          ...(title !== current.title ? { titleFilled: true } : {}),
          ...(description !== current.description ? { descriptionFilled: true } : {}),
        },
      },
      tx,
    );
    await publish("bookmark.fetched", { bookmarkId, projectId: current.projectId, topicId: current.topicId }, tx);
    return { stale: false, reindex: ok || filled || current.contentText !== null };
  });
}

// ---------------------------------------------------------------------------
// Lauf
// ---------------------------------------------------------------------------

/**
 * Ruft die Zielseite eines Links ab und speichert das Ergebnis. Wirft bei
 * vorübergehenden Fehlern, solange Versuche übrig sind (der Zustand bleibt
 * „wird abgerufen“ mit Hinweis in `fetchError`).
 */
export async function runBookmarkFetch(
  bookmarkId: string,
  attempt: { attempts: number; maxAttempts: number },
  opts: RunFetchOptions = {},
): Promise<FetchRunOutcome> {
  const b = await prisma.bookmark.findUnique({ where: { id: bookmarkId }, select: { id: true, url: true, archivedAt: true, project: { select: { archivedAt: true } }, topic: { select: { archivedAt: true } } } });
  if (!b) return "gone";
  // Archiviertes Projekt, Topic oder archivierter Link (Hintergrundarbeit ruht) oder ausgeschaltet,
  // während der Job wartete: nichts abrufen, Zustand zurücksetzen — samt Kürzungshinweis zum behaltenen Text.
  if (b.project.archivedAt || b.topic?.archivedAt || b.archivedAt || !(await isBookmarkFetchEnabled())) {
    await prisma.$executeRaw`UPDATE "Bookmark" SET "fetchState" = (CASE WHEN "contentText" IS NULL THEN 'NEVER' ELSE 'FETCHED' END)::"BookmarkFetchState", "fetchError" = CASE WHEN "contentText" IS NOT NULL AND "contentMeta"->>'truncated' = 'true' THEN ${TRUNCATED_NOTE} END WHERE "id" = ${bookmarkId} AND "fetchState" = 'PENDING'`;
    return "skipped";
  }
  const url = b.url;
  let result: Result;
  try {
    const res = await withFetchSlot(async () => {
      await waitForHost(bookmarkHost(url), opts.hostGapMs ?? HOST_GAP_MS, opts.signal);
      return safeFetch(url, { allowOrigins: testAllowedOrigins(), ...opts.fetch, signal: opts.signal });
    });
    const page = await extractPage(res.body, res.contentType, res.charset);
    result = page.ok
      ? {
          state: "FETCHED",
          message: page.page.truncated ? TRUNCATED_NOTE : null,
          finalUrl: res.finalUrl,
          contentType: res.contentType,
          title: page.page.title,
          description: page.page.description,
          text: page.page.text || null,
          meta: page.page.meta ?? null,
        }
      : { state: "UNSUPPORTED", message: page.reason, finalUrl: res.finalUrl, contentType: res.contentType, title: null, description: null, text: null, meta: null };
  } catch (err) {
    const e = err instanceof PageFetchError ? err : new PageFetchError("failed", "Abruf fehlgeschlagen.", true);
    if (!(err instanceof PageFetchError)) opts.log?.(`unerwarteter Fehler: ${String(err)}`);
    if (e.kind === "failed" && e.transient && attempt.attempts < attempt.maxAttempts) {
      await prisma.$executeRaw`UPDATE "Bookmark" SET "fetchError" = ${short(`${e.message} Neuer Versuch folgt (Versuch ${attempt.attempts} von ${attempt.maxAttempts}).`)} WHERE "id" = ${bookmarkId} AND "url" = ${url}`;
      throw e;
    }
    result = {
      state: e.kind === "blocked" ? "BLOCKED" : e.kind === "unsupported" ? "UNSUPPORTED" : "FAILED",
      message: e.message,
      finalUrl: null,
      contentType: null,
      title: null,
      description: null,
      text: null,
      meta: null,
    };
  }
  const saved = await save(bookmarkId, url, result);
  if (saved.stale) return "stale";
  if (saved.reindex) await requestIndex("BOOKMARK", bookmarkId);
  opts.log?.(`${result.state}${result.message ? ` (${result.message})` : ""}`);
  return result.state === "FETCHED" ? "fetched" : result.state === "BLOCKED" ? "blocked" : result.state === "UNSUPPORTED" ? "unsupported" : "failed";
}
