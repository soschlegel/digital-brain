/**
 * Funktion B: Zusammenfassen und Verschlagworten im Hintergrund.
 *
 * Ablauf: Nach erfolgreicher Indexierung einer Notiz, Datei (mit
 * Textauszug) oder eines Links fragt der Worker `requestSummaryAfterIndex`.
 * Ist am Ort der Quelle ein Endpunkt wirksam und die Funktion an, entsteht
 * ein entprellter Job `llm.summary` (wartet `summaryDelayMs`; jede weitere
 * Änderung schiebt ihn nach hinten). Der Job prüft vor dem Senden erneut,
 * welcher Endpunkt am Ort wirkt (`effectiveLlm`), schickt nur den Text
 * dieser einen Quelle dorthin, liest die JSON-Antwort tolerant und
 * speichert Kurzfassung und Stichworte mit Herkunft. Danach wird die Quelle
 * neu indexiert (Abschnitt „Automatische Kurzfassung“, summary-index.ts).
 *
 * Nichts hängt davon ab: Ist der Endpunkt nicht erreichbar, wartet der Job
 * (JobDeferredError, kein Versuch verbraucht) bis zum Backoff-Zeitpunkt des
 * Endpunkts (availability.ts). Wird der Ort auf „keins“ gestellt, entstehen
 * keine neuen Kurzfassungen; vorhandene bleiben.
 */
import { Prisma, type ChunkSourceType, type SummaryOrigin } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { requireEntryRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { positiveNumberFromEnv } from "@/lib/env-number";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { enqueue, JobDeferredError, wakeIfDue } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";
import { activeSourceSql, isScopeArchived } from "@/lib/projects/archive";
import { requestIndex } from "@/lib/rag/indexing";
import { getSource } from "@/lib/rag/sources";
import type { ExtractedDocument } from "@/lib/rag/extract";
import { transcriptText } from "@/lib/transcription/format";

import { DEFER_REASON_UNAVAILABLE, markEndpointFailure, markEndpointOk, recordUsage, release, tryAcquire, unavailableUntil } from "./availability";
import { createLlmClient, type LlmClientDeps } from "./client";
import { targetOf } from "./endpoints";
import { LlmError } from "./errors";
import { changedSignificantly, printOf, type TextPrint } from "./fingerprint";
import { effectiveLlm } from "./placement";
import { boundary, summarySystemPrompt, summaryUserPrompt } from "./prompts";
import { endpointFor, placeKey } from "./rules";
import { preferredSummary, summaryRows } from "./summary-index";
import { parseSummaryOutput } from "./summary-parse";

export const SUMMARY_SOURCE_TYPES = ["NOTE", "FILE", "BOOKMARK"] as const satisfies readonly ChunkSourceType[];
export type SummarySourceType = (typeof SUMMARY_SOURCE_TYPES)[number];

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Kurzfassung und Stichworte einer Quelle erzeugen (lib/llm/summary.ts). */
    "llm.summary": { sourceType: SummarySourceType; sourceId: string; force?: boolean };
    /** Bestand gedrosselt einreihen, nachdem an einem Ort Zusammenfassungen eingeschaltet wurden. */
    "llm.summary.backfill": Record<string, never>;
  }
}

export function isSummarySource(t: string): t is SummarySourceType {
  return (SUMMARY_SOURCE_TYPES as readonly string[]).includes(t);
}

export function summaryDedupeKey(type: SummarySourceType, id: string): string {
  return `llm.summary:${type}:${id}`;
}

/** Ruhezeit nach der letzten Änderung (LLM_SUMMARY_DELAY_SECONDS, Standard 120 s). */
export function summaryDelayMs(env: Record<string, string | undefined> = process.env): number {
  return positiveNumberFromEnv(env.LLM_SUMMARY_DELAY_SECONDS, 120) * 1000;
}

/** Abstand der Jobs im Bestandslauf und Größe eines Laufs. */
export const BACKFILL_SPACING_MS = 5000;
export const BACKFILL_BATCH = 200;

/** Platz für Anweisungen und Antwort neben dem Text (Zeichen). */
const PROMPT_OVERHEAD_CHARS = 1500;

/**
 * Größte Datei, die zusammengefasst wird. Größere (oft lange PDFs) würden den
 * Textauszug ein zweites Mal erzeugen und den Worker lange blockieren
 * (Issue #60) — ins Modell ginge ohnehin nur der Anfang.
 */
export const MAX_SUMMARY_FILE_BYTES = 10 * 1024 * 1024;

/** Schlüssel der LLM-Zeile einer Quelle (eine regelbasierte hätte origin RULES). */
function llmKey(sourceType: SummarySourceType, sourceId: string) {
  return { sourceType_sourceId_origin: { sourceType, sourceId, origin: "LLM" as const } };
}

/** Der Ereignisschleife Luft lassen (der Worker bedient sonst andere Jobs und Lebenszeichen nicht). */
const yieldLoop = () => new Promise<void>((r) => setImmediate(r));

/**
 * Stellt einen (entprellten) Job ein. Läuft schon einer und wartet noch, wird
 * er auf „jetzt + Ruhezeit“ verschoben — so wertet erst die Fassung aus, nach
 * der eine Weile Ruhe war.
 */
export async function requestSummary(sourceType: SummarySourceType, sourceId: string, opts: { force?: boolean; delayMs?: number; runAt?: Date } = {}): Promise<void> {
  const runAt = opts.runAt ?? new Date(Date.now() + (opts.delayMs ?? summaryDelayMs()));
  const job = await enqueue("llm.summary", { sourceType, sourceId, ...(opts.force ? { force: true } : {}) }, { dedupeKey: summaryDedupeKey(sourceType, sourceId), maxAttempts: 3, runAt });
  if (job.deduplicated) {
    const moved = await prisma.job.updateMany({
      where: { id: job.id, status: "PENDING" },
      data: { runAt, ...(opts.force ? { payload: { sourceType, sourceId, force: true } } : {}) },
    });
    await wakeIfDue("llm.summary", runAt, moved.count);
  }
}

/**
 * Nach erfolgreicher Indexierung (Worker): Job nur, wenn am Ort ein Endpunkt
 * mit eingeschalteter Funktion wirkt und dieser Stand noch nicht bewertet
 * wurde (verhindert die Schleife „Kurzfassung → Neuindexierung → Kurzfassung“).
 */
export async function requestSummaryAfterIndex(sourceType: ChunkSourceType, sourceId: string): Promise<boolean> {
  if (!isSummarySource(sourceType)) return false;
  const scope = await getSource(sourceType).scope(sourceId);
  if (!scope) return false;
  if (await isScopeArchived(scope)) return false;
  if (!endpointFor(await effectiveLlm(scope), "summaries")) return false;
  const row = await prisma.sourceSummary.findUnique({ where: llmKey(sourceType, sourceId), select: { attemptSourceAt: true } });
  if (row?.attemptSourceAt && row.attemptSourceAt.getTime() === scope.updatedAt.getTime()) return false;
  await requestSummary(sourceType, sourceId);
  return true;
}

/** Text einer Quelle für die Zusammenfassung (Seiten eines PDFs aneinander). */
export function documentText(doc: ExtractedDocument): string {
  if (doc.format === "pages") return doc.pages.join("\n\n");
  if (doc.format === "transcript") return transcriptText(doc.segments);
  return doc.text;
}

export type SummaryOutcome = "saved" | "unchanged" | "no-endpoint" | "gone" | "unsupported" | "discarded" | "failed" | "moved" | "archived";

export type SummaryRunOptions = { signal?: AbortSignal; log?: (m: string) => void; now?: Date } & LlmClientDeps;

async function writeAttempt(sourceType: SummarySourceType, sourceId: string, print: TextPrint | null, sourceAt: Date, error: string | null): Promise<void> {
  const data = { attemptHash: print?.hash ?? null, attemptSourceAt: sourceAt, attemptAt: new Date(), attemptError: error };
  await prisma.sourceSummary.upsert({
    where: llmKey(sourceType, sourceId),
    create: { sourceType, sourceId, origin: "LLM", keywords: [], ...data },
    update: data,
  });
}

/** Der eigentliche Lauf (Worker-Handler "llm.summary"). Wirft JobDeferredError, wenn der Endpunkt gerade nicht kann. */
export async function runSummaryJob(payload: { sourceType: SummarySourceType; sourceId: string; force?: boolean }, opts: SummaryRunOptions = {}): Promise<SummaryOutcome> {
  const { sourceType, sourceId } = payload;
  const log = opts.log ?? (() => undefined);
  const provider = getSource(sourceType);
  const scope = await provider.scope(sourceId);
  if (!scope) return "gone";
  // Archiviertes Projekt, Topic oder archivierte Quelle: Hintergrundarbeit ruht — auch ein schon eingereihter Job endet hier sauber.
  if (await isScopeArchived(scope)) return "archived";
  const ep = endpointFor(await effectiveLlm(scope), "summaries");
  if (!ep) return "no-endpoint";
  const endpoint = await prisma.llmEndpoint.findUnique({ where: { id: ep.id } });
  if (!endpoint) return "no-endpoint";

  const now = opts.now ?? new Date();
  const until = unavailableUntil(endpoint, now);
  // Zufallsversatz: Viele wartende Jobs fragen den Endpunkt nicht alle gleichzeitig.
  if (until) throw new JobDeferredError(new Date(until.getTime() + Math.floor(Math.random() * 15_000)), DEFER_REASON_UNAVAILABLE);

  if (sourceType === "FILE") {
    const f = await prisma.fileEntry.findUnique({ where: { id: sourceId }, select: { size: true, updatedAt: true } });
    if (!f) return "gone";
    if (f.size > MAX_SUMMARY_FILE_BYTES) {
      await writeAttempt(sourceType, sourceId, null, f.updatedAt, "Datei ist zu groß für eine Kurzfassung.");
      return "unsupported";
    }
  }
  const loaded = await provider.load(sourceId);
  await yieldLoop();
  if (!loaded) return "gone";
  if ("unsupported" in loaded) {
    await writeAttempt(sourceType, sourceId, null, loaded.updatedAt, `Kein Text: ${loaded.unsupported}`);
    return "unsupported";
  }
  // Ein mitgeliefertes Transkript (YouTube-Untertitel am Link) gehört zum Inhalt.
  const text = [documentText(loaded.document), loaded.transcript?.length ? transcriptText(loaded.transcript) : ""].join("\n\n").trim();
  if (text.length < 40) {
    await writeAttempt(sourceType, sourceId, printOf(text), loaded.updatedAt, "Zu wenig Text für eine Kurzfassung.");
    return "unsupported";
  }
  const print = printOf(text);
  await yieldLoop();
  const row = await prisma.sourceSummary.findUnique({ where: llmKey(sourceType, sourceId) });
  if (!payload.force && row) {
    const summarized: TextPrint | null = row.sourceHash && row.sourceFingerprint ? { hash: row.sourceHash, fingerprint: row.sourceFingerprint, chars: row.sourceChars } : null;
    const sameAsAttempt = row.attemptHash === print.hash;
    const minor = (row.summary || row.dismissed) && summarized && !changedSignificantly(summarized, print);
    if (sameAsAttempt || minor) {
      await prisma.sourceSummary.update({ where: llmKey(sourceType, sourceId), data: { attemptSourceAt: loaded.updatedAt } });
      return "unchanged";
    }
  }

  if (!tryAcquire(endpoint.id, endpoint.maxConcurrent)) throw new JobDeferredError(new Date(Date.now() + 20_000), "LLM-Endpunkt ausgelastet");
  let output: string;
  try {
    // Ort erneut prüfen, unmittelbar vor dem Senden: Inhalte eines Ortes
    // gehen nur an den Endpunkt, der JETZT dort wirkt.
    const nowScope = await provider.scope(sourceId);
    if (!nowScope) return "gone";
    const nowEp = endpointFor(await effectiveLlm(nowScope), "summaries");
    if (!nowEp || nowEp.id !== endpoint.id) {
      log(`Ort geändert, ${sourceType} ${sourceId} wird neu bewertet`);
      if (nowEp) await requestSummary(sourceType, sourceId, { delayMs: 1000 });
      return "moved";
    }
    const budget = Math.max(1000, endpoint.contextChars - PROMPT_OVERHEAD_CHARS);
    const shown = text.length > budget ? `${text.slice(0, budget)}\n[… gekürzt]` : text;
    const id = boundary();
    const client = createLlmClient(targetOf(endpoint), { fetch: opts.fetch });
    try {
      const res = await client.complete({ system: summarySystemPrompt(id), user: summaryUserPrompt(id, loaded.title, shown), signal: opts.signal });
      await recordUsage(endpoint.id, "summary", res.usage);
      await markEndpointOk(endpoint.id);
      output = res.text;
    } catch (err) {
      const e = err instanceof LlmError ? err : new LlmError("invalid");
      if (e.kind === "aborted") throw e;
      await recordUsage(endpoint.id, "summary", null);
      if (e.endpointLevel) {
        const next = await markEndpointFailure(endpoint.id, e);
        throw new JobDeferredError(new Date(next.getTime() + Math.floor(Math.random() * 15_000)), `${DEFER_REASON_UNAVAILABLE} (${e.kind})`);
      }
      await writeAttempt(sourceType, sourceId, print, loaded.updatedAt, e.message.slice(0, 500));
      return "failed";
    }
  } finally {
    release(endpoint.id);
  }

  const parsed = parseSummaryOutput(output);
  if (!parsed) {
    log(`${sourceType} ${sourceId}: Antwort unbrauchbar, verworfen`);
    await writeAttempt(sourceType, sourceId, print, loaded.updatedAt, "Die Antwort des Modells war unbrauchbar und wurde verworfen.");
    return "discarded";
  }

  // Speichern nur, wenn Ort und Endpunkt noch passen (sonst verwerfen).
  const saved = await prisma.$transaction(async (tx) => {
    const s = await provider.scope(sourceId, tx);
    if (!s || placeKey(s) !== placeKey(scope)) return false;
    const still = endpointFor(await effectiveLlm(s, tx), "summaries");
    if (!still || still.id !== endpoint.id) return false;
    const data = {
      summary: parsed.summary,
      keywords: parsed.keywords,
      endpointId: endpoint.id,
      endpointName: endpoint.name,
      model: endpoint.model,
      generatedAt: new Date(),
      sourceHash: print.hash,
      sourceFingerprint: print.fingerprint,
      sourceChars: print.chars,
      attemptHash: print.hash,
      attemptSourceAt: loaded.updatedAt,
      attemptAt: new Date(),
      attemptError: null,
      dismissed: false,
    };
    await tx.sourceSummary.upsert({ where: llmKey(sourceType, sourceId), create: { sourceType, sourceId, origin: "LLM", ...data }, update: data });
    return true;
  });
  if (!saved) return "moved";
  await requestIndex(sourceType, sourceId);
  log(`${sourceType} ${sourceId}: Kurzfassung gespeichert (${parsed.keywords.length} Stichworte)`);
  return "saved";
}

// ---------------------------------------------------------------------------
// Bestand nachziehen
// ---------------------------------------------------------------------------

export async function requestSummaryBackfill(): Promise<void> {
  await enqueue("llm.summary.backfill", {}, { dedupeKey: "llm.summary.backfill", maxAttempts: 3 });
}

const TABLE: Record<SummarySourceType, Prisma.Sql> = {
  NOTE: Prisma.sql`"Note"`,
  FILE: Prisma.sql`"FileEntry"`,
  BOOKMARK: Prisma.sql`"Bookmark"`,
};

/**
 * Reiht Quellen ohne Kurzfassung an Orten mit eingeschalteter Funktion ein,
 * gedrosselt (ein Job je `BACKFILL_SPACING_MS`, höchstens `BACKFILL_BATCH`
 * je Lauf; danach stellt sich der Lauf nach dem letzten Job erneut ein).
 */
export async function runSummaryBackfill(now = new Date()): Promise<number> {
  // Zuweisungen in archivierten Projekten zählen nicht (Hintergrundarbeit ruht dort).
  const rows = await prisma.llmAssignment.findMany({ where: { project: { archivedAt: null } }, include: { endpoint: { select: { enabled: true } } } });
  const eligible = (r: (typeof rows)[number]) => Boolean(r.endpointId && r.endpoint?.enabled && r.summaries);
  const projects = rows.filter((r) => !r.topicId && eligible(r)).map((r) => r.projectId);
  const topics = rows.filter((r) => r.topicId && eligible(r)).map((r) => r.topicId!);
  const excluded = rows.filter((r) => r.topicId && !eligible(r)).map((r) => r.topicId!);
  if (projects.length === 0 && topics.length === 0) return 0;
  let n = 0;
  for (const type of SUMMARY_SOURCE_TYPES) {
    if (n >= BACKFILL_BATCH) break;
    const found = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT s."id" FROM ${TABLE[type]} s
      WHERE ((s."projectId" = ANY(${projects}::text[]) AND (s."topicId" IS NULL OR NOT (s."topicId" = ANY(${excluded}::text[])))) OR s."topicId" = ANY(${topics}::text[]))
        AND ${activeSourceSql(type)}
        AND NOT EXISTS (SELECT 1 FROM "SourceSummary" x WHERE x."sourceType"::text = ${type} AND x."sourceId" = s."id" AND x."origin" = 'LLM')
        AND NOT EXISTS (SELECT 1 FROM "Job" j WHERE j."dedupeKey" = ${`llm.summary:${type}:`} || s."id" AND j."status" IN ('PENDING', 'RUNNING'))
      ORDER BY s."updatedAt" DESC
      LIMIT ${BACKFILL_BATCH - n}`;
    for (const r of found) {
      await requestSummary(type, r.id, { runAt: new Date(now.getTime() + n * BACKFILL_SPACING_MS) });
      n++;
    }
  }
  if (n >= BACKFILL_BATCH) {
    await enqueue("llm.summary.backfill", {}, { dedupeKey: "llm.summary.backfill", maxAttempts: 3, runAt: new Date(now.getTime() + n * BACKFILL_SPACING_MS) });
  }
  return n;
}

// ---------------------------------------------------------------------------
// Oberfläche und MCP
// ---------------------------------------------------------------------------

export type SummaryView = {
  summary: string | null;
  keywords: string[];
  /** Herkunft der gezeigten Kurzfassung (LLM vor RULES). */
  origin: SummaryOrigin | null;
  /** Nur bei LLM. */
  endpointName: string | null;
  model: string | null;
  generatedAt: Date | null;
  /** Ein Job wartet bzw. läuft. */
  pending: boolean;
  /** Er wartet, weil der Endpunkt gerade nicht erreichbar ist. */
  waiting: boolean;
  /** Am Ort ist Zusammenfassen gerade möglich (Endpunkt wirksam, Funktion an). */
  available: boolean;
  /** Letzter Versuch ohne Ergebnis (Grund). */
  error: string | null;
  canEdit: boolean;
  /** Eine LLM-Kurzfassung existiert und darf gelöscht werden (die regelbasierte bleibt dann als Rückfall). */
  canDelete: boolean;
};

const sourceInput = z.object({ sourceType: z.enum(SUMMARY_SOURCE_TYPES), sourceId: z.string().min(1).max(100) });

async function scopeOf(actor: Actor, sourceType: SummarySourceType, sourceId: string, min: "VIEWER" | "EDITOR") {
  const scope = await getSource(sourceType).scope(sourceId);
  if (!scope) throw new NotFoundError();
  // Archivierte Notiz bzw. Link (Regel 7b): Kurzfassung löschen/neu erzeugen gesperrt, lesen erlaubt.
  const role = await requireEntryRole(actor, { ...scope, archivedAt: scope.archivedAt ?? null }, min);
  return { scope, role };
}

/** Kurzfassung einer Quelle mit Leserecht am Ort der Quelle. */
export async function getSourceSummary(actor: Actor, sourceType: SummarySourceType, sourceId: string): Promise<SummaryView> {
  sourceInput.parse({ sourceType, sourceId });
  const { scope, role } = await scopeOf(actor, sourceType, sourceId, "VIEWER");
  const [rows, job, eff] = await Promise.all([
    summaryRows(sourceType, sourceId),
    prisma.job.findFirst({
      where: { type: "llm.summary", status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["sourceId"], equals: sourceId } },
      select: { lastError: true },
    }),
    effectiveLlm(scope),
  ]);
  // Vorrang LLM vor regelbasiert (summary-index.ts); Fehler und Wartezustand gehören zum LLM-Weg.
  const shown = preferredSummary(rows);
  const llm = rows.find((r) => r.origin === "LLM");
  return {
    summary: shown?.summary ?? null,
    keywords: shown?.summary ? shown.keywords : [],
    origin: shown?.origin ?? null,
    endpointName: shown?.origin === "LLM" ? shown.endpointName : null,
    model: shown?.origin === "LLM" ? shown.model : null,
    generatedAt: shown?.generatedAt ?? null,
    pending: Boolean(job),
    waiting: Boolean(job?.lastError?.includes(DEFER_REASON_UNAVAILABLE)),
    available: Boolean(endpointFor(eff, "summaries")),
    error: llm?.summary ? null : (llm?.attemptError ?? null),
    canEdit: role === "EDITOR" || role === "MANAGER",
    canDelete: Boolean(llm?.summary) && (role === "EDITOR" || role === "MANAGER"),
  };
}

/** Kurzfassung löschen (ab Bearbeitungsrecht). Bis zur nächsten wesentlichen Änderung entsteht keine neue. */
export async function deleteSourceSummary(actor: Actor, sourceType: SummarySourceType, sourceId: string): Promise<void> {
  sourceInput.parse({ sourceType, sourceId });
  const { scope } = await scopeOf(actor, sourceType, sourceId, "EDITOR");
  const res = await prisma.sourceSummary.updateMany({
    where: { sourceType, sourceId, origin: "LLM" },
    data: { summary: null, keywords: [], dismissed: true, attemptError: null },
  });
  if (res.count === 0) return;
  await audit({ actor, action: "llm.summary.delete", entityType: sourceType, entityId: sourceId, projectId: scope.projectId, topicId: scope.topicId });
  await requestIndex(sourceType, sourceId);
}

/** „Neu erzeugen“ (ab Bearbeitungsrecht): sofort, ohne Entprellen — nur wenn am Ort möglich. */
export async function regenerateSourceSummary(actor: Actor, sourceType: SummarySourceType, sourceId: string): Promise<void> {
  sourceInput.parse({ sourceType, sourceId });
  const { scope } = await scopeOf(actor, sourceType, sourceId, "EDITOR");
  if (!endpointFor(await effectiveLlm(scope), "summaries")) throw new ValidationError("Für diesen Ort ist Zusammenfassen nicht eingeschaltet.");
  await requestSummary(sourceType, sourceId, { force: true, delayMs: 1 });
  await audit({ actor, action: "llm.summary.request", entityType: sourceType, entityId: sourceId, projectId: scope.projectId, topicId: scope.topicId });
}
