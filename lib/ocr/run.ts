/**
 * Texterkennung gescannter PDFs und Fotos (Issue #61) — lokal mit Tesseract,
 * ohne KI und ohne Netz.
 *
 * Ablauf: Die Indexierung einer Datei merkt „Scan“ (keine bzw. kaum
 * Textebene, lib/rag/extract.ts) → `requestOcr` stellt den Job `ocr.run` ein
 * (eigene Bahn für lange Läufe, worker/handlers/ocr.ts) → je Seite rastert
 * `pdftoppm` das PDF in ein Graustufenbild, `tesseract` liest es (Deutsch
 * und Englisch) → Ergebnis in `FileOcr` für genau diesen Inhalt (SHA-256) →
 * die Datei wird neu indexiert; `fileSource.load` setzt den erkannten Text
 * in die leeren Seiten ein.
 *
 * Sicherheit und Last wie bei der Transkription (lib/transcription/tools.ts):
 * nur `spawn` mit fester Argumentliste, nur geprüfte Pfade unter DATA_DIR,
 * minimale Umgebung, nice 19, ein Thread (OMP_THREAD_LIMIT=1), Zeitlimit je
 * Seite und je Datei, Seitenzahl begrenzt. Was nach dem Zeitlimit fehlt,
 * bleibt ohne Text (Meldung am Ergebnis). Von selbst wiederholt die App nichts;
 * ließ sich gar keine Seite lesen, geht es mit „Erneut lesen“ (`retryOcr`).
 */
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

import { requireContentRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { fileKind, imageContentType } from "@/lib/content/mime";
import { pagesWithoutText } from "@/lib/content/sources";
import { blobExists, blobPath } from "@/lib/content/storage";
import { dataPath } from "@/lib/data-dir";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { enqueue } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";
import { requestIndex } from "@/lib/rag/indexing";
import { assertDataPath, runTool, ToolError } from "@/lib/transcription/tools";

import { OCR_DPI, OCR_IMAGE_TYPES, OCR_LANGUAGES, OCR_MAX_IMAGE_BYTES, OCR_PAGE_TIMEOUT_MS, ocrBin, ocrMaxPages, ocrTimeoutMs } from "./config";
import { hasImageSignature, imageReadProblem, NOT_AN_IMAGE } from "./image";
import { joinNotes, limitNote, noteSaysNothingRead, unreadableNote, type PageFailure } from "./notes";
import { knownPageCount, type OcrPage } from "./pages";
import { DAMAGED_PAGE, rasterizePage } from "./raster";
import { isOcrEnabled, ocrStatus } from "./settings";
import { tiffPageCount } from "./tiff";

export type OcrPayload = { fileId: string; sha256: string; pages?: number[]; pagesTotal?: number; force?: boolean };

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /**
     * Texterkennung einer Datei (lib/ocr/run.ts). `pages`: Seiten ohne Textebene
     * (PDF, ab 1), höchstens bis zur Seitengrenze; `pagesTotal`: wie viele es
     * vor dem Kürzen waren (nur, wenn gekürzt wurde; fehlt in alten Aufträgen).
     * `force`: „Erneut lesen“ — auch, wenn für den Inhalt schon ein Ergebnis
     * ohne gelesene Seite gespeichert ist (`ocrReadNothing`; jedes andere bleibt).
     */
    "ocr.run": OcrPayload;
  }
}


export function ocrDedupeKey(fileId: string): string {
  return `ocr:${fileId}`;
}

/** Ist die Datei grundsätzlich ein Fall für die Texterkennung (PDF oder Rasterbild)? */
export function ocrCandidate(f: { name: string; mimeType: string; size: number }): boolean {
  const kind = fileKind(f.name, f.mimeType);
  if (kind === "pdf") return true;
  return kind === "image" && ocrImageProblem(f) === null;
}

/** Bilder, die Browser bzw. App nicht als Foto führen, Anwender aber schon (iPhone-Fotos). */
const FOREIGN_IMAGE = /\.(heic|heif)$/i;

/**
 * Warum die Texterkennung dieses Bild nie liest (Größe, Format) — null, wenn
 * sie es kann oder es kein Bild ist. Sonst sähe es aus, als käme noch etwas.
 */
export function ocrImageProblem(f: { name: string; mimeType: string; size: number }): string | null {
  const kind = fileKind(f.name, f.mimeType);
  if (kind !== "image" && !(kind === "other" && (f.mimeType.startsWith("image/") || FOREIGN_IMAGE.test(f.name)))) return null;
  const type = kind === "image" ? imageContentType(f.name) : null;
  if (!type || !OCR_IMAGE_TYPES.has(type)) return "Nicht gelesen: Dieses Bildformat wird nicht unterstützt (möglich sind PNG, JPEG, TIFF, WebP, BMP und GIF).";
  if (f.size > OCR_MAX_IMAGE_BYTES) return `Nicht gelesen: Das Bild ist größer als ${OCR_MAX_IMAGE_BYTES / 1024 / 1024} MB.`;
  return null;
}

// ---------------------------------------------------------------------------
// Argumente (fest, nur geprüfte Pfade)
// ---------------------------------------------------------------------------

/** pdftoppm: genau eine Seite als Graustufen-PNG `<outBase>.png`. */
export function pdftoppmArgs(opts: { input: string; page: number; outBase: string; dpi?: number }): string[] {
  if (!Number.isInteger(opts.page) || opts.page < 1 || opts.page > 100_000) throw new Error("Ungültige Seite.");
  const p = String(opts.page);
  return ["-f", p, "-l", p, "-r", String(opts.dpi ?? OCR_DPI), "-gray", "-png", "-singlefile", assertDataPath(opts.input), assertDataPath(opts.outBase)];
}

/**
 * tesseract: Text auf die Standardausgabe, Deutsch und Englisch, automatische
 * Seitenaufteilung. `tiffPage`: nur diese Seite (ab 1) eines mehrseitigen TIFF;
 * ohne Angabe liest tesseract alle.
 */
export function tesseractArgs(input: string, tiffPage?: number): string[] {
  if (tiffPage !== undefined && (!Number.isInteger(tiffPage) || tiffPage < 1 || tiffPage > 100_000)) throw new Error("Ungültige Seite.");
  return [assertDataPath(input), "stdout", "-l", OCR_LANGUAGES, "--psm", "3", ...(tiffPage === undefined ? [] : ["-c", `tessedit_page_number=${tiffPage - 1}`])];
}

/** Erkannter Text: Steuerzeichen raus, Leerzeilen zusammen. Kaum Buchstaben (Foto ohne Schrift) = leer. */
export function cleanOcrText(raw: string): string {
  const t = raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const letters = (t.match(/\p{L}/gu) ?? []).length;
  return letters >= 20 ? t : "";
}

// ---------------------------------------------------------------------------
// Einreihen
// ---------------------------------------------------------------------------

/**
 * Nach der Indexierung einer Datei ohne (genug) Textebene: Job einstellen,
 * wenn die Erkennung an ist, Tesseract da ist und für diesen Inhalt noch
 * kein Ergebnis vorliegt. Liefert, ob eingestellt wurde.
 */
export async function requestOcr(fileId: string, opts: { pages?: number[]; runAt?: Date } = {}): Promise<boolean> {
  const f = await prisma.fileEntry.findUnique({ where: { id: fileId }, select: { name: true, mimeType: true, size: true, sha256: true, ocr: { select: { sha256: true } }, project: { select: { archivedAt: true } }, topic: { select: { archivedAt: true } } } });
  // Archiviertes Projekt oder Topic (Regel 7/7a): ruht.
  if (!f || f.project.archivedAt || f.topic?.archivedAt || !ocrCandidate(f)) return false;
  if (f.ocr?.sha256 === f.sha256) return false;
  const status = await ocrStatus();
  if (!status.ready) return false;
  if (fileKind(f.name, f.mimeType) === "pdf" && !status.pdftoppm) return false;
  const pages = opts.pages?.slice(0, ocrMaxPages());
  // Ohne die ursprüngliche Zahl wüsste der Lauf nicht, dass Seiten fehlen (Issue #167).
  const cut = pages && opts.pages && opts.pages.length > pages.length ? { pagesTotal: opts.pages.length } : {};
  const job = await enqueue("ocr.run", { fileId, sha256: f.sha256, ...(pages?.length ? { pages, ...cut } : {}) }, { dedupeKey: ocrDedupeKey(fileId), maxAttempts: 2, runAt: opts.runAt });
  return !job.deduplicated;
}

/** Warum die Texterkennung diese Datei gerade nicht lesen kann (Format, ausgeschaltet, Programm fehlt) — null, wenn sie es kann. */
async function ocrBlocker(f: { name: string; mimeType: string; size: number }): Promise<string | null> {
  if (!ocrCandidate(f)) return ocrImageProblem(f) ?? "Diese Datei ist kein Scan und kein Foto.";
  const status = await ocrStatus();
  if (status.reason) return status.reason;
  return fileKind(f.name, f.mimeType) === "pdf" && !status.pdftoppm ? "pdftoppm ist auf diesem Server nicht verfügbar (PDFTOPPM_BIN)." : null;
}

/** Wartet oder läuft für die Datei schon eine Texterkennung oder das Bildmodell? */
async function isBeingRead(fileId: string): Promise<boolean> {
  return (await prisma.job.count({ where: { type: { in: ["ocr.run", "llm.vision"] }, status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["fileId"], equals: fileId } } })) > 0;
}

type OcrResult = { sha256: string; state: string; pages: unknown; pagesDone: number; pageCount: number; message: string | null };

/** Felder für `ocrReadNothing`. */
const RESULT_SELECT = { sha256: true, state: true, pages: true, pagesDone: true, pageCount: true, message: true } as const;

/**
 * Ließ sich keine einzige Seite lesen (fehlgeschlagen, oder jede versuchte
 * Seite scheiterte, etwa am Zeitlimit)? Die eine Regel für „Erneut lesen“:
 * Knopf, Dienst und Lauf fragen hier. Ein sauberer Lauf ohne Fund (Foto ohne
 * Schrift) zählt nicht: Er fände wieder nichts.
 */
export function ocrReadNothing(r: Omit<OcrResult, "sha256">): boolean {
  if (r.state === "FAILED") return true;
  // Ohne Meldung war nichts zu lesen (PDF ohne Seiten).
  if (r.message === null || (Array.isArray(r.pages) && r.pages.length > 0)) return false;
  return r.pagesDone === 0 || noteSaysNothingRead(r.message, r);
}

/** Kann „Erneut lesen“ an dieser Datei angeboten werden? (ohne Rechteprüfung und ohne Blick auf laufende Aufträge — beides macht der Aufrufer) */
export async function ocrRetryAvailable(f: { name: string; mimeType: string; size: number; sha256: string }, ocr: OcrResult | null): Promise<boolean> {
  return ocr?.sha256 === f.sha256 && ocrReadNothing(ocr) && (await ocrBlocker(f)) === null;
}

/**
 * „Erneut lesen“ (EDITOR, nicht im Archiv): stellt die Texterkennung einer
 * Datei neu ein, von deren Inhalt sich keine Seite lesen ließ (`ocrReadNothing`,
 * Issues #180, #182). Das alte Ergebnis bleibt stehen, bis der neue Lauf ihn ersetzt. Liefert false,
 * wenn die Datei schon gelesen wird.
 */
export async function retryOcr(actor: Actor, fileId: string): Promise<boolean> {
  const f = await prisma.fileEntry.findUnique({ where: { id: fileId }, select: { id: true, name: true, mimeType: true, size: true, sha256: true, projectId: true, topicId: true, ocr: { select: RESULT_SELECT } } });
  if (!f) throw new NotFoundError();
  await requireContentRole(actor, { projectId: f.projectId, topicId: f.topicId }, "EDITOR", { changes: true });
  if (await isBeingRead(f.id)) return false;
  if (f.ocr?.sha256 !== f.sha256 || !ocrReadNothing(f.ocr)) throw new ValidationError("Bei dieser Datei ist keine fehlgeschlagene Texterkennung gespeichert.");
  const blocker = await ocrBlocker(f);
  if (blocker) throw new ValidationError(blocker);
  const job = await enqueue("ocr.run", { fileId: f.id, sha256: f.sha256, force: true }, { dedupeKey: ocrDedupeKey(f.id), maxAttempts: 2 });
  if (job.deduplicated) return false;
  await audit({ actor, action: "ocr.request", entityType: "FileEntry", entityId: f.id, projectId: f.projectId, topicId: f.topicId });
  return true;
}

// ---------------------------------------------------------------------------
// Lauf
// ---------------------------------------------------------------------------

export type OcrOutcome = "done" | "partial" | "empty" | "failed" | "gone" | "unchanged" | "disabled" | "unavailable";

export type OcrRunOptions = { signal?: AbortSignal; log?: (m: string) => void; env?: Record<string, string | undefined> };

/** Zu lesende Seiten: aus der Indexierung (Seiten ohne Textebene); ohne Liste von vorn bis zur Grenze. Einzelne Bilder haben nur eine. */
function pagesToRead(paged: boolean, payloadPages: number[] | undefined, max: number): number[] {
  if (!paged) return [1];
  const list = payloadPages?.length ? payloadPages : Array.from({ length: max }, (_, i) => i + 1);
  return [...new Set(list.filter((p) => Number.isInteger(p) && p >= 1))].sort((a, b) => a - b).slice(0, max);
}

/** Seiten ohne Textebene, für Aufträge ohne Seitenliste (auf Wunsch gestartet); null, wenn der Auszug scheitert (dann von vorn). */
export async function textlessPages(f: { name: string; mimeType: string; size: number; sha256: string }, signal?: AbortSignal): Promise<number[] | null> {
  try {
    return await pagesWithoutText(f, { signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

/**
 * Meldet tesseract beim Lesen einer einzelnen TIFF-Seite nicht „Page n“, konnte
 * es sie nicht öffnen: Es endet dann trotzdem mit Exit 0 und ohne Text (in der
 * Fassung im Image nachgestellt). Die erste Seite meldet es nie; dort zeigt es
 * nur `imageReadProblem`.
 */
function tiffPageMissing(stderr: string, page: number): boolean {
  return page > 1 && !new RegExp(`^Page ${page}\\s*$`, "m").test(stderr);
}

export async function runOcrJob(payload: OcrPayload, opts: OcrRunOptions = {}): Promise<OcrOutcome> {
  const env = { ...(opts.env ?? process.env), OMP_THREAD_LIMIT: "1" };
  const f = await prisma.fileEntry.findUnique({ where: { id: payload.fileId }, include: { ocr: { select: RESULT_SELECT }, project: { select: { archivedAt: true } }, topic: { select: { archivedAt: true } } } });
  if (!f || f.project.archivedAt || f.topic?.archivedAt) return "gone";
  // Inhalt inzwischen ersetzt: die neue Version bringt ihren eigenen Auftrag mit.
  if (f.sha256 !== payload.sha256 || (f.ocr?.sha256 === f.sha256 && !(payload.force && ocrReadNothing(f.ocr)))) return "unchanged";
  if (!(await isOcrEnabled())) return "disabled";
  if (!(await blobExists(f.sha256))) return "gone";
  const isPdf = fileKind(f.name, f.mimeType) === "pdf";
  const status = await ocrStatus();
  if (!status.tesseract || (isPdf && !status.pdftoppm)) return "unavailable";

  const max = ocrMaxPages(env);
  const started = Date.now();
  const deadline = started + ocrTimeoutMs(env);
  const readable = isPdf || (await hasImageSignature(blobPath(f.sha256)));
  // Mehrseitiges TIFF: Seite für Seite wie ein PDF, damit Seitengrenze und Zeitlimit je Seite gelten (Issue #180).
  const tiffPages = isPdf ? null : await tiffPageCount(blobPath(f.sha256));
  const multiTiff = tiffPages !== null && tiffPages > 1;
  // „Erneut lesen“ bringt keine Seitenliste mit; Seiten mit eigener Textebene zu lesen, wäre vergeblich.
  const pages = payload.pages?.length ? payload.pages : payload.force && isPdf ? ((await textlessPages(f, opts.signal)) ?? undefined) : undefined;
  // Mit Seitenliste zählen alle Seiten ohne Text, auch die hinter der Grenze; ohne Liste alle Seiten des PDFs, falls bekannt.
  const hasList = Boolean(pages?.length);
  const known = multiTiff ? tiffPages : isPdf && !hasList ? await knownPageCount(f.id) : null;
  // Bekannte Seitenzahl: nicht über das Ende hinaus raten.
  const wanted = pagesToRead(isPdf || multiTiff, pages, known === null ? max : Math.min(max, known));
  const total = !isPdf && !multiTiff ? 1 : hasList ? Math.max(wanted.length, payload.pagesTotal ?? pages!.length) : known;
  // Reste nach einem Absturz räumt lib/maintenance/work-dirs.ts weg (kennt diesen Namen).
  const work = path.join(dataPath("texterkennung"), `${f.id}-${randomUUID()}`);
  await mkdir(work, { recursive: true });
  const found: OcrPage[] = [];
  let done = 0;
  // Seiten, die tesseract ohne Fehler durchging, auch ohne Fund; `done` zählt gescheiterte mit.
  let clean = 0;
  let timedOut: string | null = null;
  let pastEnd = false;
  let rastered = 0;
  let broken = false;
  const failures: PageFailure[] = [];
  try {
    for (const page of wanted) {
      // Nie an tesseract geben: Es läse die Datei als Liste von Bildpfaden (./image.ts).
      if (!readable) {
        failures.push({ page, reason: NOT_AN_IMAGE });
        continue;
      }
      const left = deadline - Date.now();
      if (left <= 1000) {
        timedOut = `Zeitlimit erreicht: ${clean ? done : 0} von ${total ?? wanted.length} Seiten erkannt.`;
        break;
      }
      const timeoutMs = Math.min(left, OCR_PAGE_TIMEOUT_MS);
      let image = blobPath(f.sha256);
      let damaged = false;
      if (isPdf) {
        const outBase = path.join(work, `seite-${page}`);
        const res = await rasterizePage(pdftoppmArgs({ input: image, page, outBase }), outBase, { timeoutMs, signal: opts.signal, env, lengthKnown: total !== null });
        if (res.kind === "end") {
          pastEnd = true;
          break;
        }
        if (res.kind === "failed") {
          if (res.cause === "missing") throw new ToolError("missing", res.detail);
          // Nur diese Seite fehlt; was schon gelesen ist und noch kommt, bleibt (Issue #176).
          failures.push({ page, reason: res.reason });
          broken ||= res.cause === "failed";
          opts.log?.(`Seite ${page}: ${res.detail}`);
          continue;
        }
        rastered++;
        image = res.file;
        damaged = res.damaged;
      }
      try {
        const res = await runTool(ocrBin("tesseract", env), tesseractArgs(image, multiTiff ? page : undefined), { timeoutMs, signal: opts.signal, env, maxStdout: 2 * 1024 * 1024 });
        const text = cleanOcrText(res.stdout);
        const problem = imageReadProblem(res.stderr) ?? (damaged || (multiTiff && tiffPageMissing(res.stderr, page)) ? DAMAGED_PAGE : null);
        if (text) found.push({ page, text });
        else if (problem) {
          failures.push({ page, reason: problem });
          opts.log?.(`Seite ${page}: ${problem}`);
          continue;
        }
        clean++;
        // Mehrere Seiten, die `tiffPageCount` nicht sah: tesseract liest alle und trennt sie mit Seitenvorschub.
        if (!isPdf && !multiTiff) done += res.stdout.match(/\f/g)?.length ?? 0;
      } catch (err) {
        if (err instanceof ToolError && (err.kind === "aborted" || err.kind === "missing")) throw err;
        const detail = err instanceof Error ? err.message : "Fehler";
        failures.push({ page, reason: imageReadProblem(detail) ?? detail.slice(0, 200) });
        opts.log?.(`Seite ${page}: ${detail}`);
      } finally {
        if (isPdf) await rm(image, { force: true }).catch(() => undefined);
      }
      done++;
      opts.log?.(`Seite ${page}: erkannt (${done}/${wanted.length})`);
    }
  } catch (err) {
    if (err instanceof ToolError && err.kind === "aborted") throw err;
    const message = err instanceof ToolError && err.kind === "missing" ? "Tesseract bzw. pdftoppm fehlt auf dem Server." : err instanceof Error ? err.message.slice(0, 300) : String(err);
    await saveOcr(f.id, f.sha256, { state: "FAILED", pages: [], pageCount: 0, pagesDone: done, message, durationMs: Date.now() - started });
    return "failed";
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
  // Unlesbare Seiten verdecken die Seitengrenze nicht; das Zeitlimit nennt die Gesamtzahl schon selbst.
  const message = joinNotes(unreadableNote(failures), timedOut ?? limitNote({ read: wanted.length, total, more: !pastEnd, withoutText: hasList }));
  // Keine einzige Seite ließ sich umwandeln: Das PDF ist kaputt, nicht „ohne Text“.
  if (broken && rastered === 0) {
    await saveOcr(f.id, f.sha256, { state: "FAILED", pages: [], pageCount: wanted.length, pagesDone: 0, message, durationMs: Date.now() - started });
    return "failed";
  }
  // Keine Seite gelesen: 0, daran erkennt `ocrReadNothing` den Fall. Der Zustand bleibt DONE, sonst fehlte die Meldung neben einem späteren KI-Ergebnis.
  await saveOcr(f.id, f.sha256, { state: "DONE", pages: found, pageCount: wanted.length, pagesDone: clean ? done : 0, message, durationMs: Date.now() - started });
  // Neuer Text → neu indexieren (nur dann: der Index des NAS ist teuer).
  if (found.length > 0) await requestIndex("FILE", f.id);
  return found.length === 0 ? "empty" : message ? "partial" : "done";
}

async function saveOcr(fileId: string, sha256: string, data: { state: "DONE" | "FAILED"; pages: OcrPage[]; pageCount: number; pagesDone: number; message: string | null; durationMs: number }): Promise<void> {
  // Nur speichern, wenn der Inhalt noch derselbe ist (sonst gehört das Ergebnis zu einer alten Version).
  const current = await prisma.fileEntry.findUnique({ where: { id: fileId }, select: { sha256: true } });
  if (!current || current.sha256 !== sha256) return;
  // Herkunft mit zurücksetzen: Eine frühere Fassung hatte vielleicht das Bildmodell gelesen.
  const row = { sha256, engine: "TESSERACT" as const, endpointName: null, model: null, ocrMessage: null, ...data };
  await prisma.fileOcr.upsert({ where: { fileId }, create: { fileId, ...row }, update: row });
}
