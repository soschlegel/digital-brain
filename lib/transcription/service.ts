/**
 * Transkripte von Audio- und Videodateien — Dienste mit Akteur.
 *
 * Rechte ausschließlich über lib/access: Lesen wie die Datei (VIEWER),
 * Anstoßen/Abbrechen ab EDITOR — das ist ein Schreibvorgang und deshalb in
 * archivierten Projekten gesperrt (Regel 7). „Als Notiz übernehmen“ legt eine
 * Notiz am Ort der Datei an (`createNote`, EDITOR dort).
 *
 * Ein Transkript gehört zu GENAU einer Datei-Version. Eine neue Version
 * bekommt ein eigenes (automatisch, wenn der Ort das will); das der alten
 * bleibt an der alten Version und wird als „veraltet“ angezeigt.
 *
 * Die Arbeit selbst macht der Worker (Job `transcription.run`, ./run.ts)
 * auf einer eigenen Bahn — andere Jobs laufen währenddessen weiter.
 */
import { Prisma, type Transcript, type TranscriptionMode } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { atLeast, requireContentRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { createNote } from "@/lib/content/notes";
import { fileKind } from "@/lib/content/mime";
import { referenceMarkdown } from "@/lib/content/reference-parse";
import { AppError, NotFoundError, ValidationError } from "@/lib/errors";
import { enqueue } from "@/lib/jobs/queue";
import { unavailableUntil } from "@/lib/llm/availability";
import { effectiveLlm, type Place } from "@/lib/llm/placement";
import { endpointFor } from "@/lib/llm/rules";
import { prisma, type Db } from "@/lib/prisma";
import { isProjectArchived } from "@/lib/projects/archive";
import { checkRate } from "@/lib/rate-limit";
import { publish } from "@/lib/realtime/events";

import { queueLimit } from "./config";
import { formatClock, transcriptNoteMarkdown, type TranscriptSegment } from "./format";
import { segmentsFromJson } from "./parse";
import { chooseWay, setupProblem, type WayDecision, type WayEndpoint } from "./rules";
import { localStatus, type LocalStatus } from "./settings";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Eine Datei-Version transkribieren (lib/transcription/run.ts) — eigene Bahn im Worker. */
    "transcription.run": { transcriptId: string };
  }
}

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    /** Zustand eines Transkripts geändert (eingereiht, läuft, fertig …). */
    "transcript.updated": { fileId: string; projectId: string; topicId: string | null; state: string };
  }
}

export const OPEN_STATES = ["QUEUED", "RUNNING", "WAITING"] as const;

const fileIdInput = z.string().min(1).max(100);

export function transcriptionDedupeKey(fileVersionId: string): string {
  return `transcription:${fileVersionId}`;
}

/** Ist die Datei Audio oder Video? */
export function isMediaFile(name: string, mimeType: string): boolean {
  const k = fileKind(name, mimeType);
  return k === "audio" || k === "video";
}

// ---------------------------------------------------------------------------
// Weg am Ort
// ---------------------------------------------------------------------------

export type PlaceWay = {
  mode: TranscriptionMode;
  auto: boolean;
  endpoint: (WayEndpoint & { model: string }) | null;
  local: LocalStatus;
};

/** Was an einem Ort gilt: Weg, Automatik, Endpunkt (mit Erreichbarkeit), Zustand des Servers. */
export async function placeWay(place: Place, db: Db = prisma): Promise<PlaceWay> {
  const eff = await effectiveLlm(place, db);
  const ep = endpointFor(eff, "transcribe");
  let endpoint: PlaceWay["endpoint"] = null;
  if (ep) {
    const row = await db.llmEndpoint.findUnique({ where: { id: ep.id }, select: { retryAfter: true, model: true, transcriptionModel: true } });
    if (row) endpoint = { id: ep.id, name: ep.name, location: ep.location, available: !unavailableUntil(row), model: row.transcriptionModel || row.model };
  }
  return { mode: eff.transcription.mode, auto: eff.transcription.auto, endpoint, local: await localStatus() };
}

export function decide(w: PlaceWay): WayDecision {
  return chooseWay(w.mode, w.endpoint, { ready: w.local.ready, reason: w.local.reason });
}

// ---------------------------------------------------------------------------
// Anstoßen
// ---------------------------------------------------------------------------

async function loadFile(fileId: string) {
  const file = await prisma.fileEntry.findUnique({ where: { id: fileIdInput.parse(fileId) } });
  if (!file) throw new NotFoundError("Datei nicht gefunden.");
  return file;
}

async function publishState(t: { fileId: string; state: string }, place: { projectId: string; topicId: string | null }, db: Db = prisma): Promise<void> {
  await publish("transcript.updated", { fileId: t.fileId, projectId: place.projectId, topicId: place.topicId, state: t.state }, db).catch(() => undefined);
}

/**
 * Legt das Transkript der aktuellen Version an bzw. setzt es zurück und
 * stellt den Job ein. Läuft schon eins, bleibt es dabei (kein Doppel).
 */
async function queueCurrentVersion(
  file: { id: string; version: number; projectId: string; topicId: string | null },
  requestedById: string | null,
): Promise<{ transcript: Transcript; already: boolean }> {
  const fv = await prisma.fileVersion.findUnique({ where: { fileId_version: { fileId: file.id, version: file.version } } });
  if (!fv) throw new NotFoundError("Version nicht gefunden.");
  const existing = await prisma.transcript.findUnique({ where: { fileVersionId: fv.id } });
  if (existing && (OPEN_STATES as readonly string[]).includes(existing.state)) return { transcript: existing, already: true };
  const open = await prisma.transcript.count({ where: { state: { in: [...OPEN_STATES] } } });
  if (open >= queueLimit()) throw new ValidationError("Die Warteschlange der Transkription ist voll. Bitte später noch einmal versuchen.");
  const reset = {
    state: "QUEUED" as const,
    text: null,
    segments: Prisma.DbNull,
    language: null,
    origin: null,
    endpointId: null,
    endpointName: null,
    model: null,
    durationSeconds: null,
    progress: null,
    error: null,
    requestedById,
    requestedAt: new Date(),
    startedAt: null,
    finishedAt: null,
  };
  const transcript = await prisma.$transaction(async (tx) => {
    const t = existing
      ? await tx.transcript.update({ where: { id: existing.id }, data: reset })
      : await tx.transcript.create({ data: { fileId: file.id, fileVersionId: fv.id, version: fv.version, ...reset } });
    await publishState(t, file, tx);
    return t;
  });
  await enqueue("transcription.run", { transcriptId: transcript.id }, { dedupeKey: transcriptionDedupeKey(fv.id), maxAttempts: 3 });
  return { transcript, already: false };
}

export type RequestResult = { state: Transcript["state"]; already: boolean; way: WayDecision["way"] };

/**
 * „Transkribieren“ bzw. „Neu transkribieren“ (EDITOR, Web oder MCP).
 * Prüft vorher, ob am Ort überhaupt ein Weg eingerichtet ist — sonst eine
 * Meldung, was fehlt.
 */
export async function requestTranscription(actor: Actor, fileId: string): Promise<RequestResult> {
  const file = await loadFile(fileId);
  await requireContentRole(actor, { projectId: file.projectId, topicId: file.topicId }, "EDITOR");
  if (!isMediaFile(file.name, file.mimeType)) throw new ValidationError("Transkribieren geht nur bei Audio- und Videodateien.");
  const rate = checkRate("transcribe", actor.kind === "apiKey" ? `key:${actor.apiKeyId}` : actor.userId);
  if (!rate.ok) throw new AppError(`Zu viele Transkriptionen angestoßen. Bitte in ${rate.retryAfter} s erneut versuchen.`, 429);
  const way = await placeWay(file);
  const problem = setupProblem(way.mode, way.endpoint, way.local);
  if (problem) throw new ValidationError(problem);
  const { transcript, already } = await queueCurrentVersion(file, actor.userId);
  if (!already) {
    await audit({
      actor,
      action: "transcription.request",
      entityType: "FileEntry",
      entityId: file.id,
      projectId: file.projectId,
      topicId: file.topicId,
      details: { version: file.version, way: decide(way).way },
    });
  }
  return { state: transcript.state, already, way: decide(way).way };
}

/**
 * Automatik: Nach dem Hochladen bzw. einer neuen Version (Upload, Teilen-
 * Ziel, Posteingang, MCP — alle laufen über createFile/replaceFile). Nur,
 * wenn der Ort es will und ein Weg eingerichtet ist; Fehler hier dürfen das
 * Hochladen nie scheitern lassen.
 */
export async function autoTranscribe(fileId: string): Promise<boolean> {
  try {
    const file = await prisma.fileEntry.findUnique({ where: { id: fileId } });
    if (!file || !isMediaFile(file.name, file.mimeType)) return false;
    if (await isProjectArchived(file.projectId)) return false;
    const way = await placeWay(file);
    if (!way.auto || setupProblem(way.mode, way.endpoint, way.local)) return false;
    const { already } = await queueCurrentVersion(file, file.createdById);
    return !already;
  } catch (err) {
    console.error("[transkription] automatisch anstoßen fehlgeschlagen:", err instanceof Error ? err.message : err);
    return false;
  }
}

/** „Abbrechen“ (EDITOR): wartende Aufträge fallen weg, ein laufender wird beendet (der Job sieht den Zustand). */
export async function cancelTranscription(actor: Actor, fileId: string): Promise<boolean> {
  const file = await loadFile(fileId);
  await requireContentRole(actor, { projectId: file.projectId, topicId: file.topicId }, "EDITOR");
  const fv = await prisma.fileVersion.findUnique({ where: { fileId_version: { fileId: file.id, version: file.version } } });
  if (!fv) return false;
  const res = await prisma.transcript.updateMany({
    where: { fileVersionId: fv.id, state: { in: [...OPEN_STATES] } },
    data: { state: "CANCELED", error: "Abgebrochen.", finishedAt: new Date(), progress: null },
  });
  if (res.count === 0) return false;
  await prisma.job.deleteMany({ where: { dedupeKey: transcriptionDedupeKey(fv.id), status: "PENDING" } });
  await publishState({ fileId: file.id, state: "CANCELED" }, file);
  await audit({ actor, action: "transcription.cancel", entityType: "FileEntry", entityId: file.id, projectId: file.projectId, topicId: file.topicId, details: { version: file.version } });
  return true;
}

// ---------------------------------------------------------------------------
// Ansicht
// ---------------------------------------------------------------------------

export type TranscriptInfo = {
  version: number;
  state: Transcript["state"];
  text: string | null;
  segments: TranscriptSegment[];
  language: string | null;
  origin: Transcript["origin"];
  endpointName: string | null;
  model: string | null;
  durationSeconds: number | null;
  progress: number | null;
  error: string | null;
  requestedAt: Date;
  finishedAt: Date | null;
};

export type TranscriptView = {
  media: boolean;
  /** Transkript der angezeigten Version (oder null). */
  transcript: TranscriptInfo | null;
  /** Neuestes fertiges Transkript einer ÄLTEREN Version, wenn die angezeigte keins hat. */
  stale: TranscriptInfo | null;
  canEdit: boolean;
  /** EDITOR am Ort (z. B. „Als Notiz übernehmen“, auch bei älteren Versionen). */
  canWrite: boolean;
  /** Was fehlt, damit transkribiert werden kann (nur für Bearbeitende). */
  setupProblem: string | null;
  /** Weg, der jetzt genommen würde. */
  way: WayDecision["way"] | null;
  /** Position in der Warteschlange (1 = als Nächstes), nur bei „eingereiht“. */
  queuePosition: number | null;
  /** Die Aufnahme ginge an einen fremden Dienst (Hinweis in der Oberfläche). */
  external: boolean;
  endpointName: string | null;
};

function info(t: Transcript): TranscriptInfo {
  return {
    version: t.version,
    state: t.state,
    text: t.text,
    segments: segmentsFromJson(t.segments),
    language: t.language,
    origin: t.origin,
    endpointName: t.endpointName,
    model: t.model,
    durationSeconds: t.durationSeconds,
    progress: t.progress,
    error: t.error,
    requestedAt: t.requestedAt,
    finishedAt: t.finishedAt,
  };
}

/** Transkript einer Datei (Version: angezeigte, Standard aktuelle) mit Leserecht. */
export async function getTranscriptView(actor: Actor, fileId: string, version?: number): Promise<TranscriptView> {
  const file = await loadFile(fileId);
  const role = await requireContentRole(actor, { projectId: file.projectId, topicId: file.topicId }, "VIEWER");
  const v = version ?? file.version;
  const media = isMediaFile(file.name, file.mimeType);
  const empty: TranscriptView = { media, transcript: null, stale: null, canEdit: false, canWrite: false, setupProblem: null, way: null, queuePosition: null, external: false, endpointName: null };
  if (!media) return empty;
  const rows = await prisma.transcript.findMany({ where: { fileId: file.id, version: { lte: v } }, orderBy: { version: "desc" } });
  const own = rows.find((r) => r.version === v) ?? null;
  const older = own?.state === "DONE" ? null : (rows.find((r) => r.version < v && r.state === "DONE") ?? null);
  const canEdit = atLeast(role, "EDITOR") && v === file.version;
  let setup: string | null = null;
  let way: WayDecision["way"] | null = null;
  let external = false;
  let endpointName: string | null = null;
  if (canEdit) {
    const w = await placeWay(file);
    setup = setupProblem(w.mode, w.endpoint, w.local);
    way = decide(w).way;
    external = Boolean(w.endpoint && w.mode !== "LOCAL_ONLY" && w.endpoint.location === "EXTERNAL");
    endpointName = w.mode !== "LOCAL_ONLY" ? (w.endpoint?.name ?? null) : null;
  }
  let queuePosition: number | null = null;
  if (own?.state === "QUEUED") {
    queuePosition = (await prisma.transcript.count({ where: { state: { in: ["QUEUED", "RUNNING"] }, requestedAt: { lt: own.requestedAt } } })) + 1;
  }
  return { media, transcript: own ? info(own) : null, stale: older ? info(older) : null, canEdit, canWrite: atLeast(role, "EDITOR"), setupProblem: setup, way, queuePosition, external, endpointName };
}

/** Kennzeichen „Transkript vorhanden“ für die Dateiliste (aktuelle Version, fertig). */
export async function transcribedFileIds(files: ReadonlyArray<{ id: string; version: number }>): Promise<Set<string>> {
  if (files.length === 0) return new Set();
  const rows = await prisma.transcript.findMany({
    where: { state: "DONE", OR: files.map((f) => ({ fileId: f.id, version: f.version })) },
    select: { fileId: true },
  });
  return new Set(rows.map((r) => r.fileId));
}

export { currentTranscriptSegments } from "./segments";

// ---------------------------------------------------------------------------
// Als Notiz übernehmen
// ---------------------------------------------------------------------------

export function originLine(t: Pick<TranscriptInfo, "origin" | "endpointName" | "model" | "finishedAt" | "version">): string {
  const by = t.origin === "LOCAL" ? `auf diesem Server${t.model ? ` (Modell ${t.model})` : ""}` : `über ${t.endpointName ?? "einen KI-Endpunkt"}${t.model ? ` (Modell ${t.model})` : ""}`;
  return `Automatisch transkribiert ${by}, Version ${t.version}${t.finishedAt ? `, ${t.finishedAt.toISOString().slice(0, 10)}` : ""}. Kann Fehler enthalten.`;
}

/** Legt eine Notiz mit dem Transkript am Ort der Datei an (EDITOR dort, über createNote). */
export async function transcriptToNote(actor: Actor, fileId: string, version?: number): Promise<{ noteId: string; projectId: string; topicId: string | null }> {
  const view = await getTranscriptView(actor, fileId, version);
  const t = view.transcript?.state === "DONE" ? view.transcript : null;
  if (!t || t.segments.length === 0) throw new ValidationError("Es gibt noch kein fertiges Transkript.");
  const file = await loadFile(fileId);
  const content = transcriptNoteMarkdown({
    sourceLink: referenceMarkdown({ type: "FILE", id: file.id, title: file.name }),
    originLine: originLine(t),
    segments: t.segments,
  });
  const note = await createNote(actor, { projectId: file.projectId, topicId: file.topicId, title: `Transkript: ${file.name}`.slice(0, 200), content });
  return { noteId: note.id, projectId: note.projectId, topicId: note.topicId };
}

/** Text für MCP: mit oder ohne Zeitmarken. */
export function transcriptPlain(segments: readonly TranscriptSegment[], withTimes: boolean): string {
  return withTimes ? segments.map((s) => `[${formatClock(s.start)}] ${s.text}`).join("\n") : segments.map((s) => s.text).join(" ");
}
