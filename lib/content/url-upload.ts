/**
 * Datei von einer Adresse laden lassen (MCP `upload_file`/`replace_file` mit
 * `url`): Der SERVER holt die Datei — die Bytes gehen nicht durch das Modell.
 *
 * Ablauf: Regel 5c (lib/access `canLoadFileFromUrl`: Instanz-Schalter
 * „Zielseiten abrufen“ + Schalter am Key + WRITE-Scope) → Anfragegrenze je
 * Key → `createFile`/`replaceFile` prüfen das Recht am Ziel UND ERST DANN
 * wird die Adresse abgerufen (Inhalt als Funktion) → Datenstrom mit hartem
 * Größen- und Zeitlimit direkt in die Ablage (`safeDownload`, SSRF-Schutz
 * wie beim Link-Abruf, nur https).
 *
 * Der MIME-Typ folgt dem Dateinamen (lib/content/mime.ts); der Content-Type
 * der Gegenseite zählt bewusst nicht — eine fremde Seite soll nicht
 * bestimmen, wie die App eine Datei ausliefert.
 *
 * AuditLog (`file.create`/`file.replace`, Kanal API_KEY): Herkunft und
 * Adresse OHNE Query und Fragment — Signaturen vorab signierter Adressen
 * (Zugangsdaten) gehören nicht dauerhaft ins Protokoll. Dafür steht die
 * LÄNGE der Query dabei: Ein auffällig langer Query-Teil ist das Zeichen
 * eines Abflussversuchs (Prompt-Injection schreibt Daten in die Adresse).
 */
import { canLoadFileFromUrl, type Actor } from "@/lib/access";
import { PageFetchError, safeDownload, testAllowedOrigins } from "@/lib/bookmarks/fetch-http";
import { isBookmarkFetchEnabled } from "@/lib/bookmarks/fetch-settings";
import { positiveIntFromEnv } from "@/lib/env-number";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import type { FileEntry } from "@/lib/generated/prisma/client";
import type { LookupFn } from "@/lib/git/mirror-url";
import { checkRate } from "@/lib/rate-limit";

import { createFile, replaceFile, type AuditExtra } from "./files";
import { formatBytes, maxUploadBytes } from "./storage";

/** Gesamtzeit für Verbindung, Weiterleitungen und Lesen — muss in eine MCP-Anfrage passen. */
export const URL_UPLOAD_TIMEOUT_MS = 45_000;
const DEFAULT_URL_UPLOAD_BYTES = 50 * 1024 * 1024;
export const URL_MAX_LENGTH = 2048;

/**
 * Größte Datei, die der Server von einer Adresse lädt:
 * `MCP_URL_UPLOAD_MAX_BYTES` (Standard 50 MB), höchstens `MAX_UPLOAD_BYTES`.
 * Größer als die Grenze für `base64`, weil die Bytes nicht durch das Modell
 * und nicht durch die MCP-Anfrage gehen.
 */
export function urlUploadLimit(env: Record<string, string | undefined> = process.env): number {
  return Math.min(positiveIntFromEnv(env.MCP_URL_UPLOAD_MAX_BYTES, DEFAULT_URL_UPLOAD_BYTES), maxUploadBytes());
}

/** Nur für Tests: Auflösung, erlaubter lokaler Ursprung, Zeitlimit. */
export type UrlFetchDeps = { lookup?: LookupFn; allowOrigins?: readonly string[]; timeoutMs?: number };

/** Darf dieser Akteur JETZT Dateien von Adressen laden (Regel 5c)? Liest den Instanz-Schalter nur bei Bedarf. */
export async function urlUploadsAllowed(actor: Actor): Promise<boolean> {
  if (actor.kind !== "apiKey" || actor.fileFromUrl !== true) return false;
  return canLoadFileFromUrl(actor, { pageFetchEnabled: await isBookmarkFetchEnabled() });
}

/** Regel 5c gilt nicht (Schalter am Key, Instanz-Schalter, kein WRITE-Scope) — mit Grund. */
export class UrlUploadNotAllowedError extends AccessDeniedError {}

async function requireUrlUploads(actor: Actor): Promise<void> {
  const pageFetchEnabled = await isBookmarkFetchEnabled();
  if (canLoadFileFromUrl(actor, { pageFetchEnabled })) return;
  // Gründe nur zur Erklärung — entschieden hat canLoadFileFromUrl.
  if (actor.kind !== "apiKey" || actor.fileFromUrl !== true) {
    throw new UrlUploadNotAllowedError("Dieser API-Key darf keine Dateien von Adressen laden (Schalter „Darf Dateien von Adressen laden“ ist aus).");
  }
  if (!pageFetchEnabled) {
    throw new UrlUploadNotAllowedError("Das Abrufen fremder Adressen ist auf dieser Instanz ausgeschaltet (Verwaltung: „Zielseiten gespeicherter Links abrufen“).");
  }
  throw new UrlUploadNotAllowedError("Dieser API-Key darf nirgends schreiben.");
}

/**
 * Prüft Form und Schema der Adresse vor jedem Netzzugriff. `allowOrigins`:
 * Test-Ursprünge (http://127.0.0.1:<port>, nur mit Test-Datenbank).
 */
export function parseUploadUrl(raw: string, allowOrigins: readonly string[] = []): URL {
  const value = raw.trim();
  if (!value || value.length > URL_MAX_LENGTH) throw new ValidationError(`„url“ fehlt oder ist länger als ${URL_MAX_LENGTH} Zeichen.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ValidationError("„url“ ist keine gültige Adresse.");
  }
  if (url.protocol !== "https:" && !allowOrigins.includes(url.origin)) throw new ValidationError("„url“ muss mit https:// beginnen.");
  if (url.username || url.password) throw new ValidationError("„url“ darf keine Zugangsdaten enthalten.");
  return url;
}

/** Was über die Adresse ins AuditLog kommt (ohne Query und Fragment, siehe oben). */
export function auditableUrl(url: URL): AuditExtra {
  const query = url.search.startsWith("?") ? url.search.slice(1) : url.search;
  return { source: "url", sourceUrl: `${url.origin}${url.pathname}`.slice(0, 500), sourceQueryChars: query.length };
}

function fetchFailure(err: unknown): never {
  if (err instanceof PageFetchError) throw new ValidationError(`Die Datei ließ sich von der Adresse nicht laden: ${err.message}`);
  throw err;
}

/**
 * Inhalt als Funktion: Der Abruf beginnt erst, wenn `createFile`/
 * `replaceFile` das Ziel geprüft haben. Trägt Weiterleitungsziel und Zahl
 * der Weiterleitungen in `audit` nach (der Eintrag entsteht nach dem Lesen).
 */
function allowedTestOrigins(deps: UrlFetchDeps | undefined): readonly string[] {
  return deps?.allowOrigins ?? testAllowedOrigins();
}

function downloadSource(url: URL, audit: AuditExtra, deps: UrlFetchDeps | undefined) {
  return async () => {
    const dl = await safeDownload(url.toString(), {
      timeoutMs: deps?.timeoutMs ?? URL_UPLOAD_TIMEOUT_MS,
      maxBytes: urlUploadLimit(),
      lookup: deps?.lookup,
      allowOrigins: allowedTestOrigins(deps),
    });
    if (dl.redirects > 0) {
      const final = new URL(dl.finalUrl);
      audit.finalHost = final.host;
      audit.redirects = dl.redirects;
    }
    return dl.stream;
  };
}

function rateOrThrow(actor: Actor): void {
  const key = actor.kind === "apiKey" ? actor.apiKeyId : actor.userId;
  const rate = checkRate("urlUpload", key);
  if (!rate.ok) throw new ValidationError(`Zu viele Dateien von Adressen in kurzer Zeit. Bitte in ${rate.retryAfter} s erneut versuchen.`);
}

/** Neue Datei aus einer Adresse (Regel 5c + EDITOR am Ziel). */
export async function createFileFromUrl(
  actor: Actor,
  input: { projectId: string; topicId?: string | null; folder?: string; name: string; url: string },
  deps?: UrlFetchDeps,
): Promise<FileEntry> {
  await requireUrlUploads(actor);
  const url = parseUploadUrl(input.url, allowedTestOrigins(deps));
  rateOrThrow(actor);
  const audit = auditableUrl(url);
  const limit = urlUploadLimit();
  return createFile(actor, {
    projectId: input.projectId,
    topicId: input.topicId,
    folder: input.folder,
    name: input.name,
    content: downloadSource(url, audit, deps),
    maxBytes: limit,
    auditDetails: audit,
  }).catch(fetchFailure);
}

/** Neue Version aus einer Adresse (Regel 5c + EDITOR an der Datei, `baseVersion` Pflicht). */
export async function replaceFileFromUrl(
  actor: Actor,
  fileId: string,
  input: { url: string; baseVersion: number; name?: string },
  deps?: UrlFetchDeps,
): Promise<FileEntry> {
  await requireUrlUploads(actor);
  const url = parseUploadUrl(input.url, allowedTestOrigins(deps));
  rateOrThrow(actor);
  const audit = auditableUrl(url);
  return replaceFile(actor, fileId, {
    content: downloadSource(url, audit, deps),
    name: input.name,
    maxBytes: urlUploadLimit(),
    baseVersion: input.baseVersion,
    auditDetails: audit,
  }).catch(fetchFailure);
}

/** Für Beschreibungen und Meldungen. */
export function urlUploadLimitText(): string {
  return formatBytes(urlUploadLimit());
}
