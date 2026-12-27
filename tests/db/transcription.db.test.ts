/**
 * Transkription gegen die Testdatenbank mit Schein-Programmen
 * (scripts/media-fake/: ffprobe, ffmpeg, whisper-cli) und dem
 * Schein-Endpunkt (scripts/llm-fake.mjs):
 *  - Server-Weg: Erfolg, Fortschritt, Zeitlimit, Abbruch, Fehler des Programms
 *  - Endpunkt-Weg: verbose_json, Rückfall auf json, nicht erreichbar →
 *    wartet bzw. Server übernimmt; Datenschutz (nur der Endpunkt des Ortes)
 *  - Rechte (VIEWER liest, EDITOR stößt an), Archiv (Regel 7), Rate-Limit
 *  - neue Dateiversion (veraltet, Automatik), Indexierung mit Zeitmarken,
 *    „Als Notiz übernehmen“, MCP-Hilfen
 *  - eigene Bahn: Während einer langen Transkription laufen andere Jobs.
 */
import { createHash } from "node:crypto";
import path from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createFile, replaceFile } from "@/lib/content/files";
import { AccessDeniedError, ArchivedProjectError, ValidationError } from "@/lib/errors";
import { enqueue, JobDeferredError } from "@/lib/jobs/queue";
import { createEndpoint, type EndpointInput } from "@/lib/llm/endpoints";
import { setPlaceLlm } from "@/lib/llm/placement";
import { prisma } from "@/lib/prisma";
import { setProjectArchived } from "@/lib/projects/archive";
import { resetRateLimits } from "@/lib/rate-limit";
import { runIndexJob } from "@/lib/rag/indexing";
import { searchHits as search } from "./search-hits";
import { downloadModel } from "@/lib/transcription/models";
import { runTranscriptionJob } from "@/lib/transcription/run";
import { cancelTranscription, getTranscriptView, OPEN_STATES, requestTranscription, transcribedFileIds, transcriptToNote } from "@/lib/transcription/service";
import { localStatus, setLocalSettings } from "@/lib/transcription/settings";
import { resetToolAvailability } from "@/lib/transcription/availability";
import { runTool, ToolError } from "@/lib/transcription/tools";
import { startWorker } from "@/worker/runner";
import { transcriptionLaneHandlers } from "@/worker/handlers/transcription";

import { FAKE_MODEL, startLlmFake } from "../../scripts/llm-fake.mjs";
import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Ausgänge der Probestarts von whisper-cli. */
const probeKinds: string[] = [];

// Echte Kindprozesse; nur ein absichtlich verzögerter Probestart bekommt ein
// kurzes Zeitlimit, damit der Test nicht die echten 10 s abwartet.
vi.mock("@/lib/transcription/tools", async (original) => {
  const real = await original<typeof import("@/lib/transcription/tools")>();
  const run: typeof real.runTool = async (bin, args, opts) => {
    if (!args.includes("--help") || !process.env.TRANSCRIBE_TEST_PROBE_DELAY_MS) return real.runTool(bin, args, opts);
    return real.runTool(bin, args, { ...opts, timeoutMs: 300 }).catch((err: unknown) => {
      if (err instanceof real.ToolError) probeKinds.push(err.kind);
      throw err;
    });
  };
  return { ...real, runTool: run };
});

const FAKES = path.resolve("scripts", "media-fake");

function fakeVector(text: string): number[] {
  const v = new Array<number>(384).fill(0);
  for (const w of text.toLowerCase().replace(/^(query|passage): /, "").match(/[\p{L}\p{N}]+/gu) ?? []) {
    let h = 7;
    for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    v[h % 384] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
const fakeEmbed = async (texts: string[]) => texts.map(fakeVector);

/** Kurze, selbst erzeugte WAV-Datei (Sinuston, 16 kHz mono). */
function tone(seconds: number): Buffer {
  const n = Math.floor(seconds * 16000);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0, "latin1");
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8, "latin1");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "latin1");
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / 16000) * 8000), 44 + i * 2);
  return buf;
}

let fake: Awaited<ReturnType<typeof startLlmFake>>;
const ENV_KEYS = ["FFMPEG_BIN", "FFPROBE_BIN", "WHISPER_CPP_BIN", "TRANSCRIBE_TEST_WHISPER_DELAY_MS", "TRANSCRIBE_TEST_WHISPER_FAIL", "TRANSCRIBE_TEST_PROBE_DELAY_MS", "TRANSCRIPTION_MODEL_TEST_ORIGIN", "TRANSCRIPTION_MODEL_TEST_SHA256", "TRANSCRIPTION_MODEL_TEST_BYTES", "TRANSCRIPTION_MIN_TIMEOUT_SECONDS", "TRANSCRIPTION_TIMEOUT_FACTOR", "TRANSCRIPTION_QUEUE_MAX"] as const;
const saved: Record<string, string | undefined> = {};

function endpointInput(mode: string, extra: Partial<EndpointInput> = {}): EndpointInput {
  return {
    name: `Whisper ${mode} ${Math.random().toString(36).slice(2, 8)}`,
    provider: "OPENAI_COMPATIBLE",
    baseUrl: `${fake.url}/${mode}/v1`,
    model: "chat-model",
    location: "LOCAL",
    contextChars: 24000,
    maxOutputTokens: 512,
    timeoutSeconds: 5,
    maxConcurrent: 2,
    enabled: true,
    selectable: true,
    supportsTranscription: true,
    transcriptionModel: "whisper-fake",
    transcriptionMaxMb: 24,
    ...extra,
  };
}

describe.skipIf(!hasTestDb)("Transkription mit Datenbank", () => {
  let admin: Awaited<ReturnType<typeof makeUser>>;

  beforeAll(async () => {
    fake = await startLlmFake();
    for (const k of ENV_KEYS) saved[k] = process.env[k];
    process.env.FFMPEG_BIN = path.join(FAKES, "ffmpeg.mjs");
    process.env.FFPROBE_BIN = path.join(FAKES, "ffprobe.mjs");
    process.env.WHISPER_CPP_BIN = path.join(FAKES, "whisper.mjs");
    process.env.TRANSCRIBE_TEST_WHISPER_DELAY_MS = "100";
    process.env.TRANSCRIPTION_MODEL_TEST_ORIGIN = fake.url;
    process.env.TRANSCRIPTION_MODEL_TEST_SHA256 = createHash("sha256").update(FAKE_MODEL).digest("hex");
    process.env.TRANSCRIPTION_MODEL_TEST_BYTES = String(FAKE_MODEL.length);
    resetToolAvailability();
    admin = await makeUser("ADMIN");
    // Reste abgebrochener und früherer Läufe.
    await clearOpen();
    // Modell über den Schein-Modellspeicher laden (prüft Größe und Prüfsumme).
    await downloadModel("base");
    await setLocalSettings(admin.actor, { enabled: true, model: "base", language: "de" });
  });
  afterAll(async () => {
    await fake.close();
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    await prisma.instanceSetting.deleteMany({ where: { key: { startsWith: "transcription." } } });
  });
  beforeEach(async () => {
    await prisma.job.deleteMany({ where: { type: "transcription.run" } });
    resetRateLimits();
    delete process.env.TRANSCRIBE_TEST_WHISPER_FAIL;
    delete process.env.TRANSCRIBE_TEST_PROBE_DELAY_MS;
    probeKinds.length = 0;
    resetToolAvailability();
    delete process.env.TRANSCRIPTION_MIN_TIMEOUT_SECONDS;
    delete process.env.TRANSCRIPTION_TIMEOUT_FACTOR;
    delete process.env.TRANSCRIPTION_QUEUE_MAX;
    process.env.TRANSCRIBE_TEST_WHISPER_DELAY_MS = "100";
  });
  afterEach(clearOpen);

  /**
   * Die Warteschlange zählt alle offenen Transkripte der Instanz. Bliebe hier
   * etwas offen, hieße es nach genügend Läufen „Warteschlange voll“.
   * Datenbanktests laufen einzeln, es trifft also keine andere Testdatei.
   */
  async function clearOpen() {
    await prisma.job.deleteMany({ where: { type: "transcription.run" } });
    await prisma.transcript.deleteMany({ where: { state: { in: [...OPEN_STATES] } } });
  }

  async function setup() {
    const owner = await makeUser();
    const project = await makeProject(owner.user.id, ["t1"]);
    const file = await createFile(owner.actor, { projectId: project.id, topicId: null, name: `aufnahme-${Math.random().toString(36).slice(2, 6)}.wav`, content: tone(1) });
    return { owner, project, file };
  }

  async function runQueued(fileId: string, opts: Parameters<typeof runTranscriptionJob>[1] = {}) {
    const t = await prisma.transcript.findFirstOrThrow({ where: { fileId }, orderBy: { version: "desc" } });
    return runTranscriptionJob({ transcriptId: t.id }, opts);
  }

  it("Schalter und Formular speichern getrennt (nur Admin, mit Audit)", async () => {
    const user = await makeUser("USER");
    await expect(setLocalSettings(user.actor, { enabled: false })).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await setLocalSettings(admin.actor, { enabled: false })).toEqual({ enabled: false, model: "base", language: "de" });
    expect(await setLocalSettings(admin.actor, { model: "tiny", language: "en" })).toEqual({ enabled: false, model: "tiny", language: "en" });
    const last = await prisma.auditLog.findFirst({ where: { action: "settings.transcription" }, orderBy: { createdAt: "desc" } });
    expect(last?.details).toEqual({ enabled: false, model: "tiny", language: "en" });
    expect(await setLocalSettings(admin.actor, { enabled: true, model: "base", language: "de" })).toEqual({ enabled: true, model: "base", language: "de" });
  });

  it("Server bereit (Schein-Programme, geprüftes Modell)", async () => {
    const s = await localStatus();
    expect(s).toMatchObject({ enabled: true, ffmpeg: true, whisper: true, modelReady: true, ready: true });
  });

  it("Server-Weg: Erfolg, Index mit Zeitmarken, Kennzeichen in der Liste", async () => {
    const { owner, file } = await setup();
    const r = await requestTranscription(owner.actor, file.id);
    expect(r).toMatchObject({ state: "QUEUED", way: "local", already: false });
    expect((await requestTranscription(owner.actor, file.id)).already).toBe(true);
    expect(await runQueued(file.id)).toBe("done");
    const v = await getTranscriptView(owner.actor, file.id);
    expect(v.transcript).toMatchObject({ state: "DONE", origin: "LOCAL", model: "base", progress: 100, language: "de" });
    expect(v.transcript?.segments[0]).toEqual({ start: 0, end: 3.2, text: "Willkommen zur lokalen Testaufnahme über den Leuchtturm." });
    expect((await transcribedFileIds([{ id: file.id, version: 1 }])).has(file.id)).toBe(true);

    expect(await runIndexJob("FILE", file.id, { embed: fakeEmbed })).toMatchObject({ result: "indexed" });
    const hits = await search(owner.actor, { query: "Sonnenblumen" }, { embedQuery: async (q) => fakeVector(q), minSimilarity: 0 });
    const hit = hits.find((h) => h.sourceId === file.id);
    expect(hit?.position.time).toBe(0);
    expect(hit?.href).toMatch(/#t=0$/);
    const audit = await prisma.auditLog.findFirst({ where: { action: "transcription.request", entityId: file.id } });
    expect(audit).not.toBeNull();
  });

  it("ausgelasteter Rechner: Zeitlimit beim Probestart lässt den Auftrag nicht scheitern (#142)", async () => {
    const { owner, file } = await setup();
    await requestTranscription(owner.actor, file.id);
    // Die Last kommt zwischen Anstoßen und Lauf; der Worker hat noch nichts gemerkt.
    resetToolAvailability();
    process.env.TRANSCRIBE_TEST_PROBE_DELAY_MS = "20000";
    expect(await runQueued(file.id)).toBe("done");
    expect(probeKinds).toContain("timeout");
  });

  it("hängendes Programm: das Zeitlimit des Laufs beendet den Auftrag endgültig, ohne Wiederholung", async () => {
    const { owner, file } = await setup();
    await requestTranscription(owner.actor, file.id);
    resetToolAvailability();
    process.env.TRANSCRIBE_TEST_PROBE_DELAY_MS = "20000";
    process.env.TRANSCRIBE_TEST_WHISPER_DELAY_MS = "20000";
    process.env.TRANSCRIPTION_MIN_TIMEOUT_SECONDS = "1";
    process.env.TRANSCRIPTION_TIMEOUT_FACTOR = "0.1";
    // Der Lauf wirft nicht: Für die Warteschlange ist der Job damit erledigt.
    expect(await runQueued(file.id)).toBe("failed");
    expect(await prisma.transcript.findFirst({ where: { fileId: file.id } })).toMatchObject({ state: "FAILED", error: expect.stringMatching(/Zeitlimit/) });
    expect(await runQueued(file.id)).toBe("failed");
  });

  it("Grenze der Warteschlange: volle ablehnen, schon Eingereihtes bleibt, danach ist wieder Platz", async () => {
    const { owner, project, file } = await setup();
    const more = async (name: string) => (await createFile(owner.actor, { projectId: project.id, name, content: tone(1) })).id;
    const second = await more("zweite.wav");
    const third = await more("dritte.wav");
    process.env.TRANSCRIPTION_QUEUE_MAX = "2";
    await requestTranscription(owner.actor, file.id);
    await requestTranscription(owner.actor, second);
    await expect(requestTranscription(owner.actor, third)).rejects.toThrow(/Warteschlange der Transkription ist voll/);
    expect(await prisma.transcript.count({ where: { fileId: third } })).toBe(0);
    expect(await prisma.job.count({ where: { type: "transcription.run" } })).toBe(2);
    // Ein schon eingereihter Auftrag ist kein neuer.
    expect((await requestTranscription(owner.actor, file.id)).already).toBe(true);
    // Die Automatik lehnt ebenso ab, das Hochladen gelingt trotzdem.
    await setPlaceLlm(owner.actor, { projectId: project.id }, { mode: "none", answers: false, summaries: false, transcriptionMode: "LOCAL_ONLY", autoTranscribe: true });
    const fourth = await more("vierte.wav");
    expect(await prisma.transcript.count({ where: { fileId: fourth } })).toBe(0);
    // Erledigtes macht Platz.
    expect(await runQueued(file.id)).toBe("done");
    expect((await requestTranscription(owner.actor, third)).already).toBe(false);
  });

  it("Server-Weg: Programmfehler, Zeitlimit, Abbruch", async () => {
    const a = await setup();
    await requestTranscription(a.owner.actor, a.file.id);
    process.env.TRANSCRIBE_TEST_WHISPER_FAIL = "1";
    expect(await runQueued(a.file.id)).toBe("failed");
    expect((await getTranscriptView(a.owner.actor, a.file.id)).transcript?.error).toMatch(/Umwandlung fehlgeschlagen/);
    delete process.env.TRANSCRIBE_TEST_WHISPER_FAIL;

    const b = await setup();
    await requestTranscription(b.owner.actor, b.file.id);
    process.env.TRANSCRIBE_TEST_WHISPER_DELAY_MS = "5000";
    process.env.TRANSCRIPTION_MIN_TIMEOUT_SECONDS = "1";
    process.env.TRANSCRIPTION_TIMEOUT_FACTOR = "0.1";
    const t0 = Date.now();
    expect(await runQueued(b.file.id)).toBe("failed");
    expect(Date.now() - t0).toBeLessThan(4500);
    expect((await getTranscriptView(b.owner.actor, b.file.id)).transcript?.error).toMatch(/Zeitlimit/);
    delete process.env.TRANSCRIPTION_MIN_TIMEOUT_SECONDS;
    delete process.env.TRANSCRIPTION_TIMEOUT_FACTOR;

    const c = await setup();
    await requestTranscription(c.owner.actor, c.file.id);
    const running = runQueued(c.file.id, { pollMs: 100 });
    // Der Schein-Whisper braucht 5 s; bis dahin muss der Lauf RUNNING melden.
    await expect.poll(async () => (await getTranscriptView(c.owner.actor, c.file.id)).transcript?.state, { timeout: 4000, interval: 50 }).toBe("RUNNING");
    expect(await cancelTranscription(c.owner.actor, c.file.id)).toBe(true);
    const t1 = Date.now();
    expect(await running).toBe("canceled");
    expect(Date.now() - t1).toBeLessThan(2500);
    expect((await getTranscriptView(c.owner.actor, c.file.id)).transcript?.state).toBe("CANCELED");
  });

  it("Kindprozess: Zeitlimit wird hart beendet", async () => {
    process.env.TRANSCRIBE_TEST_WHISPER_DELAY_MS = "5000";
    await expect(runTool(path.join(FAKES, "whisper.mjs"), ["-m", "x", "-f", __filename, "-of", "y", "-oj"], { timeoutMs: 300 })).rejects.toSatisfy(
      (e: unknown) => e instanceof ToolError && e.kind === "timeout",
    );
  });

  it("Endpunkt-Weg: verbose_json, Zeitmarken, nur an den Endpunkt des Ortes", async () => {
    const { owner, project, file } = await setup();
    const { id } = await createEndpoint(admin.actor, endpointInput("ok"));
    await setPlaceLlm(owner.actor, { projectId: project.id }, { mode: id, answers: false, summaries: false, transcribe: true, transcriptionMode: "ENDPOINT_THEN_LOCAL", autoTranscribe: false });
    fake.log.length = 0;
    expect((await requestTranscription(owner.actor, file.id)).way).toBe("endpoint");
    expect(await runQueued(file.id)).toBe("done");
    const t = (await getTranscriptView(owner.actor, file.id)).transcript!;
    expect(t).toMatchObject({ origin: "ENDPOINT", model: "whisper-fake" });
    expect(t.segments.map((s) => s.text).join(" ")).toContain("Wasserkocher");
    const calls = fake.log.filter((l) => l.op === "audio/transcriptions");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ mode: "ok", format: "verbose_json", model: "whisper-fake", language: "de" });
    expect(calls[0].fileBytes).toBeGreaterThan(44);
    const usage = await prisma.llmUsage.findFirst({ where: { endpointId: id, feature: "transcribe" } });
    expect(usage?.requests).toBe(1);
  });

  it("Endpunkt ohne verbose_json: Rückfall auf json (ein Abschnitt)", async () => {
    const { owner, project, file } = await setup();
    const { id } = await createEndpoint(admin.actor, endpointInput("plain"));
    await setPlaceLlm(owner.actor, { projectId: project.id }, { mode: id, answers: false, summaries: false, transcribe: true, transcriptionMode: "ENDPOINT_ONLY", autoTranscribe: false });
    await requestTranscription(owner.actor, file.id);
    expect(await runQueued(file.id)).toBe("done");
    const t = (await getTranscriptView(owner.actor, file.id)).transcript!;
    expect(t.segments).toHaveLength(1);
    expect(t.segments[0].start).toBe(0);
  });

  it("Endpunkt nicht erreichbar: wartet (nur Endpunkt) bzw. Server übernimmt", async () => {
    const a = await setup();
    const { id } = await createEndpoint(admin.actor, endpointInput("ok", { baseUrl: "http://127.0.0.1:1/v1" }));
    await setPlaceLlm(a.owner.actor, { projectId: a.project.id }, { mode: id, answers: false, summaries: false, transcribe: true, transcriptionMode: "ENDPOINT_ONLY", autoTranscribe: false });
    await requestTranscription(a.owner.actor, a.file.id);
    await expect(runQueued(a.file.id)).rejects.toBeInstanceOf(JobDeferredError);
    expect((await getTranscriptView(a.owner.actor, a.file.id)).transcript?.state).toBe("WAITING");
    // Jetzt gilt der Endpunkt als nicht erreichbar (Backoff): der nächste Lauf wartet, ohne ihn zu fragen.
    await expect(runQueued(a.file.id)).rejects.toBeInstanceOf(JobDeferredError);

    const b = await setup();
    await setPlaceLlm(b.owner.actor, { projectId: b.project.id }, { mode: id, answers: false, summaries: false, transcribe: true, transcriptionMode: "ENDPOINT_THEN_LOCAL", autoTranscribe: false });
    await requestTranscription(b.owner.actor, b.file.id);
    expect(await runQueued(b.file.id)).toBe("done");
    expect((await getTranscriptView(b.owner.actor, b.file.id)).transcript?.origin).toBe("LOCAL");
  });

  it("Rechte: VIEWER liest, stößt nicht an; Fremde sehen nichts; Rate-Limit", async () => {
    const { owner, project, file } = await setup();
    const viewer = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    const stranger = await makeUser();
    await requestTranscription(owner.actor, file.id);
    await runQueued(file.id);
    const v = await getTranscriptView(viewer.actor, file.id);
    expect(v.transcript?.state).toBe("DONE");
    expect(v.canEdit).toBe(false);
    await expect(requestTranscription(viewer.actor, file.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(cancelTranscription(viewer.actor, file.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(transcriptToNote(viewer.actor, file.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(getTranscriptView(stranger.actor, file.id)).rejects.toThrow();
    // Kein Audio → klare Meldung.
    const txt = await createFile(owner.actor, { projectId: project.id, name: "notiz.txt", content: Buffer.from("Hallo") });
    await expect(requestTranscription(owner.actor, txt.id)).rejects.toBeInstanceOf(ValidationError);
    // Rate-Limit je Nutzer.
    let limited = false;
    for (let i = 0; i < 25 && !limited; i++) {
      await requestTranscription(owner.actor, file.id).catch((e: { status?: number }) => {
        if (e.status === 429) limited = true;
      });
    }
    expect(limited).toBe(true);
  });

  it("Archiv (Regel 7): anstoßen gesperrt, eingereihter Job ruht", async () => {
    const { owner, project, file } = await setup();
    await requestTranscription(owner.actor, file.id);
    await setProjectArchived(owner.actor, project.id, true);
    await expect(requestTranscription(owner.actor, file.id)).rejects.toBeInstanceOf(ArchivedProjectError);
    expect(await runQueued(file.id)).toBe("archived");
    await setProjectArchived(owner.actor, project.id, false);
  });

  it("neue Version: altes Transkript bleibt (veraltet), Automatik stößt neues an", async () => {
    const { owner, project, file } = await setup();
    await requestTranscription(owner.actor, file.id);
    await runQueued(file.id);
    await setPlaceLlm(owner.actor, { projectId: project.id }, { mode: "none", answers: false, summaries: false, transcriptionMode: "LOCAL_ONLY", autoTranscribe: true });
    await replaceFile(owner.actor, file.id, { content: tone(2) });
    const v = await getTranscriptView(owner.actor, file.id);
    expect(v.transcript?.state).toBe("QUEUED");
    expect(v.transcript?.version).toBe(2);
    expect(v.stale?.version).toBe(1);
    const old = await getTranscriptView(owner.actor, file.id, 1);
    expect(old.transcript?.state).toBe("DONE");
    // Automatik auch beim Hochladen.
    const neu = await createFile(owner.actor, { projectId: project.id, name: "zweite.mp3", content: tone(1) });
    expect((await getTranscriptView(owner.actor, neu.id)).transcript?.state).toBe("QUEUED");
  });

  it("Als Notiz übernehmen: Notiz am Ort der Datei mit Zeitmarken und Verweis", async () => {
    const { owner, project, file } = await setup();
    await expect(transcriptToNote(owner.actor, file.id)).rejects.toBeInstanceOf(ValidationError);
    await requestTranscription(owner.actor, file.id);
    await runQueued(file.id);
    const r = await transcriptToNote(owner.actor, file.id);
    const note = await prisma.note.findUniqueOrThrow({ where: { id: r.noteId } });
    expect(note).toMatchObject({ projectId: project.id, topicId: null, title: `Transkript: ${file.name}` });
    expect(note.content).toContain(`(/verweis/datei/${file.id})`);
    expect(note.content).toContain("**[0:00]** Willkommen zur lokalen Testaufnahme");
    const ref = await prisma.noteReference.findFirst({ where: { noteId: note.id, targetId: file.id } });
    expect(ref).not.toBeNull();
  });

  it("eigene Bahn: andere Jobs laufen während einer langen Transkription", async () => {
    const { owner, file } = await setup();
    process.env.TRANSCRIBE_TEST_WHISPER_DELAY_MS = "4000";
    await requestTranscription(owner.actor, file.id);
    const lane = startWorker({ handlers: transcriptionLaneHandlers, concurrency: 1, pollMs: 100, listen: false, log: () => undefined });
    const main = startWorker({ handlers: { "system.noop": async () => undefined }, concurrency: 1, pollMs: 100, listen: false, log: () => undefined });
    try {
      // Warten, bis die Transkription läuft.
      for (let i = 0; i < 50 && (await getTranscriptView(owner.actor, file.id)).transcript?.state !== "RUNNING"; i++) await new Promise((r) => setTimeout(r, 100));
      const noop = await enqueue("system.noop", { note: "nebenher" });
      let done = false;
      for (let i = 0; i < 30 && !done; i++) {
        await new Promise((r) => setTimeout(r, 100));
        done = (await prisma.job.findUniqueOrThrow({ where: { id: noop.id } })).status === "DONE";
      }
      expect(done).toBe(true);
      expect((await getTranscriptView(owner.actor, file.id)).transcript?.state).toBe("RUNNING");
    } finally {
      await Promise.all([lane.stop(), main.stop()]);
    }
    // Beim Beenden geht der Auftrag zurück in die Warteschlange.
    expect((await getTranscriptView(owner.actor, file.id)).transcript?.state).toBe("QUEUED");
  });
});
