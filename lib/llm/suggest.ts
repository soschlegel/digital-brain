/**
 * Stufe 2, Funktion D: Termine und Aufgaben vorschlagen (Issue #57).
 *
 * Ergänzt die festen Regeln (lib/dates, lib/insights) um das, was nur ein
 * Sprachmodell versteht: „übernächsten Dienstag“ vom Dokumentdatum aus,
 * „binnen 14 Tagen“, Aufgaben wie „Antrag bis … einreichen“.
 *
 * Ablauf wie die Kurzfassung (summary.ts): Nach der Indexierung einer Notiz,
 * Datei oder eines Links stellt `requestSuggestAfterIndex` einen entprellten
 * Job `llm.suggest` ein — nur, wenn am Ort ein Endpunkt mit der Funktion
 * „Termine und Aufgaben vorschlagen“ wirkt. Der Lauf schickt den Text dieser
 * einen Quelle an genau diesen Endpunkt (background.ts), prüft die Antwort
 * streng (suggest-parse.ts) und speichert die Vorschläge je Fassung
 * (`LlmSuggestion.sourceHash`): Dieselbe Fassung geht nie zweimal ans Modell.
 *
 * Die Vorschläge sind NUR Vorschläge: Termine erscheinen im vorhandenen
 * Termin-Dialog (eintragen erst nach Bestätigung, Merker wie bei den Regeln),
 * Aufgaben lassen sich mit einem Klick als Checkbox-Zeile übernehmen
 * (`takeAiTask`, EDITOR) oder verwerfen (`dismissAiTask`, EDITOR). Alles ist
 * als KI-Vorschlag gekennzeichnet und nur Text.
 */
import { createHash } from "node:crypto";

import { Prisma, type ChunkSourceType } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { requireContentRole, requireEntryRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { loadMarks, type CalendarMark } from "@/lib/calendar/suggest";
import { compareDates, formatIsoDate, parseIsoDate, parseTime, zonedDate } from "@/lib/dates/zone";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { bookmarkAnalysisInput, fileAnalysisInput } from "@/lib/insights/service";
import { enqueue, wakeIfDue } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";
import { activeSourceSql, isScopeArchived } from "@/lib/projects/archive";
import { getSource } from "@/lib/rag/sources";
import { markSuggestedDue, withDue } from "@/lib/tasks/due";
import { createTask } from "@/lib/tasks/service";
import { transcriptText } from "@/lib/transcription/format";

import { DEFER_REASON_UNAVAILABLE } from "./availability";
import { endpointForJob, sendForPlace } from "./background";
import type { LlmClientDeps } from "./client";
import { effectiveLlm } from "./placement";
import { boundary, SUGGEST_PROMPT_VERSION, suggestSystemPrompt, suggestUserPrompt } from "./prompts";
import { endpointFor, placeKey } from "./rules";
import { documentText, isSummarySource, MAX_SUMMARY_FILE_BYTES, summaryDelayMs, SUMMARY_SOURCE_TYPES, type SummarySourceType } from "./summary";
import { AI_KEY_RE, filterKnownTasks, mergeAiDates, parseSuggestOutput, storedAiDates, storedAiTasks, type AiDate, type AiTask } from "./suggest-parse";

/** Quellarten wie bei der Kurzfassung: Notizen, Dateien (mit Text), abgerufene Links. */
export const SUGGEST_SOURCE_TYPES = SUMMARY_SOURCE_TYPES;
export type SuggestSourceType = SummarySourceType;

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Termine und Aufgaben einer Quelle vorschlagen (lib/llm/suggest.ts). */
    "llm.suggest": { sourceType: SuggestSourceType; sourceId: string; force?: boolean };
    /** Bestand gedrosselt einreihen, nachdem an einem Ort die Funktion eingeschaltet wurde. */
    "llm.suggest.backfill": Record<string, never>;
  }
}

export function suggestDedupeKey(type: SuggestSourceType, id: string): string {
  return `llm.suggest:${type}:${id}`;
}

/** Abstand der Jobs im Bestandslauf, Größe eines Laufs, Alter der Quellen (ältere haben kaum noch Termine vor sich). */
export const SUGGEST_BACKFILL_SPACING_MS = 5000;
export const SUGGEST_BACKFILL_BATCH = 200;
export const SUGGEST_BACKFILL_MAX_AGE_DAYS = 365;

/** Platz für Anweisungen und Antwort neben dem Text (Zeichen). */
const PROMPT_OVERHEAD_CHARS = 2500;

const yieldLoop = () => new Promise<void>((r) => setImmediate(r));

export async function requestSuggest(sourceType: SuggestSourceType, sourceId: string, opts: { force?: boolean; delayMs?: number; runAt?: Date } = {}): Promise<void> {
  const runAt = opts.runAt ?? new Date(Date.now() + (opts.delayMs ?? summaryDelayMs()));
  const payload = { sourceType, sourceId, ...(opts.force ? { force: true } : {}) };
  const job = await enqueue("llm.suggest", payload, { dedupeKey: suggestDedupeKey(sourceType, sourceId), maxAttempts: 3, runAt });
  if (job.deduplicated) {
    const moved = await prisma.job.updateMany({ where: { id: job.id, status: "PENDING" }, data: { runAt, ...(opts.force ? { payload } : {}) } });
    await wakeIfDue("llm.suggest", runAt, moved.count);
  }
}

/** Nach erfolgreicher Indexierung (Worker): Job nur, wenn die Funktion am Ort wirkt und dieser Stand noch nicht bewertet wurde. */
export async function requestSuggestAfterIndex(sourceType: ChunkSourceType, sourceId: string): Promise<boolean> {
  if (!isSummarySource(sourceType)) return false;
  const scope = await getSource(sourceType).scope(sourceId);
  if (!scope) return false;
  if (await isScopeArchived(scope)) return false;
  if (!endpointFor(await effectiveLlm(scope), "suggestions")) return false;
  const row = await prisma.llmSuggestion.findUnique({ where: { sourceType_sourceId: { sourceType, sourceId } }, select: { attemptSourceAt: true } });
  if (row?.attemptSourceAt && row.attemptSourceAt.getTime() === scope.updatedAt.getTime()) return false;
  await requestSuggest(sourceType, sourceId);
  return true;
}

/**
 * Dokumentdatum (Bezug für relative Angaben): Notiz → Stand dieser Fassung;
 * Datei → Erstelldatum des PDFs, sonst Hochladen; Link → Veröffentlichung,
 * sonst Abruf (wie die Erstauswertung, lib/insights/service.ts).
 */
async function referenceFor(sourceType: SuggestSourceType, sourceId: string, loaded: Parameters<typeof fileAnalysisInput>[1]): Promise<Date> {
  if (sourceType === "FILE") {
    const f = await prisma.fileEntry.findUnique({ where: { id: sourceId }, select: { name: true, createdAt: true } });
    return f ? fileAnalysisInput(f, loaded).reference : loaded.updatedAt;
  }
  if (sourceType === "BOOKMARK") {
    const b = await prisma.bookmark.findUnique({
      where: { id: sourceId },
      select: { url: true, finalUrl: true, title: true, createdAt: true, fetchedAt: true, contentTitle: true, contentDescription: true, contentText: true, contentMeta: true },
    });
    return b ? bookmarkAnalysisInput(b).reference : loaded.updatedAt;
  }
  return loaded.updatedAt;
}

/** Hash einer Fassung: Text, Dokumentdatum und Stand der Anweisungen. */
export function suggestHash(text: string, reference: string): string {
  return createHash("sha256").update(`${SUGGEST_PROMPT_VERSION}|${reference}\u0000`).update(text).digest("hex");
}

export type SuggestOutcome = "saved" | "unchanged" | "no-endpoint" | "gone" | "unsupported" | "discarded" | "failed" | "moved" | "archived";

async function writeAttempt(sourceType: SuggestSourceType, sourceId: string, hash: string | null, sourceAt: Date, error: string | null): Promise<void> {
  const data = { attemptHash: hash, attemptSourceAt: sourceAt, attemptAt: new Date(), attemptError: error };
  await prisma.llmSuggestion.upsert({ where: { sourceType_sourceId: { sourceType, sourceId } }, create: { sourceType, sourceId, ...data }, update: data });
}

/** Der Lauf (Worker-Handler "llm.suggest"). Wirft JobDeferredError, wenn der Endpunkt gerade nicht kann. */
export async function runSuggestJob(
  payload: { sourceType: SuggestSourceType; sourceId: string; force?: boolean },
  opts: { signal?: AbortSignal; log?: (m: string) => void; now?: Date } & LlmClientDeps = {},
): Promise<SuggestOutcome> {
  const { sourceType, sourceId } = payload;
  const log = opts.log ?? (() => undefined);
  const provider = getSource(sourceType);
  const scope = await provider.scope(sourceId);
  if (!scope) return "gone";
  if (await isScopeArchived(scope)) return "archived";
  const endpoint = await endpointForJob(scope, "suggestions", opts.now);
  if (!endpoint) return "no-endpoint";

  if (sourceType === "FILE") {
    const f = await prisma.fileEntry.findUnique({ where: { id: sourceId }, select: { size: true, updatedAt: true } });
    if (!f) return "gone";
    if (f.size > MAX_SUMMARY_FILE_BYTES) {
      await writeAttempt(sourceType, sourceId, null, f.updatedAt, "Datei ist zu groß für Vorschläge.");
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
  const full = [documentText(loaded.document), loaded.transcript?.length ? transcriptText(loaded.transcript) : ""].join("\n\n").trim();
  if (full.length < 20) {
    await writeAttempt(sourceType, sourceId, null, loaded.updatedAt, "Zu wenig Text für Vorschläge.");
    return "unsupported";
  }
  const reference = formatIsoDate(zonedDate(await referenceFor(sourceType, sourceId, loaded)));
  const budget = Math.max(1000, endpoint.contextChars - PROMPT_OVERHEAD_CHARS);
  const text = full.length > budget ? `${full.slice(0, budget)}\n[… gekürzt]` : full;
  const hash = suggestHash(text, reference);
  const row = await prisma.llmSuggestion.findUnique({ where: { sourceType_sourceId: { sourceType, sourceId } }, select: { attemptHash: true } });
  // Dieselbe Fassung ging schon ans Modell (Ergebnis oder Meldung liegt vor): nicht noch einmal senden.
  if (!payload.force && row?.attemptHash === hash) {
    await prisma.llmSuggestion.update({ where: { sourceType_sourceId: { sourceType, sourceId } }, data: { attemptSourceAt: loaded.updatedAt } });
    return "unchanged";
  }

  const id = boundary();
  const sent = await sendForPlace({
    endpoint,
    feature: "suggestions",
    usage: "suggest",
    currentPlace: () => provider.scope(sourceId),
    request: { system: suggestSystemPrompt(id), user: suggestUserPrompt(id, loaded.title, reference, text), signal: opts.signal },
    deps: { fetch: opts.fetch },
  });
  if (sent.kind === "moved") {
    log(`Ort geändert, ${sourceType} ${sourceId} wird neu bewertet`);
    const now = await provider.scope(sourceId);
    if (now && endpointFor(await effectiveLlm(now), "suggestions")) await requestSuggest(sourceType, sourceId, { delayMs: 1000 });
    return "moved";
  }
  if (sent.kind === "failed") {
    await writeAttempt(sourceType, sourceId, hash, loaded.updatedAt, sent.message);
    return "failed";
  }

  const parsed = parseSuggestOutput(sent.text, { sourceText: text, reference: parseIsoDate(reference)!, fallbackTitle: loaded.title });
  if (!parsed) {
    log(`${sourceType} ${sourceId}: Antwort unbrauchbar, verworfen`);
    await writeAttempt(sourceType, sourceId, hash, loaded.updatedAt, "Die Antwort des Modells war unbrauchbar und wurde verworfen.");
    return "discarded";
  }

  // Speichern nur, wenn Ort und Endpunkt noch passen.
  const saved = await prisma.$transaction(async (tx) => {
    const s = await provider.scope(sourceId, tx);
    if (!s || placeKey(s) !== placeKey(scope)) return false;
    const still = endpointFor(await effectiveLlm(s, tx), "suggestions");
    if (!still || still.id !== endpoint.id) return false;
    const data = {
      dates: parsed.dates as unknown as Prisma.InputJsonArray,
      tasks: parsed.tasks as unknown as Prisma.InputJsonArray,
      reference,
      endpointId: endpoint.id,
      endpointName: endpoint.name,
      model: endpoint.model,
      generatedAt: new Date(),
      sourceHash: hash,
      attemptHash: hash,
      attemptSourceAt: loaded.updatedAt,
      attemptAt: new Date(),
      attemptError: null,
    };
    await tx.llmSuggestion.upsert({ where: { sourceType_sourceId: { sourceType, sourceId } }, create: { sourceType, sourceId, ...data }, update: data });
    return true;
  });
  if (!saved) return "moved";
  log(`${sourceType} ${sourceId}: ${parsed.dates.length} Termine, ${parsed.tasks.length} Aufgaben vorgeschlagen`);
  return "saved";
}

// ---------------------------------------------------------------------------
// Bestand nachziehen
// ---------------------------------------------------------------------------

export async function requestSuggestBackfill(): Promise<void> {
  await enqueue("llm.suggest.backfill", {}, { dedupeKey: "llm.suggest.backfill", maxAttempts: 3 });
}

const TABLE: Record<SuggestSourceType, Prisma.Sql> = {
  NOTE: Prisma.sql`"Note"`,
  FILE: Prisma.sql`"FileEntry"`,
  BOOKMARK: Prisma.sql`"Bookmark"`,
};

/**
 * Reiht Quellen ohne Vorschlags-Lauf an Orten mit eingeschalteter Funktion
 * ein — gedrosselt (ein Job je 5 s, höchstens 200 je Lauf, danach stellt er
 * sich erneut ein) und nur Quellen, die im letzten Jahr geändert wurden.
 */
export async function runSuggestBackfill(now = new Date()): Promise<number> {
  const rows = await prisma.llmAssignment.findMany({ where: { project: { archivedAt: null } }, include: { endpoint: { select: { enabled: true } } } });
  const eligible = (r: (typeof rows)[number]) => Boolean(r.endpointId && r.endpoint?.enabled && r.suggestions);
  const projects = rows.filter((r) => !r.topicId && eligible(r)).map((r) => r.projectId);
  const topics = rows.filter((r) => r.topicId && eligible(r)).map((r) => r.topicId!);
  const excluded = rows.filter((r) => r.topicId && !eligible(r)).map((r) => r.topicId!);
  if (projects.length === 0 && topics.length === 0) return 0;
  const since = new Date(now.getTime() - SUGGEST_BACKFILL_MAX_AGE_DAYS * 86_400_000);
  let n = 0;
  for (const type of SUGGEST_SOURCE_TYPES) {
    if (n >= SUGGEST_BACKFILL_BATCH) break;
    const found = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT s."id" FROM ${TABLE[type]} s
      WHERE ((s."projectId" = ANY(${projects}::text[]) AND (s."topicId" IS NULL OR NOT (s."topicId" = ANY(${excluded}::text[])))) OR s."topicId" = ANY(${topics}::text[]))
        AND s."updatedAt" >= ${since}
        AND ${activeSourceSql(type)}
        AND NOT EXISTS (SELECT 1 FROM "LlmSuggestion" x WHERE x."sourceType"::text = ${type} AND x."sourceId" = s."id")
        AND NOT EXISTS (SELECT 1 FROM "Job" j WHERE j."dedupeKey" = ${`llm.suggest:${type}:`} || s."id" AND j."status" IN ('PENDING', 'RUNNING'))
      ORDER BY s."updatedAt" DESC
      LIMIT ${SUGGEST_BACKFILL_BATCH - n}`;
    for (const r of found) {
      await requestSuggest(type, r.id, { runAt: new Date(now.getTime() + n * SUGGEST_BACKFILL_SPACING_MS) });
      n++;
    }
  }
  if (n >= SUGGEST_BACKFILL_BATCH) {
    await enqueue("llm.suggest.backfill", {}, { dedupeKey: "llm.suggest.backfill", maxAttempts: 3, runAt: new Date(now.getTime() + n * SUGGEST_BACKFILL_SPACING_MS) });
  }
  return n;
}

// ---------------------------------------------------------------------------
// Anzeige, Übernehmen, Verwerfen (Rechte über lib/access)
// ---------------------------------------------------------------------------

export type AiDateView = AiDate & { durationMinutes: number; mark: CalendarMark | null };
export type AiTaskView = AiTask;

export type AiSuggestionsView = {
  dates: AiDateView[];
  tasks: AiTaskView[];
  endpointName: string | null;
  model: string | null;
  generatedAt: Date | null;
  /** Ein Lauf wartet bzw. läuft; `waiting`: weil der Endpunkt gerade nicht erreichbar ist. */
  pending: boolean;
  waiting: boolean;
  /** Übernehmen/Verwerfen erlaubt (EDITOR, nicht archiviert). */
  canEdit: boolean;
};

const sourceInput = z.object({ sourceType: z.enum(SUGGEST_SOURCE_TYPES), sourceId: z.string().min(1).max(100).regex(/^[^:\s]+$/) });
const keyInput = z.string().regex(AI_KEY_RE, "Ungültiger Vorschlag.");

function durationOf(d: Pick<AiDate, "allDay" | "startTime" | "endTime">): number {
  if (d.allDay) return 24 * 60;
  const s = d.startTime ? parseTime(d.startTime) : null;
  const e = d.endTime ? parseTime(d.endTime) : null;
  return s && e ? e.h * 60 + e.min - (s.h * 60 + s.min) : 60;
}

async function calendarMarks(sourceType: SuggestSourceType, sourceId: string): Promise<Map<string, CalendarMark>> {
  if (sourceType === "NOTE") {
    const m = await loadMarks([sourceId]);
    return new Map([...m].map(([k, v]) => [k.slice(sourceId.length + 1), v]));
  }
  const rows = await prisma.sourceCalendarEntry.findMany({ where: { sourceType, sourceId }, include: { user: { select: { name: true, email: true } } } });
  return new Map(rows.map((r) => [r.key, { way: r.way, who: r.user ? (r.user.name ?? r.user.email) : null, at: r.createdAt, eventUrl: r.eventUrl, date: r.date, startTime: r.startTime }]));
}

/**
 * KI-Vorschläge einer Quelle (Leserecht am Ort). `ruleDates`: Termine der
 * festen Regeln (AUCH ausgeblendete) — gleiche Tage zeigt nur die Regel.
 * Termine nur ab heute; ausgeblendete, übernommene und verworfene fallen weg;
 * Aufgaben, die in der Notiz schon stehen, ebenso. Archiviertes Projekt:
 * nur schon Eingetragenes.
 */
export async function getAiSuggestions(
  actor: Actor,
  sourceType: SuggestSourceType,
  sourceId: string,
  opts: { now?: Date; ruleDates?: ReadonlyArray<{ date: string; startTime: string | null }> } = {},
): Promise<AiSuggestionsView> {
  sourceInput.parse({ sourceType, sourceId });
  const scope = await getSource(sourceType).scope(sourceId);
  if (!scope) throw new NotFoundError();
  const role = await requireContentRole(actor, scope, "VIEWER");
  const [row, job, archived] = await Promise.all([
    prisma.llmSuggestion.findUnique({ where: { sourceType_sourceId: { sourceType, sourceId } } }),
    prisma.job.findFirst({ where: { type: "llm.suggest", status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["sourceId"], equals: sourceId } }, select: { lastError: true } }),
    isScopeArchived(scope),
  ]);
  const base = { pending: Boolean(job), waiting: Boolean(job?.lastError?.includes(DEFER_REASON_UNAVAILABLE)), canEdit: !archived && (role === "EDITOR" || role === "MANAGER") };
  if (!row || !row.generatedAt) return { dates: [], tasks: [], endpointName: null, model: null, generatedAt: null, ...base };

  const today = zonedDate(opts.now ?? new Date());
  const [marks, taskMarks] = await Promise.all([
    calendarMarks(sourceType, sourceId),
    prisma.llmSuggestionMark.findMany({ where: { sourceType, sourceId }, select: { key: true } }),
  ]);
  const dates: AiDateView[] = [];
  for (const d of mergeAiDates(opts.ruleDates ?? [], storedAiDates(row.dates))) {
    const day = parseIsoDate(d.date);
    if (!day || compareDates(day, today) < 0) continue;
    const mark = marks.get(d.key) ?? null;
    if (mark?.way === "DISMISSED") continue;
    if (archived && !mark) continue;
    dates.push({ ...d, durationMinutes: durationOf(d), mark });
  }
  const handled = new Set(taskMarks.map((m) => m.key));
  let tasks = archived ? [] : storedAiTasks(row.tasks).filter((t) => !handled.has(t.key));
  if (sourceType === "NOTE" && tasks.length) {
    const existing = await prisma.task.findMany({ where: { noteId: sourceId }, select: { text: true } });
    tasks = filterKnownTasks(tasks, existing.map((t) => t.text));
  }
  return { dates, tasks, endpointName: row.endpointName, model: row.model, generatedAt: row.generatedAt, ...base };
}

async function requireTaskSuggestion(actor: Actor, sourceType: SuggestSourceType, sourceId: string, key: string) {
  sourceInput.parse({ sourceType, sourceId });
  const k = keyInput.parse(key);
  const scope = await getSource(sourceType).scope(sourceId);
  if (!scope) throw new NotFoundError();
  // Übernehmen und Verwerfen ändern etwas am Ort: EDITOR, im archivierten Projekt gesperrt.
  await requireEntryRole(actor, { ...scope, archivedAt: scope.archivedAt ?? null }, "EDITOR", { changes: true });
  const row = await prisma.llmSuggestion.findUnique({ where: { sourceType_sourceId: { sourceType, sourceId } }, select: { tasks: true, reference: true } });
  const task = storedAiTasks(row?.tasks).find((t) => t.key === k);
  if (!task) throw new NotFoundError("Vorschlag nicht gefunden.");
  return { scope, task, reference: row?.reference ?? null };
}

/** Zeilentext der übernommenen Aufgabe: Fälligkeit markiert („bis @TT.MM.JJJJ“ bzw. `@` an derselben Angabe im Text), wenn der Text selbst keine markiert. */
export function taskLineText(task: Pick<AiTask, "text" | "due">, reference: Date): string {
  if (!task.due || !parseIsoDate(task.due)) return task.text;
  // Nennt der Text selbst einen Tag, gilt der (er stammt aus der Quelle) — auch wenn das Modell anders gerechnet hat.
  return markSuggestedDue(task.text, { reference }) ?? withDue(task.text, { date: task.due }, { reference }) ?? task.text;
}

/**
 * Aufgabe übernehmen: als Checkbox-Zeile `- [ ] …` — bei einer Notiz in
 * dieselbe Notiz, bei Dateien und Links in die Sammel-Notiz „Aufgaben“ am
 * selben Ort (wie die Schnelleingabe; wird bei Bedarf angelegt). EDITOR.
 */
export async function takeAiTask(actor: Actor, sourceType: SuggestSourceType, sourceId: string, key: string): Promise<{ noteId: string; createdNote: boolean }> {
  const { scope, task } = await requireTaskSuggestion(actor, sourceType, sourceId, key);
  const done = await prisma.llmSuggestionMark.findUnique({ where: { sourceType_sourceId_key: { sourceType, sourceId, key: task.key } } });
  if (done) throw new ValidationError(done.state === "TAKEN" ? "Diese Aufgabe wurde schon übernommen." : "Dieser Vorschlag wurde verworfen.");
  const res = await createTask(actor, {
    projectId: scope.projectId,
    topicId: scope.topicId,
    noteId: sourceType === "NOTE" ? sourceId : null,
    // Bezug „jetzt“: „bis @TT.MM.JJJJ“ ist ausdrücklich und hängt von nichts ab.
    text: taskLineText(task, new Date()),
  });
  await prisma.llmSuggestionMark.upsert({
    where: { sourceType_sourceId_key: { sourceType, sourceId, key: task.key } },
    create: { sourceType, sourceId, key: task.key, state: "TAKEN", userId: actor.userId, noteId: res.noteId },
    update: { state: "TAKEN", userId: actor.userId, noteId: res.noteId },
  });
  await audit({ actor, action: "llm.suggestion.take", entityType: sourceType, entityId: sourceId, projectId: scope.projectId, topicId: scope.topicId, details: { key: task.key, noteId: res.noteId } });
  return { noteId: res.noteId, createdNote: res.createdNote };
}

/** Aufgabenvorschlag verwerfen — gilt für alle, die die Quelle sehen (EDITOR, wie „Kein Termin“). */
export async function dismissAiTask(actor: Actor, sourceType: SuggestSourceType, sourceId: string, key: string): Promise<void> {
  const { scope, task } = await requireTaskSuggestion(actor, sourceType, sourceId, key);
  await prisma.llmSuggestionMark.upsert({
    where: { sourceType_sourceId_key: { sourceType, sourceId, key: task.key } },
    create: { sourceType, sourceId, key: task.key, state: "DISMISSED", userId: actor.userId },
    update: {},
  });
  await audit({ actor, action: "llm.suggestion.dismiss", entityType: sourceType, entityId: sourceId, projectId: scope.projectId, topicId: scope.topicId, details: { key: task.key } });
}
