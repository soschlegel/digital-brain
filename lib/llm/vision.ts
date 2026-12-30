/**
 * Stufe 2, Funktion E: Scans und Fotos mit dem Bildmodell eines KI-Endpunkts
 * lesen (Issue #57).
 *
 * Zusammenspiel mit der klassischen Texterkennung (lib/ocr, Tesseract):
 * Tesseract bleibt der Standard — lokal, ohne Netz, ohne Kosten. Das
 * Bildmodell liest eine Datei nur, wenn am Ort ein Endpunkt mit der
 * Fähigkeit „Bild“ UND die Funktion „Scans und Fotos lesen“ eingeschaltet
 * sind, und dann nur
 *  (a) von selbst, wenn Tesseract für diesen Inhalt nichts oder kaum etwas
 *      erkannt hat, fehlgeschlagen ist oder gar nicht laufen kann
 *      (ausgeschaltet bzw. nicht installiert) — je Inhalt (SHA-256) höchstens
 *      einmal (`FileVision`), oder
 *  (b) wenn jemand mit Bearbeitungsrecht an der Datei „Mit KI lesen“ wählt.
 *
 * Ergebnis: Text je Seite in `FileOcr` mit `engine: "LLM"` (Herkunft
 * sichtbar), danach GENAU EINE Neuindizierung; `fileSource.load` setzt den
 * Text wie den von Tesseract in die leeren Seiten (vorhandene Textebene geht
 * vor). Grenzen: Seitenzahl (LLM_VISION_MAX_PAGES), Bildgröße (5 MB je Bild,
 * PDF-Seiten auf höchstens 1568 Pixel Kantenlänge gerastert), Gesamtzeit
 * (30 Minuten) und das Zeitlimit des Endpunkts je Anfrage. PDF-Seiten rastert
 * `pdftoppm` (wie lib/ocr) — nur `spawn` mit fester Argumentliste, nur
 * geprüfte Pfade unter DATA_DIR.
 *
 * Die Ausgabe des Modells ist nur Text (Steuerzeichen raus, Denkblöcke raus,
 * Länge begrenzt) und wird wie jeder andere Dateitext behandelt.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";

import type { FileOcr, FileVision, OcrEngine } from "@/lib/generated/prisma/client";

import { requireContentRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { fileKind, imageContentType } from "@/lib/content/mime";
import { blobExists, blobPath } from "@/lib/content/storage";
import { dataPath } from "@/lib/data-dir";
import { positiveIntFromEnv } from "@/lib/env-number";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { enqueue, wakeIfDue } from "@/lib/jobs/queue";
import { CUT_OFF_EMPTY, cutOffNote, joinNotes, limitNote, shortenedNote, unreadableNote, type PageFailure } from "@/lib/ocr/notes";
import { knownPageCount, type OcrPage } from "@/lib/ocr/pages";
import { DAMAGED_PAGE, rasterizePage } from "@/lib/ocr/raster";
import { cleanOcrText, ocrCandidate, textlessPages } from "@/lib/ocr/run";
import { ocrStatus } from "@/lib/ocr/settings";
import { prisma } from "@/lib/prisma";
import { requestIndex } from "@/lib/rag/indexing";
import { assertDataPath } from "@/lib/transcription/tools";

import { endpointForJob, sendForPlace } from "./background";
import type { LlmClientDeps, LlmImage } from "./client";
import { effectiveLlm, type Place } from "./placement";
import { visionSystemPrompt, visionUserPrompt } from "./prompts";
import { endpointFor } from "./rules";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /**
     * Datei mit dem Bildmodell lesen (lib/llm/vision.ts). `pages`: Seiten ohne
     * Textebene (PDF, ab 1), höchstens bis zur Seitengrenze; `pagesTotal`: wie
     * viele es vor dem Kürzen waren (nur, wenn gekürzt wurde; fehlt in alten Aufträgen).
     */
    "llm.vision": { fileId: string; sha256: string; pages?: number[]; pagesTotal?: number; force?: boolean };
  }
}

/** Größtes Bild je Anfrage (Bytes) — Grenze gängiger Dienste; größere Fotos liest nur Tesseract. */
export const VISION_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Längste Kante gerasterter PDF-Seiten (Pixel): reicht für Text, hält Anfragen klein. */
export const VISION_SCALE_TO = 1568;
/** Gesamtzeit je Datei. */
export const VISION_TIMEOUT_MS = 30 * 60_000;
/** Höchstens so viele Zeichen je Seite übernehmen. */
export const VISION_PAGE_MAX_CHARS = 20_000;
/** Unter so vielen Buchstaben je gelesener Seite gilt das Ergebnis von Tesseract als dürftig. */
export const POOR_LETTERS_PER_PAGE = 80;

const MEDIA_TYPES: Record<string, LlmImage["mediaType"]> = { "image/png": "image/png", "image/jpeg": "image/jpeg", "image/webp": "image/webp", "image/gif": "image/gif" };

/** Seiten je Datei (LLM_VISION_MAX_PAGES, Standard 10). */
export function visionMaxPages(env: Record<string, string | undefined> = process.env): number {
  return positiveIntFromEnv(env.LLM_VISION_MAX_PAGES, 10);
}

export function visionDedupeKey(fileId: string): string {
  return `llm.vision:${fileId}`;
}

/** pdftoppm: genau eine Seite als Graustufen-PNG `<outBase>.png`, längste Kante höchstens VISION_SCALE_TO. */
export function visionPdftoppmArgs(opts: { input: string; page: number; outBase: string }): string[] {
  if (!Number.isInteger(opts.page) || opts.page < 1 || opts.page > 100_000) throw new Error("Ungültige Seite.");
  const p = String(opts.page);
  return ["-f", p, "-l", p, "-scale-to", String(VISION_SCALE_TO), "-gray", "-png", "-singlefile", assertDataPath(opts.input), assertDataPath(opts.outBase)];
}

/**
 * Ausgabe des Modells → Text einer Seite (oder leer); `shortened`: länger als
 * erlaubt, Rest verworfen. `cutOff`: Das Modell brach ab — ein Denkblock ohne
 * Ende ist dann kein Seitentext.
 */
export function cleanVisionText(raw: string, cutOff = false): { text: string; shortened: boolean } {
  const closed = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const t = (cutOff ? closed.replace(/<think>[\s\S]*$/i, "") : closed).trim().replace(/^```[a-z]*\n?|\n?```$/g, "");
  const text = cleanOcrText(t);
  return { text: text.slice(0, VISION_PAGE_MAX_CHARS), shortened: text.length > VISION_PAGE_MAX_CHARS };
}

/** Kann das Bildmodell diese Datei lesen? Wie die Texterkennung, aber ohne Bildformate, die es nicht annimmt (TIFF, BMP). */
function visionCandidate(f: { name: string; mimeType: string; size: number }): boolean {
  return ocrCandidate(f) && (fileKind(f.name, f.mimeType) === "pdf" || (imageContentType(f.name) ?? "") in MEDIA_TYPES);
}

/** Hat Tesseract kaum etwas gefunden? (Buchstaben je gelesener Seite unter der Schwelle.) */
export function ocrIsPoor(pages: readonly OcrPage[], pagesRead: number): boolean {
  const letters = pages.reduce((n, p) => n + (p.text.match(/\p{L}/gu) ?? []).length, 0);
  return letters < POOR_LETTERS_PER_PAGE * Math.max(1, pagesRead);
}

function storedPages(v: unknown): OcrPage[] {
  return Array.isArray(v)
    ? v.flatMap((p) => {
        const o = p as { page?: unknown; text?: unknown };
        return typeof o.page === "number" && typeof o.text === "string" ? [{ page: o.page, text: o.text }] : [];
      })
    : [];
}

/**
 * Soll das Bildmodell von selbst lesen? (rein, getestet) — nur einmal je
 * Inhalt, nie über ein Ergebnis des Bildmodells hinweg, nur wenn Tesseract
 * dürftig war, scheiterte oder nicht laufen kann.
 */
export function shouldReadWithVision(s: {
  sha256: string;
  ocr: Pick<FileOcr, "sha256" | "state" | "pages" | "pagesDone"> & { engine: OcrEngine } | null;
  vision: Pick<FileVision, "sha256"> | null;
  tesseractReady: boolean;
}): boolean {
  if (s.vision?.sha256 === s.sha256) return false;
  const ocr = s.ocr?.sha256 === s.sha256 ? s.ocr : null;
  if (ocr?.engine === "LLM") return false;
  if (ocr) return ocr.state === "FAILED" || ocrIsPoor(storedPages(ocr.pages), ocr.pagesDone);
  return !s.tesseractReady;
}

async function fileWithState(fileId: string) {
  return prisma.fileEntry.findUnique({
    where: { id: fileId },
    select: {
      id: true,
      name: true,
      mimeType: true,
      size: true,
      sha256: true,
      projectId: true,
      topicId: true,
      project: { select: { archivedAt: true } },
      topic: { select: { archivedAt: true } },
      ocr: { select: { sha256: true, state: true, pages: true, pagesDone: true, engine: true } },
      vision: { select: { sha256: true } },
    },
  });
}

async function enqueueVision(fileId: string, sha256: string, opts: { pages?: number[]; pagesTotal?: number; force?: boolean; runAt?: Date } = {}): Promise<boolean> {
  const pages = opts.pages?.slice(0, visionMaxPages());
  // Wie bei der Texterkennung: Ohne die ursprüngliche Zahl wüsste der Lauf nicht, dass Seiten fehlen (Issue #173).
  const total = Math.max(opts.pagesTotal ?? 0, opts.pages?.length ?? 0);
  const job = await enqueue(
    "llm.vision",
    { fileId, sha256, ...(pages?.length ? { pages, ...(total > pages.length ? { pagesTotal: total } : {}) } : {}), ...(opts.force ? { force: true } : {}) },
    { dedupeKey: visionDedupeKey(fileId), maxAttempts: 3, runAt: opts.runAt },
  );
  return !job.deduplicated;
}

/**
 * Nach Indexierung bzw. Texterkennung eines Scans (Worker): Bildmodell
 * einreihen, wenn der Ort es erlaubt und `shouldReadWithVision` zustimmt.
 * `pagesTotal`: Seiten ohne Text insgesamt, falls `pages` schon gekürzt ist
 * (nach der Texterkennung).
 */
export async function requestVisionIfNeeded(fileId: string, opts: { pages?: number[]; pagesTotal?: number } = {}): Promise<boolean> {
  const f = await fileWithState(fileId);
  // Archiviertes Projekt oder Topic (Regel 7/7a): ruht.
  if (!f || f.project.archivedAt || f.topic?.archivedAt || !visionCandidate(f)) return false;
  if (!endpointFor(await effectiveLlm({ projectId: f.projectId, topicId: f.topicId }), "readImages")) return false;
  const status = await ocrStatus();
  if (fileKind(f.name, f.mimeType) === "pdf" && !status.pdftoppm) return false;
  if (!shouldReadWithVision({ sha256: f.sha256, ocr: f.ocr, vision: f.vision, tesseractReady: status.ready })) return false;
  return enqueueVision(f.id, f.sha256, opts);
}

/** Kann „Mit KI lesen“ an dieser Datei angeboten werden? (ohne Rechteprüfung — die macht der Aufrufer) */
export async function visionAvailableFor(place: Place, f: { name: string; mimeType: string; size: number }): Promise<boolean> {
  if (!visionCandidate(f)) return false;
  return Boolean(endpointFor(await effectiveLlm(place), "readImages"));
}

/** „Mit KI lesen“ (EDITOR, nicht im archivierten Projekt): liest die Datei neu mit dem Bildmodell des Ortes. */
export async function readFileWithAi(actor: Actor, fileId: string): Promise<void> {
  const f = await fileWithState(fileId);
  if (!f) throw new NotFoundError();
  const place = { projectId: f.projectId, topicId: f.topicId };
  await requireContentRole(actor, place, "EDITOR", { changes: true });
  if (!visionCandidate(f)) throw new ValidationError("Diese Datei ist kein Scan und kein Foto, oder ihr Bildformat kann das Bildmodell nicht lesen.");
  if (!endpointFor(await effectiveLlm(place), "readImages")) throw new ValidationError("Für diesen Ort ist „Scans und Fotos lesen“ nicht eingeschaltet.");
  await enqueueVision(f.id, f.sha256, { force: true });
  // Ein schon wartender Auftrag (ohne force) wird zum ausdrücklichen.
  const now = new Date();
  const moved = await prisma.job.updateMany({ where: { dedupeKey: visionDedupeKey(f.id), status: "PENDING" }, data: { runAt: now, payload: { fileId: f.id, sha256: f.sha256, force: true } } });
  await wakeIfDue("llm.vision", now, moved.count);
  await audit({ actor, action: "llm.vision.request", entityType: "FileEntry", entityId: f.id, projectId: f.projectId, topicId: f.topicId });
}

// ---------------------------------------------------------------------------
// Lauf
// ---------------------------------------------------------------------------

export type VisionOutcome = "done" | "partial" | "empty" | "failed" | "gone" | "unchanged" | "no-endpoint" | "moved" | "archived";

function pagesToRead(isPdf: boolean, payloadPages: number[] | undefined, max: number): number[] {
  if (!isPdf) return [1];
  const list = payloadPages?.length ? payloadPages : Array.from({ length: max }, (_, i) => i + 1);
  return [...new Set(list.filter((p) => Number.isInteger(p) && p >= 1))].sort((a, b) => a - b).slice(0, max);
}

async function saveVision(fileId: string, sha256: string, data: { state: "DONE" | "FAILED"; endpointId: string; endpointName: string; model: string; pageCount: number; pagesDone: number; message: string | null }) {
  const row = { sha256, ...data, attemptAt: new Date() };
  await prisma.fileVision.upsert({ where: { fileId }, create: { fileId, ...row }, update: row });
}

export async function runVisionJob(
  payload: { fileId: string; sha256: string; pages?: number[]; pagesTotal?: number; force?: boolean },
  opts: { signal?: AbortSignal; log?: (m: string) => void; env?: Record<string, string | undefined> } & LlmClientDeps = {},
): Promise<VisionOutcome> {
  const env = opts.env ?? process.env;
  const f = await fileWithState(payload.fileId);
  if (!f) return "gone";
  if (f.project.archivedAt || f.topic?.archivedAt) return "archived";
  // Inhalt inzwischen ersetzt: die neue Version bringt ihren eigenen Auftrag mit.
  if (f.sha256 !== payload.sha256) return "unchanged";
  if (!payload.force && f.vision?.sha256 === f.sha256) return "unchanged";
  const place = { projectId: f.projectId, topicId: f.topicId };
  const endpoint = await endpointForJob(place, "readImages");
  if (!endpoint) return "no-endpoint";
  const info = { endpointId: endpoint.id, endpointName: endpoint.name, model: endpoint.model };
  if (!(await blobExists(f.sha256))) return "gone";

  const isPdf = fileKind(f.name, f.mimeType) === "pdf";
  if (isPdf && !(await ocrStatus()).pdftoppm) {
    await saveVision(f.id, f.sha256, { state: "FAILED", ...info, pageCount: 0, pagesDone: 0, message: "pdftoppm fehlt auf dem Server — PDF-Seiten lassen sich nicht in Bilder umwandeln." });
    return "failed";
  }
  let imageType: LlmImage["mediaType"] | null = null;
  if (!isPdf) {
    imageType = MEDIA_TYPES[imageContentType(f.name) ?? ""] ?? null;
    const problem = !imageType ? "Dieses Bildformat nimmt das Bildmodell nicht an (PNG, JPEG, WebP, GIF)." : f.size > VISION_MAX_IMAGE_BYTES ? "Das Bild ist größer als 5 MB und wird nicht an das Bildmodell geschickt." : null;
    if (problem) {
      await saveVision(f.id, f.sha256, { state: "FAILED", ...info, pageCount: 1, pagesDone: 0, message: problem });
      return "failed";
    }
  }

  const max = visionMaxPages(env);
  // „Mit KI lesen“ bringt keine Seitenliste mit: Seiten mit Textebene zu lesen, kostete nur Anfragen — ihr Text gewinnt ohnehin (Issue #176).
  const pages = payload.pages?.length ? payload.pages : isPdf ? ((await textlessPages(f, opts.signal)) ?? undefined) : undefined;
  // Gezählt wird wie bei der Texterkennung (lib/ocr/run.ts): mit Liste die Seiten ohne Text, sonst alle Seiten des PDFs.
  const hasList = Boolean(pages?.length);
  const known = isPdf ? await knownPageCount(f.id) : null;
  const wanted = pagesToRead(isPdf, pages, hasList || known === null ? max : Math.min(max, known));
  const total = !isPdf ? 1 : hasList ? Math.max(wanted.length, payload.pagesTotal ?? pages!.length) : known;
  const deadline = Date.now() + VISION_TIMEOUT_MS;
  // Name wie in lib/maintenance/work-dirs.ts erwartet.
  const work = path.join(dataPath("texterkennung"), `${f.id}-ki-${randomUUID()}`);
  await mkdir(work, { recursive: true });
  const found: OcrPage[] = [];
  let done = 0;
  let timedOut: string | null = null;
  let pastEnd = false;
  const failures: PageFailure[] = [];
  const shortened: number[] = [];
  const cutOff: number[] = [];
  try {
    for (const page of wanted) {
      if (Date.now() > deadline) {
        timedOut = `Zeitlimit erreicht: ${done} von ${total ?? wanted.length} Seiten mit KI gelesen.`;
        break;
      }
      let bytes: Buffer;
      let damaged = false;
      let mediaType: LlmImage["mediaType"] = "image/png";
      if (isPdf) {
        const outBase = path.join(work, `seite-${page}`);
        const res = await rasterizePage(visionPdftoppmArgs({ input: blobPath(f.sha256), page, outBase }), outBase, { timeoutMs: 180_000, signal: opts.signal, env, lengthKnown: total !== null });
        if (res.kind === "end") {
          pastEnd = true;
          break;
        }
        if (res.kind === "failed") {
          failures.push({ page, reason: res.reason });
          opts.log?.(`Seite ${page}: ${res.detail}`);
          continue;
        }
        const file = res.file;
        damaged = res.damaged;
        if (res.bytes > VISION_MAX_IMAGE_BYTES) {
          failures.push({ page, reason: "Das Bild der Seite ist zu groß" });
          await rm(file, { force: true });
          continue;
        }
        bytes = await readFile(file);
        await rm(file, { force: true });
      } else {
        bytes = await readFile(blobPath(f.sha256));
        mediaType = imageType!;
      }
      const sent = await sendForPlace({
        endpoint,
        feature: "readImages",
        usage: "vision",
        currentPlace: async () => {
          const now = await prisma.fileEntry.findUnique({ where: { id: f.id }, select: { projectId: true, topicId: true } });
          return now;
        },
        request: { system: visionSystemPrompt(), user: visionUserPrompt(page, known ?? Math.max(page, wanted.length)), images: [{ mediaType, data: bytes.toString("base64") }], signal: opts.signal },
        deps: { fetch: opts.fetch },
      });
      if (sent.kind === "moved") return "moved";
      done++;
      if (sent.kind === "failed") {
        failures.push({ page, reason: sent.message.slice(0, 200) });
        continue;
      }
      const { text, shortened: cut } = cleanVisionText(sent.text, sent.cutOff);
      if (cut) shortened.push(page);
      if (text) found.push({ page, text });
      else if (damaged) failures.push({ page, reason: DAMAGED_PAGE });
      else if (sent.cutOff) failures.push({ page, reason: CUT_OFF_EMPTY });
      // Ist der Text schon an unserer Grenze gekürzt, sagt das der andere Hinweis.
      if (text && sent.cutOff && !cut) cutOff.push(page);
      opts.log?.(`Seite ${page}: gelesen (${done}/${wanted.length})`);
    }
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }

  const problem = joinNotes(unreadableNote(failures), shortenedNote(shortened, VISION_PAGE_MAX_CHARS, isPdf), cutOffNote(cutOff, isPdf), timedOut);
  const limit = timedOut ? null : limitNote({ read: wanted.length, total, more: !pastEnd, withoutText: hasList, ai: true });
  const note = joinNotes(problem, limit);
  await saveVision(f.id, f.sha256, { state: found.length || done ? "DONE" : "FAILED", ...info, pageCount: wanted.length, pagesDone: done, message: found.length || problem ? note : joinNotes("Das Bildmodell hat keinen Text erkannt.", limit) });
  if (found.length === 0) return done ? "empty" : "failed";

  // Speichern nur, wenn Inhalt und Ort noch passen; Seiten, die das Bildmodell nicht las, behalten den Text von Tesseract.
  const saved = await prisma.$transaction(async (tx) => {
    const now = await tx.fileEntry.findUnique({ where: { id: f.id }, select: { sha256: true, projectId: true, topicId: true, ocr: { select: { sha256: true, pages: true, engine: true, state: true, message: true, ocrMessage: true } } } });
    if (!now || now.sha256 !== f.sha256) return false;
    const still = endpointFor(await effectiveLlm({ projectId: now.projectId, topicId: now.topicId }, tx), "readImages");
    if (!still || still.id !== endpoint.id) return false;
    const before = now.ocr?.sha256 === f.sha256 ? now.ocr : null;
    // Was die Texterkennung zu ihrem Lauf sagte (Seitengrenze, unlesbare Seiten), bleibt neben der Meldung des Bildmodells stehen.
    const ocrMessage = before?.engine === "LLM" ? before.ocrMessage : before?.state === "DONE" ? before.message : null;
    const previous = before ? storedPages(before.pages).filter((p) => !found.some((x) => x.page === p.page)) : [];
    const pages = [...previous, ...found].sort((a, b) => a.page - b.page);
    const row = { sha256: f.sha256, state: "DONE" as const, engine: "LLM" as const, endpointName: endpoint.name, model: endpoint.model, pages, pageCount: wanted.length, pagesDone: done, message: note, ocrMessage, durationMs: 0 };
    await tx.fileOcr.upsert({ where: { fileId: f.id }, create: { fileId: f.id, ...row }, update: row });
    return true;
  });
  if (!saved) return "moved";
  // Genau eine Neuindizierung: der Text steht jetzt in FileOcr.
  await requestIndex("FILE", f.id);
  return note ? "partial" : "done";
}
