/**
 * Der Lauf einer Transkription (Worker-Handler `transcription.run`).
 *
 * Der Worker hält nur das Warten: ffprobe, ffmpeg und whisper.cpp laufen als
 * Kindprozesse (./tools.ts), Anfragen an Endpunkte sind asynchron. Die
 * Ereignisschleife bleibt frei; der Job läuft auf einer eigenen Bahn
 * (worker/index.ts, Standard höchstens EINE Transkription gleichzeitig) —
 * Index, Erinnerungen und andere Jobs laufen nebenher weiter.
 *
 * Ablauf: Weg wählen (./rules.ts) → Dauer prüfen (ffprobe) → Endpunkt: in
 * Abschnitte teilen (ffmpeg, WAV 16 kHz), nacheinander senden, Zeitmarken
 * verschieben, zusammenfügen; Server: Tonspur umwandeln, whisper-cli mit
 * Fortschritt → speichern → Datei neu indexieren (Text mit Zeitmarken) und
 * ggf. KI-Kurzfassung anstoßen.
 *
 * Endpunkt nicht erreichbar: Ist „Endpunkt, sonst Server“ eingestellt und der
 * Server bereit, übernimmt er; sonst wartet der Job (JobDeferredError, kein
 * Versuch verbraucht, Zustand „wartet auf Endpunkt“).
 *
 * Abbrechen: Der Lauf fragt alle 2 s den Zustand ab; „abgebrochen“ beendet
 * den Kindprozess bzw. die Anfrage. Beim Herunterfahren des Workers geht der
 * Auftrag zurück in die Warteschlange.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";

import { Prisma, type Transcript } from "@/lib/generated/prisma/client";

import { wakeVoiceNote } from "@/lib/capture/voice-wake";
import { blobExists, blobPath } from "@/lib/content/storage";
import { dataPath } from "@/lib/data-dir";
import { JobDeferredError } from "@/lib/jobs/queue";
import { DEFER_REASON_UNAVAILABLE, markEndpointFailure, markEndpointOk, recordUsage, release, tryAcquire } from "@/lib/llm/availability";
import { openSecret } from "@/lib/crypto/secret-box";
import { SECRET_PURPOSE } from "@/lib/llm/endpoints";
import { LlmError } from "@/lib/llm/errors";
import { effectiveLlm } from "@/lib/llm/placement";
import { endpointFor } from "@/lib/llm/rules";
import { requestSummary } from "@/lib/llm/summary";
import { prisma } from "@/lib/prisma";
import { isPlaceArchived, isProjectArchived } from "@/lib/projects/archive";
import { requestIndex } from "@/lib/rag/indexing";
import { publish } from "@/lib/realtime/events";

import { ffmpegTimeoutMs, localTimeoutMs, maxDurationSeconds, transcriptionThreads } from "./config";
import { formatClock, transcriptText } from "./format";
import { transcribeViaEndpoint, type EndpointDeps } from "./endpoint";
import { modelPath, WHISPER_MODELS } from "./models";
import { chunkSecondsFor, mergeChunkResults, parseFfprobe, parseWhisperCppJson, parseWhisperProgress, planChunks, type ParsedTranscript } from "./parse";
import { decide, placeWay, type PlaceWay } from "./service";
import { ffmpegArgs, ffprobeArgs, runTool, toolBin, ToolError, whisperArgs } from "./tools";

export type RunOutcome = "done" | "failed" | "canceled" | "gone" | "archived";

export type RunOptions = {
  /** Beenden des Workers (SIGTERM). */
  signal?: AbortSignal;
  log?: (m: string) => void;
  /** Lebenszeichen für die Warteschlange (lockedAt auffrischen), sonst gälte ein langer Lauf als verwaist. */
  jobId?: string;
  /** Abstand der Zustandsabfrage (Abbrechen) in ms. */
  pollMs?: number;
} & EndpointDeps;

class Canceled extends Error {}

/** Fehler, die am Auftrag liegen (kein Wiederholen) — Meldung für die Oberfläche. */
class TranscriptionFailure extends Error {}

const LEFTOVER_MS = 24 * 3600_000;

/** Annahme für Aufnahmen ohne Längenangabe (Obergrenze für Umwandlung und Zeitlimit des Server-Wegs). */
const UNKNOWN_DURATION_SECONDS = 30 * 60;

/** Arbeitsordner älterer, abgebrochener Läufe (Absturz) entfernen. */
async function cleanupLeftovers(root: string): Promise<void> {
  const entries = await readdir(root).catch(() => [] as string[]);
  for (const e of entries) {
    const p = path.join(root, e);
    const s = await stat(p).catch(() => null);
    if (s && Date.now() - s.mtimeMs > LEFTOVER_MS) await rm(p, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function update(id: string, data: Prisma.TranscriptUpdateManyMutationInput, onlyOpen = true): Promise<boolean> {
  const res = await prisma.transcript.updateMany({ where: { id, ...(onlyOpen ? { state: { in: ["QUEUED", "RUNNING", "WAITING"] } } : {}) }, data });
  return res.count > 0;
}

export async function runTranscriptionJob(payload: { transcriptId: string }, opts: RunOptions = {}): Promise<RunOutcome> {
  const log = opts.log ?? (() => undefined);
  const t = await prisma.transcript.findUnique({ where: { id: payload.transcriptId }, include: { file: true, fileVersion: true } });
  if (!t) return "gone";
  if (t.state === "DONE" || t.state === "CANCELED" || t.state === "FAILED") return t.state === "DONE" ? "done" : t.state === "CANCELED" ? "canceled" : "failed";
  const file = t.file;
  const place = { projectId: file.projectId, topicId: file.topicId };
  const notify = async (state: string) => {
    await publish("transcript.updated", { fileId: file.id, ...place, state }).catch(() => undefined);
    // Wartet eine Sprachnotiz der Schnelleingabe auf dieses Transkript, gleich weitermachen (lib/capture/voice.ts).
    if (state === "DONE" || state === "FAILED") await wakeVoiceNote(file.id, t.version).catch(() => undefined);
  };

  // Archiviertes Projekt oder Topic (Regel 7/7a): Hintergrundarbeit ruht.
  if (await isPlaceArchived(file)) {
    const what = (await isProjectArchived(file.projectId)) ? "Das Projekt" : "Das Topic";
    await update(t.id, { state: "FAILED", error: `${what} ist archiviert — nach dem Wiederherstellen neu anstoßen.`, finishedAt: new Date(), progress: null });
    await notify("FAILED");
    return "archived";
  }

  const way = await placeWay(place);
  let decision = decide(way);
  if (decision.way === "none") {
    await update(t.id, { state: "FAILED", error: decision.reason, finishedAt: new Date() });
    await notify("FAILED");
    return "failed";
  }
  if (decision.way === "wait") {
    await update(t.id, { state: "WAITING", error: null });
    await notify("WAITING");
    const ep = await prisma.llmEndpoint.findUnique({ where: { id: decision.endpoint.id }, select: { retryAfter: true } });
    const at = ep?.retryAfter && ep.retryAfter > new Date() ? ep.retryAfter : new Date(Date.now() + 30_000);
    throw new JobDeferredError(new Date(at.getTime() + Math.floor(Math.random() * 15_000)), DEFER_REASON_UNAVAILABLE);
  }

  // Abbrechen (Zustand) und Beenden des Workers wirken auf dasselbe Signal.
  const ctl = new AbortController();
  const onStop = () => ctl.abort();
  opts.signal?.addEventListener("abort", onStop, { once: true });
  let canceled = false;
  const poll = setInterval(() => {
    void prisma.transcript
      .findUnique({ where: { id: t.id }, select: { state: true } })
      .then((r) => {
        if (!r || r.state === "CANCELED") {
          canceled = true;
          ctl.abort();
        }
      })
      .catch(() => undefined);
  }, opts.pollMs ?? 2000);
  const heartbeat = opts.jobId
    ? setInterval(() => void prisma.job.updateMany({ where: { id: opts.jobId!, status: "RUNNING" }, data: { lockedAt: new Date() } }).catch(() => undefined), 60_000)
    : null;

  const root = dataPath("transkription");
  await mkdir(root, { recursive: true });
  await cleanupLeftovers(root);
  const work = path.join(root, `${t.id}-${randomBytes(4).toString("hex")}`);
  await mkdir(work, { recursive: true });

  await update(t.id, { state: "RUNNING", startedAt: new Date(), progress: 0, error: null });
  await notify("RUNNING");
  try {
    const input = blobPath(t.fileVersion.sha256);
    if (!(await blobExists(t.fileVersion.sha256))) throw new TranscriptionFailure("Dateiinhalt fehlt in der Ablage.");
    const probe = parseFfprobe((await runTool(toolBin("ffprobe"), ffprobeArgs(input), { timeoutMs: 60_000, signal: ctl.signal })).stdout);
    if (!probe) throw new TranscriptionFailure("Die Datei ließ sich nicht als Audio oder Video lesen.");
    if (!probe.hasAudio) throw new TranscriptionFailure("Die Datei hat keine Tonspur.");
    const duration = probe.duration ?? 0;
    if (duration > maxDurationSeconds()) {
      throw new TranscriptionFailure(`Die Aufnahme ist zu lang (${formatClock(duration)}; höchstens ${formatClock(maxDurationSeconds())}).`);
    }
    await update(t.id, { durationSeconds: duration || null });

    let result: ParsedTranscript | null = null;
    let meta: { origin: "ENDPOINT" | "LOCAL"; endpointId: string | null; endpointName: string | null; model: string };
    if (decision.way === "endpoint") {
      const r = await viaEndpoint(t, way, decision.endpoint.id, input, duration, work, ctl.signal, opts, log, notify);
      if (r === "fallback") {
        decision = { way: "local" };
      } else {
        result = r.result;
        meta = { origin: "ENDPOINT", endpointId: r.endpointId, endpointName: r.endpointName, model: r.model };
      }
    }
    if (decision.way === "local") {
      result = await viaLocal(t.id, way, input, duration, work, ctl.signal, log);
      meta = { origin: "LOCAL", endpointId: null, endpointName: null, model: WHISPER_MODELS[way.local.model].name };
    }
    if (!result) throw new TranscriptionFailure("Kein Transkript entstanden.");
    if (result.segments.length === 0) result = { ...result, segments: [], text: "" };

    const saved = await update(t.id, {
      state: "DONE",
      text: transcriptText(result.segments),
      segments: result.segments as unknown as Prisma.InputJsonValue,
      language: result.language,
      origin: meta!.origin,
      endpointId: meta!.endpointId,
      endpointName: meta!.endpointName,
      model: meta!.model,
      durationSeconds: duration || result.duration,
      progress: 100,
      error: result.segments.length === 0 ? "Keine Sprache erkannt." : null,
      finishedAt: new Date(),
    });
    if (!saved) return "canceled";
    await notify("DONE");
    log(`${file.id} v${t.version}: ${result.segments.length} Abschnitte (${meta!.origin})`);
    // Nur die aktuelle Version speist Suche und Kurzfassung.
    const current = await prisma.fileEntry.findUnique({ where: { id: file.id }, select: { version: true, projectId: true, topicId: true } });
    if (current?.version === t.version) {
      await requestIndex("FILE", file.id);
      if (endpointFor(await effectiveLlm(current), "summaries")) await requestSummary("FILE", file.id).catch(() => undefined);
    }
    return "done";
  } catch (err) {
    if (err instanceof JobDeferredError) {
      throw err;
    }
    if (canceled || err instanceof Canceled) return "canceled";
    if (opts.signal?.aborted) {
      // Worker fährt herunter: zurück in die Warteschlange, nach dem Neustart weiter.
      await update(t.id, { state: "QUEUED", progress: null });
      throw new JobDeferredError(new Date(Date.now() + 5000), "Worker beendet — Transkription wird fortgesetzt");
    }
    const message =
      err instanceof TranscriptionFailure
        ? err.message
        : err instanceof ToolError
          ? err.kind === "timeout"
            ? "Zeitlimit überschritten — die Transkription hat zu lange gedauert."
            : err.kind === "missing"
              ? `Programm fehlt auf dem Server: ${err.message}`
              : `Umwandlung fehlgeschlagen: ${err.message}`
          : err instanceof LlmError
            ? err.message
            : `Unerwarteter Fehler: ${err instanceof Error ? err.message : String(err)}`;
    log(`${file.id} v${t.version}: ${message}`);
    await update(t.id, { state: "FAILED", error: message.slice(0, 1000), finishedAt: new Date(), progress: null });
    await notify("FAILED");
    return "failed";
  } finally {
    clearInterval(poll);
    if (heartbeat) clearInterval(heartbeat);
    opts.signal?.removeEventListener("abort", onStop);
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Weg A. Liefert "fallback", wenn der Endpunkt ausfällt und der Server übernehmen darf. */
async function viaEndpoint(
  t: Transcript,
  way: PlaceWay,
  endpointId: string,
  input: string,
  duration: number,
  work: string,
  signal: AbortSignal,
  opts: RunOptions,
  log: (m: string) => void,
  notify: (state: string) => Promise<unknown>,
): Promise<{ result: ParsedTranscript; endpointId: string; endpointName: string; model: string } | "fallback"> {
  const ep = await prisma.llmEndpoint.findUnique({ where: { id: endpointId } });
  if (!ep) throw new TranscriptionFailure("Der KI-Endpunkt gibt es nicht mehr.");
  const maxBytes = ep.transcriptionMaxMb * 1024 * 1024;
  const plan = planChunks(duration, chunkSecondsFor(maxBytes));
  const model = ep.transcriptionModel || ep.model;
  let apiKey: string | null = null;
  try {
    apiKey = ep.apiKeyEnc ? openSecret(ep.apiKeyEnc, SECRET_PURPOSE) : null;
  } catch {
    throw new TranscriptionFailure("Der API-Schlüssel des KI-Endpunkts lässt sich nicht entschlüsseln (Administration).");
  }
  const language = way.local.language === "auto" ? null : way.local.language;
  const parts: Array<{ offset: number; result: ParsedTranscript }> = [];
  const canFallback = way.mode === "ENDPOINT_THEN_LOCAL" && way.local.ready;
  for (const c of plan) {
    const wav = path.join(work, `teil-${c.index}.wav`);
    await runTool(toolBin("ffmpeg"), ffmpegArgs({ input, output: wav, start: c.start, duration: c.duration, threads: transcriptionThreads(), maxBytes }), {
      timeoutMs: ffmpegTimeoutMs(c.duration),
      signal,
    });
    const audio = await readFile(wav);
    // Ort erneut prüfen, unmittelbar vor dem Senden: Die Aufnahme geht nur an
    // den Endpunkt, der JETZT am Ort der Datei wirkt (Datenschutz-Zusage).
    const file = await prisma.fileEntry.findUnique({ where: { id: t.fileId }, select: { projectId: true, topicId: true } });
    if (!file) throw new Canceled();
    const now = endpointFor(await effectiveLlm(file), "transcribe");
    if (!now || now.id !== ep.id) throw new TranscriptionFailure("Die KI-Einstellung des Ortes hat sich geändert — bitte neu anstoßen.");
    if (!tryAcquire(ep.id, ep.maxConcurrent)) throw new JobDeferredError(new Date(Date.now() + 20_000), "LLM-Endpunkt ausgelastet");
    try {
      const r = await transcribeViaEndpoint(
        { baseUrl: ep.baseUrl, model, apiKey, timeoutMs: Math.max(ep.timeoutSeconds * 1000, 120_000) },
        audio,
        { language, duration: c.duration, signal, fileName: `teil-${c.index}.wav` },
        { fetch: opts.fetch },
      );
      await recordUsage(ep.id, "transcribe", { inputTokens: 0, outputTokens: Math.ceil(r.text.length / 4), estimated: true });
      await markEndpointOk(ep.id);
      parts.push({ offset: c.start, result: r });
    } catch (err) {
      const e = err instanceof LlmError ? err : null;
      if (e?.kind === "aborted" || signal.aborted) throw err;
      if (e) await recordUsage(ep.id, "transcribe", null);
      if (e?.endpointLevel) {
        const next = await markEndpointFailure(ep.id, e);
        if (canFallback) {
          log(`Endpunkt nicht verfügbar (${e.kind}) — Transkription auf diesem Server`);
          return "fallback";
        }
        await update(t.id, { state: "WAITING", progress: null, error: null });
        await notify("WAITING");
        throw new JobDeferredError(new Date(next.getTime() + Math.floor(Math.random() * 15_000)), `${DEFER_REASON_UNAVAILABLE} (${e.kind})`);
      }
      throw err;
    } finally {
      release(ep.id);
    }
    await rm(wav, { force: true });
    await update(t.id, { progress: Math.round(((c.index + 1) / plan.length) * 100) });
  }
  return { result: mergeChunkResults(parts), endpointId: ep.id, endpointName: ep.name, model };
}

/** Weg B: whisper.cpp auf diesem Server. */
async function viaLocal(transcriptId: string, way: PlaceWay, input: string, duration: number, work: string, signal: AbortSignal, log: (m: string) => void): Promise<ParsedTranscript> {
  const threads = transcriptionThreads();
  const wav = path.join(work, "ton.wav");
  await update(transcriptId, { progress: 0 });
  // Dauer unbekannt (z. B. Browser-Aufnahmen als WebM ohne Längenangabe):
  // nicht nach 60 s abschneiden, sondern mit einer großzügigen Annahme rechnen.
  const assumed = duration > 0 ? duration : Math.min(maxDurationSeconds(), UNKNOWN_DURATION_SECONDS);
  await runTool(toolBin("ffmpeg"), ffmpegArgs({ input, output: wav, threads, maxBytes: Math.ceil((assumed + 60) * 32_000 + 1024 * 1024) }), {
    timeoutMs: ffmpegTimeoutMs(assumed),
    signal,
  });
  const outBase = path.join(work, "ergebnis");
  let last = 0;
  await runTool(toolBin("whisper"), whisperArgs({ model: modelPath(way.local.model), input: wav, outBase, threads, language: way.local.language }), {
    timeoutMs: localTimeoutMs(assumed),
    signal,
    onStderrLine: (line) => {
      const p = parseWhisperProgress(line);
      // Nur in Schritten speichern (nicht jede Zeile in die Datenbank).
      if (p !== null && p >= last + 5) {
        last = p;
        void update(transcriptId, { progress: Math.min(99, p) }).catch(() => undefined);
      }
    },
  });
  const raw = await readFile(`${outBase}.json`, "utf8").catch(() => null);
  const parsed = raw ? parseWhisperCppJson(raw) : null;
  if (!parsed) throw new TranscriptionFailure("whisper.cpp hat kein lesbares Ergebnis geliefert.");
  log(`lokal: ${parsed.segments.length} Abschnitte, Sprache ${parsed.language ?? "?"}`);
  return parsed;
}
