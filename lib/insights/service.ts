/**
 * Erstauswertung ohne KI (Issue #61): speichert, was `analyze.ts` aus dem
 * Text einer Datei bzw. eines abgerufenen Links gewinnt.
 *
 * - Kurzauszug und Stichworte → `SourceSummary` mit `origin: "RULES"`
 *   (gleiche Anzeige, gleicher Suchindex wie die KI-Kurzfassung; die
 *   KI-Kurzfassung hat Vorrang, lib/llm/summary-index.ts).
 * - Eckdaten, Termine, Beträge, IBANs → `SourceInsight`.
 *
 * Wann: im Index-Lauf (`analyzeLoadedSource`, lib/rag/indexing.ts) VOR dem
 * Abschnitt „Automatische Kurzfassung“ — so landet der Kurzauszug ohne
 * zweiten Index-Lauf im Index. Der Bestandslauf (`analyzeSourceById`)
 * schreibt nur die Auswertung und stößt KEINE Neuindizierung an (Last des
 * NAS: rund 2,5 s je Abschnitt).
 *
 * Keine Rechteprüfung hier: nur Worker. Lesen mit Rechten: ./view.ts.
 */
import { createHash } from "node:crypto";

import type { ChunkSourceType, Prisma } from "@/lib/generated/prisma/client";

import type { PageMeta } from "@/lib/bookmarks/page-text";
import { bookmarkHost } from "@/lib/bookmarks/url";
import { prisma } from "@/lib/prisma";
import type { DocumentMeta, ExtractedDocument } from "@/lib/rag/extract";
import type { LoadedSource } from "@/lib/rag/sources";

import { ANALYZE_MAX_CHARS, analyzeText, keepMarkedDates, RULES_VERSION, type FoundAmount, type FoundDate } from "./analyze";

export const INSIGHT_SOURCE_TYPES = ["FILE", "BOOKMARK"] as const satisfies readonly ChunkSourceType[];
export type InsightSourceType = (typeof INSIGHT_SOURCE_TYPES)[number];

export function isInsightSource(t: string): t is InsightSourceType {
  return (INSIGHT_SOURCE_TYPES as readonly string[]).includes(t);
}

/** Eckdaten (alle optional; fremde Angaben sind schon gekürzt und bereinigt). */
export type InsightFacts = {
  kind?: "pdf" | "document" | "link";
  /** PDF: Titel und Autor aus den Metadaten. */
  title?: string;
  author?: string;
  pageCount?: number;
  /** ISO-Zeitpunkt der Erstellung (PDF) bzw. Veröffentlichung (Link). */
  created?: string;
  published?: string;
  /** Sprache: Angabe des Dokuments bzw. der Seite, sonst erkannt (de/en). */
  language?: string;
  /** Link: Name der Website (og:site_name) bzw. Host. */
  site?: string;
  words?: number;
  readingMinutes?: number;
  /** Text stammt (teilweise) aus der Texterkennung. */
  ocr?: boolean;
  /** Scan (keine bzw. kaum Textebene), noch ohne erkannten Text. */
  scan?: boolean;
  /** PDF, kein Scan: so viele Seiten ohne Textebene wurden nicht gelesen. */
  skippedPages?: number;
  /** Text länger als ANALYZE_MAX_CHARS: nur der Anfang ist ausgewertet. */
  partial?: boolean;
};

export type AnalysisInput = {
  text: string;
  title: string | null;
  fallbackTitle: string;
  reference: Date;
  facts: InsightFacts;
};

/** Text eines Dokuments (Seiten aneinander). */
export function plainText(doc: ExtractedDocument): string {
  if (doc.format === "pages") return doc.pages.join("\n\n");
  if (doc.format === "transcript") return doc.segments.map((s) => s.text).join(" ");
  return doc.text;
}

/** Sprachangabe auf ein Kürzel kürzen („de-DE“ → „de“); Unsinn = undefined. */
export function languageCode(v: string | undefined | null): string | undefined {
  const m = /^([a-z]{2,3})(?:[-_][a-z0-9]{2,8})*$/i.exec(v?.trim() ?? "");
  return m ? m[1].toLowerCase() : undefined;
}

function validDate(v: string | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------------------------------------------------------------------------
// Eingaben je Quellart
// ---------------------------------------------------------------------------

/** Datei: Text aus dem Auszug (ggf. mit Texterkennung), Eckdaten aus den PDF-Metadaten. */
export function fileAnalysisInput(f: { name: string; createdAt: Date }, loaded: LoadedSource): AnalysisInput {
  const meta = loaded.insight?.meta;
  const text = "document" in loaded ? plainText(loaded.document) : "";
  const created = meta?.created;
  const facts: InsightFacts = {
    kind: meta?.pageCount !== undefined ? "pdf" : "document",
    ...(meta?.title ? { title: meta.title } : {}),
    ...(meta?.author ? { author: meta.author } : {}),
    ...(meta?.pageCount !== undefined ? { pageCount: meta.pageCount } : {}),
    ...(created ? { created } : {}),
    ...(loaded.insight?.ocr ? { ocr: true } : {}),
    ...(loaded.insight?.scan && !loaded.insight.ocr ? { scan: true } : {}),
    ...(loaded.insight?.skippedPages ? { skippedPages: loaded.insight.skippedPages } : {}),
  };
  const lang = languageCode(meta?.language);
  if (lang) facts.language = lang;
  // Bezug für Daten ohne Jahr: Entstehung des Dokuments, sonst Hochladen.
  return { text, title: meta?.title ?? null, fallbackTitle: f.name, reference: validDate(created) ?? f.createdAt, facts };
}

type BookmarkFields = { url: string; finalUrl: string | null; title: string; createdAt: Date; fetchedAt: Date | null; contentTitle: string | null; contentDescription: string | null; contentText: string | null; contentMeta: Prisma.JsonValue | null };

export function pageMetaOf(v: Prisma.JsonValue | null): PageMeta {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const o = v as Record<string, unknown>;
  const str = (x: unknown, max: number) => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : undefined);
  const pdf = o.pdf && typeof o.pdf === "object" && !Array.isArray(o.pdf) ? (o.pdf as DocumentMeta) : undefined;
  return { siteName: str(o.siteName, 200), published: str(o.published, 40), language: str(o.language, 20), author: str(o.author, 200), ...(pdf ? { pdf } : {}) };
}

/** Link: nur der abgerufene Seitentext zählt (die eigene Beschreibung ist kein Inhalt der Seite). */
export function bookmarkAnalysisInput(b: BookmarkFields): AnalysisInput {
  const meta = pageMetaOf(b.contentMeta);
  const text = [b.contentText ?? ""].join("").trim();
  const published = meta.published ?? meta.pdf?.created;
  const facts: InsightFacts = {
    kind: "link",
    site: meta.siteName || bookmarkHost(b.finalUrl ?? b.url),
    ...(published && validDate(published) ? { published: validDate(published)!.toISOString() } : {}),
    ...(meta.author || meta.pdf?.author ? { author: meta.author ?? meta.pdf?.author } : {}),
    ...(meta.pdf?.pageCount ? { pageCount: meta.pdf.pageCount } : {}),
  };
  const lang = languageCode(meta.language ?? meta.pdf?.language);
  if (lang) facts.language = lang;
  return { text, title: b.contentTitle ?? b.title, fallbackTitle: b.contentTitle ?? b.title, reference: validDate(published) ?? b.fetchedAt ?? b.createdAt, facts };
}

// ---------------------------------------------------------------------------
// Speichern
// ---------------------------------------------------------------------------

function inputHash(input: AnalysisInput): string {
  return createHash("sha256")
    .update(JSON.stringify([RULES_VERSION, input.title, input.reference.toISOString().slice(0, 10), input.facts]))
    .update("\u0000")
    .update(input.text)
    .digest("hex");
}

export type InsightOutcome = "saved" | "unchanged";

function jsonArray<T>(v: Prisma.JsonValue | undefined): T[] {
  return Array.isArray(v) ? (v as unknown as T[]) : [];
}

/** Gespeicherte Termine, zu denen es einen Merker gibt (eingetragen oder „Kein Termin“). */
async function markedDates(sourceType: InsightSourceType, sourceId: string, dates: FoundDate[]): Promise<FoundDate[]> {
  if (dates.length === 0) return [];
  const marks = await prisma.sourceCalendarEntry.findMany({ where: { sourceType, sourceId }, select: { key: true } });
  const keys = new Set(marks.map((m) => m.key));
  return dates.filter((d) => keys.has(d.key));
}

/**
 * Wertet aus und speichert. Gleicher Text, gleiche Eckdaten, gleiche Regeln
 * → nichts (kein Schreiben, damit Index-Läufe billig bleiben).
 * Schon bearbeitete Termine bleiben erhalten (`keepMarkedDates`).
 */
export async function storeAnalysis(sourceType: InsightSourceType, sourceId: string, given: AnalysisInput): Promise<InsightOutcome> {
  // Vor dem Hash: So bekommen auch früher ausgewertete lange Texte den Vermerk beim nächsten Index-Lauf.
  const input = given.text.length > ANALYZE_MAX_CHARS ? { ...given, facts: { ...given.facts, partial: true } } : given;
  const hash = inputHash(input);
  const existing = await prisma.sourceInsight.findUnique({ where: { sourceType_sourceId: { sourceType, sourceId } }, select: { sourceHash: true, rulesVersion: true, dates: true } });
  if (existing?.sourceHash === hash && existing.rulesVersion === RULES_VERSION) return "unchanged";

  const a = analyzeText(input.text, { title: input.title, reference: input.reference, fallbackTitle: input.fallbackTitle });
  const dates = keepMarkedDates(input.text, a.dates, await markedDates(sourceType, sourceId, jsonArray<FoundDate>(existing?.dates)));
  const facts: InsightFacts = { ...input.facts };
  if (a.words > 0) {
    facts.words = a.words;
    facts.readingMinutes = a.readingMinutes;
  }
  if (!facts.language && a.language) facts.language = a.language;
  const row = {
    rulesVersion: RULES_VERSION,
    sourceHash: hash,
    facts: facts as Prisma.InputJsonObject,
    dates: dates as unknown as Prisma.InputJsonArray,
    amounts: a.amounts as unknown as Prisma.InputJsonArray,
    ibans: a.ibans,
    analyzedAt: new Date(),
  };
  const textHash = createHash("sha256").update(input.text).digest("hex");
  await prisma.$transaction(async (tx) => {
    await tx.sourceInsight.upsert({ where: { sourceType_sourceId: { sourceType, sourceId } }, create: { sourceType, sourceId, ...row }, update: row });
    const key = { sourceType_sourceId_origin: { sourceType, sourceId, origin: "RULES" as const } };
    if (a.summary || a.keywords.length) {
      const s = { summary: a.summary, keywords: a.keywords, generatedAt: new Date(), sourceHash: textHash, sourceChars: input.text.length, attemptHash: textHash, attemptAt: new Date(), attemptError: null };
      await tx.sourceSummary.upsert({ where: key, create: { sourceType, sourceId, origin: "RULES", ...s }, update: s });
    } else {
      await tx.sourceSummary.deleteMany({ where: { sourceType, sourceId, origin: "RULES" } });
    }
  });
  return "saved";
}

/**
 * Im Index-Lauf (Worker): Auswertung der frisch geladenen Quelle. Fehler
 * lassen die Indexierung nicht scheitern (der Aufrufer fängt sie ab).
 */
export async function analyzeLoadedSource(sourceType: ChunkSourceType, sourceId: string, loaded: LoadedSource): Promise<InsightOutcome | null> {
  if (sourceType === "FILE") {
    const f = await prisma.fileEntry.findUnique({ where: { id: sourceId }, select: { name: true, createdAt: true } });
    if (!f) return null;
    return storeAnalysis("FILE", sourceId, fileAnalysisInput(f, loaded));
  }
  if (sourceType === "BOOKMARK") {
    const b = await prisma.bookmark.findUnique({ where: { id: sourceId }, select: bookmarkSelect });
    if (!b) return null;
    return storeAnalysis("BOOKMARK", sourceId, bookmarkAnalysisInput(b));
  }
  return null;
}

const bookmarkSelect = { url: true, finalUrl: true, title: true, createdAt: true, fetchedAt: true, contentTitle: true, contentDescription: true, contentText: true, contentMeta: true } as const;

export type StoredInsight = {
  facts: InsightFacts;
  dates: FoundDate[];
  amounts: FoundAmount[];
  ibans: string[];
  analyzedAt: Date;
};

/** Gespeicherte Auswertung (ohne Rechteprüfung — ./view.ts prüft). */
export async function storedInsight(sourceType: InsightSourceType, sourceId: string): Promise<StoredInsight | null> {
  const row = await prisma.sourceInsight.findUnique({ where: { sourceType_sourceId: { sourceType, sourceId } } });
  if (!row) return null;
  const facts = row.facts && typeof row.facts === "object" && !Array.isArray(row.facts) ? (row.facts as InsightFacts) : {};
  return { facts, dates: jsonArray<FoundDate>(row.dates), amounts: jsonArray<FoundAmount>(row.amounts), ibans: row.ibans, analyzedAt: row.analyzedAt };
}
