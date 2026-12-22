/**
 * Schnelleingang gegen die Testdatenbank (docs/komponenten/schnelleingang.md):
 *  - Eingang-Einstellung: nur Orte mit Schreibrecht, nur Web-Sitzung;
 *    Rechteverlust, Archiv, gelöschtes Topic → „nicht verfügbar“ (nie ein
 *    anderer Ort)
 *  - Schnelleingabe ohne Titel mit „Wofür“, Rückgängig nur für eigenes, frisches
 *  - Teilen direkt in den Eingang: Text → Notiz, Adresse → Link mit
 *    Titelwahl, Datei → Datei; Rückfall bei Fehler (Zwischenablage bleibt)
 *  - Sprachnotiz: Upload → vorhandene Transkription (Schein-Programme) →
 *    Folge-Job wartet, wird geweckt und legt die Notiz an
 */
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { captureNote, moveCaptures, undoCapture } from "@/lib/capture/service";
import { captureVoiceAvailable, getCaptureInbox, setCaptureInbox } from "@/lib/capture/settings";
import { directShareAllowed, shareToInbox } from "@/lib/capture/share";
import { runVoiceNoteJob, startVoiceNote, voiceTitle } from "@/lib/capture/voice";
import { voiceNoteKey } from "@/lib/capture/voice-wake";
import { createFile } from "@/lib/content/files";
import { updateNote } from "@/lib/content/notes";
import { findDates } from "@/lib/dates/parse";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { JobDeferredError } from "@/lib/jobs/queue";
import { createQuickNote, targetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";
import { deleteTopic } from "@/lib/projects/service";
import { setProjectArchived } from "@/lib/projects/archive";
import { resetRateLimits } from "@/lib/rate-limit";
import { shareToPlace } from "@/lib/share/service";
import { loadShare, stageShare } from "@/lib/share/staging";
import { downloadModel } from "@/lib/transcription/models";
import { runTranscriptionJob } from "@/lib/transcription/run";
import { setLocalSettings } from "@/lib/transcription/settings";
import { resetToolAvailability } from "@/lib/transcription/tools";

import { FAKE_MODEL, startLlmFake } from "../../scripts/llm-fake.mjs";
import { hasTestDb, makeProject, makeUser } from "./helpers";

const FAKES = path.resolve("scripts", "media-fake");
const B = "----eingangsgrenze";

function shareBody(fields: Record<string, string>, files: Array<{ name: string; type: string; data: Buffer }> = []): ReadableStream<Uint8Array> {
  const parts: Buffer[] = Object.entries(fields).map(([k, v]) => Buffer.from(`--${B}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  for (const f of files) {
    parts.push(Buffer.from(`--${B}\r\nContent-Disposition: form-data; name="dateien"; filename="${f.name}"\r\nContent-Type: ${f.type}\r\n\r\n`), f.data, Buffer.from("\r\n"));
  }
  parts.push(Buffer.from(`--${B}--\r\n`));
  const buf = Buffer.concat(parts);
  return new ReadableStream({
    start(c) {
      c.enqueue(new Uint8Array(buf));
      c.close();
    },
  });
}

/** Kurze WAV-Datei (der Schein-ffprobe liest die Dauer aus dem Kopf). */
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
  return buf;
}

async function setup() {
  const owner = await makeUser();
  const project = await makeProject(owner.user.id, ["braindump", "anderes"]);
  const braindump = project.topics.find((t) => t.slug === "braindump")!;
  const anderes = project.topics.find((t) => t.slug === "anderes")!;
  return { owner, project, braindump, anderes, inboxTarget: targetValue(project.id, braindump.id) };
}

const ENV_KEYS = ["FFMPEG_BIN", "FFPROBE_BIN", "WHISPER_CPP_BIN", "TRANSCRIBE_TEST_WHISPER_DELAY_MS", "TRANSCRIBE_TEST_WHISPER_FAIL", "TRANSCRIPTION_MODEL_TEST_ORIGIN", "TRANSCRIPTION_MODEL_TEST_SHA256", "TRANSCRIPTION_MODEL_TEST_BYTES"] as const;

describe.skipIf(!hasTestDb)("Schnelleingang mit Datenbank", () => {
  const saved: Record<string, string | undefined> = {};
  let fake: Awaited<ReturnType<typeof startLlmFake>>;
  let admin: Awaited<ReturnType<typeof makeUser>>;
  let prevDataDir: string | undefined;

  beforeAll(async () => {
    prevDataDir = process.env.DATA_DIR;
    process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "eingang-"));
    fake = await startLlmFake();
    for (const k of ENV_KEYS) saved[k] = process.env[k];
    process.env.FFMPEG_BIN = path.join(FAKES, "ffmpeg.mjs");
    process.env.FFPROBE_BIN = path.join(FAKES, "ffprobe.mjs");
    process.env.WHISPER_CPP_BIN = path.join(FAKES, "whisper.mjs");
    process.env.TRANSCRIBE_TEST_WHISPER_DELAY_MS = "50";
    process.env.TRANSCRIPTION_MODEL_TEST_ORIGIN = fake.url;
    process.env.TRANSCRIPTION_MODEL_TEST_SHA256 = createHash("sha256").update(FAKE_MODEL).digest("hex");
    process.env.TRANSCRIPTION_MODEL_TEST_BYTES = String(FAKE_MODEL.length);
    resetToolAvailability();
    admin = await makeUser("ADMIN");
  });
  afterAll(async () => {
    await fake.close();
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    process.env.DATA_DIR = prevDataDir;
    delete process.env.TRANSCRIPTION_QUEUE_MAX;
    await prisma.instanceSetting.deleteMany({ where: { key: { startsWith: "transcription." } } });
  });
  beforeEach(() => {
    resetRateLimits();
    delete process.env.TRANSCRIBE_TEST_WHISPER_FAIL;
    // Die Warteschlange zählt alle offenen Transkripte der Test-Datenbank, auch
    // Reste anderer Testdateien und früherer Läufe. Ohne hohe Grenze scheitern
    // die Sprachnotiz-Tests mit „Warteschlange voll“, obwohl hier nichts wartet.
    process.env.TRANSCRIPTION_QUEUE_MAX = "100000";
  });

  describe("Eingang-Einstellung", () => {
    it("ohne Einstellung kein Eingang; setzen nur mit Schreibrecht und nur in der Web-Sitzung", async () => {
      const { owner, project, braindump, inboxTarget } = await setup();
      expect(await getCaptureInbox(owner.actor)).toEqual({ state: "none" });

      const r = await setCaptureInbox(owner.actor, inboxTarget);
      expect(r).toMatchObject({ state: "ok", target: inboxTarget, projectId: project.id, topicId: braindump.id, label: `${project.name} › braindump` });

      // Fremder Ort ohne Recht: wie unbekannt.
      const stranger = await makeUser();
      await expect(setCaptureInbox(stranger.actor, inboxTarget)).rejects.toBeInstanceOf(ValidationError);
      // Topic eines anderen Projekts mit eigener Projekt-Id: kein Ort.
      const other = await makeProject(owner.user.id, ["x"]);
      await expect(setCaptureInbox(owner.actor, targetValue(project.id, other.topics[0].id))).rejects.toBeInstanceOf(ValidationError);
      // API-Key: keine persönlichen Einstellungen.
      const keyActor = { kind: "apiKey" as const, userId: owner.user.id, userRole: "USER" as const, apiKeyId: "k", scopes: [{ projectId: project.id, access: "WRITE" as const }] };
      await expect(setCaptureInbox(keyActor, "")).rejects.toBeInstanceOf(AccessDeniedError);

      expect(await setCaptureInbox(owner.actor, "")).toEqual({ state: "none" });
      expect(await getCaptureInbox(owner.actor)).toEqual({ state: "none" });
    });

    it("Rechteverlust: nur noch Leserecht bzw. kein Mitglied → nicht verfügbar, nie ein anderer Ort", async () => {
      const { owner, project, inboxTarget } = await setup();
      const member = await makeUser();
      await prisma.projectMember.create({ data: { projectId: project.id, userId: member.user.id, role: "EDITOR" } });
      expect((await setCaptureInbox(member.actor, inboxTarget)).state).toBe("ok");

      await prisma.projectMember.update({ where: { projectId_userId: { projectId: project.id, userId: member.user.id } }, data: { role: "VIEWER" } });
      const lost = await getCaptureInbox(member.actor);
      expect(lost.state).toBe("unavailable");

      await prisma.projectMember.delete({ where: { projectId_userId: { projectId: project.id, userId: member.user.id } } });
      expect((await getCaptureInbox(member.actor)).state).toBe("unavailable");
      void owner;
    });

    it("archiviertes Projekt und gelöschtes Topic → nicht verfügbar mit Grund", async () => {
      const { owner, project, braindump, inboxTarget } = await setup();
      await setCaptureInbox(owner.actor, inboxTarget);
      await setProjectArchived(owner.actor, project.id, true);
      const archived = await getCaptureInbox(owner.actor);
      expect(archived).toMatchObject({ state: "unavailable" });
      expect(archived.state === "unavailable" && archived.reason).toMatch(/archiviert/);
      await setProjectArchived(owner.actor, project.id, false);
      expect((await getCaptureInbox(owner.actor)).state).toBe("ok");

      await deleteTopic(owner.actor, braindump.id);
      // Kein stilles Zurückfallen auf das Projekt (falscher Ort).
      expect((await getCaptureInbox(owner.actor)).state).toBe("unavailable");
    });
  });

  describe("Schnelleingabe", () => {
    it("ohne Titel: Titel aus der ersten Zeile, „Wofür“ als erste Zeile der Notiz", async () => {
      const { owner, inboxTarget } = await setup();
      const c = captureNote("Idee: Fahrradkeller aufräumen\nmit Kindern", "Wochenende", "Schnellnotiz");
      const note = await createQuickNote(owner.actor, { target: inboxTarget, title: c.title, content: c.content });
      expect(note.title).toBe("Idee: Fahrradkeller aufräumen");
      expect(note.content.startsWith("Wofür: Wochenende\n\nIdee: Fahrradkeller aufräumen")).toBe(true);
      // Ohne „Wofür“ bleibt der Text unverändert.
      expect(captureNote("nur Text", "", "x")).toEqual({ title: "nur Text", content: "nur Text" });
    });

    it("Rückgängig: nur eigenes, frisches, unverändertes", async () => {
      const { owner, project, braindump, inboxTarget } = await setup();
      const a = await createQuickNote(owner.actor, { target: inboxTarget, content: "weg damit" });
      await undoCapture(owner.actor, { kind: "note", id: a.id });
      expect(await prisma.note.findUnique({ where: { id: a.id } })).toBeNull();

      const b = await createQuickNote(owner.actor, { target: inboxTarget, content: "bleibt" });
      const member = await makeUser();
      await prisma.projectMember.create({ data: { projectId: project.id, userId: member.user.id, role: "EDITOR" } });
      await expect(undoCapture(member.actor, { kind: "note", id: b.id })).rejects.toBeInstanceOf(NotFoundError);
      await updateNote(owner.actor, b.id, { content: "bleibt, bearbeitet", baseVersion: 1 });
      await expect(undoCapture(owner.actor, { kind: "note", id: b.id })).rejects.toBeInstanceOf(ValidationError);
      const c = await createQuickNote(owner.actor, { target: inboxTarget, content: "alt" });
      await expect(undoCapture(owner.actor, { kind: "note", id: c.id }, new Date(Date.now() + 31 * 60_000))).rejects.toBeInstanceOf(ValidationError);
      void braindump;
    });
  });

  describe("Teilen direkt in den Eingang", () => {
    it("nur vom Browser selbst ausgelöste Anfragen speichern ohne Bestätigung", () => {
      expect(directShareAllowed("none")).toBe(true);
      expect(directShareAllowed("same-origin")).toBe(true);
      expect(directShareAllowed("cross-site")).toBe(false);
      expect(directShareAllowed("same-site")).toBe(false);
      expect(directShareAllowed(null)).toBe(false);
    });

    it("Text → Notiz, Adresse → Link mit Titelwahl, Datei → Datei im Eingang; Zwischenablage danach leer", async () => {
      const { owner, braindump, inboxTarget } = await setup();
      const sess = { userId: owner.user.id, sessionId: "sitzung-eingang" };

      const t = await stageShare(sess, shareBody({ title: "", text: "Gedanke vom Handy\nzweite Zeile", url: "" }), B);
      const rt = await shareToInbox(owner.actor, sess, t!, inboxTarget);
      expect(rt.ok && rt.refs[0].kind).toBe("note");
      const note = await prisma.note.findUniqueOrThrow({ where: { id: rt.ok ? rt.refs[0].id : "" } });
      expect(note).toMatchObject({ topicId: braindump.id, title: "Gedanke vom Handy" });
      expect(await loadShare(sess, t!)).toBeNull();

      const u = await stageShare(sess, shareBody({ title: "Reddit", text: "https://www.reddit.com/r/Kochen/comments/1abc2de/sauerteig_tipps/?share_id=x", url: "" }), B);
      const ru = await shareToInbox(owner.actor, sess, u!, inboxTarget);
      expect(ru.ok && ru.refs[0].kind).toBe("link");
      const link = await prisma.bookmark.findUniqueOrThrow({ where: { id: ru.ok ? ru.refs[0].id : "" } });
      expect(link.topicId).toBe(braindump.id);
      expect(link.title).toContain("r/Kochen");

      const f = await stageShare(sess, shareBody({ title: "", text: "", url: "" }, [{ name: "foto.jpg", type: "image/jpeg", data: Buffer.from("JPEGDATEN") }]), B);
      const rf = await shareToInbox(owner.actor, sess, f!, inboxTarget);
      expect(rf.ok && rf.refs.map((r) => r.kind)).toEqual(["file"]);
      const file = await prisma.fileEntry.findUniqueOrThrow({ where: { id: rf.ok ? rf.refs[0].id : "" } });
      expect(file).toMatchObject({ topicId: braindump.id, name: "foto.jpg" });

      // „Woanders ablegen“: verschiebt über die Dienste.
      const other = (await prisma.topic.findFirstOrThrow({ where: { projectId: file.projectId, slug: "anderes" } })).id;
      await moveCaptures(owner.actor, rf.ok ? rf.refs : [], targetValue(file.projectId, other));
      expect((await prisma.fileEntry.findUniqueOrThrow({ where: { id: file.id } })).topicId).toBe(other);
    });

    it("Rückfall: Eingang ohne Recht → nichts gespeichert, Zwischenablage bleibt mit Meldung, Bestätigung geht danach", async () => {
      const { owner, project, anderes, inboxTarget } = await setup();
      const member = await makeUser();
      await prisma.projectMember.create({ data: { projectId: project.id, userId: member.user.id, role: "VIEWER" } });
      const sess = { userId: member.user.id, sessionId: "sitzung-rueckfall" };
      const id = await stageShare(sess, shareBody({ title: "", text: "darf nicht verloren gehen", url: "" }), B);
      const r = await shareToInbox(member.actor, sess, id!, inboxTarget);
      expect(r.ok).toBe(false);
      const meta = await loadShare(sess, id!);
      expect(meta?.directError).toBeTruthy();
      expect(await prisma.note.count({ where: { projectId: project.id, content: { contains: "darf nicht verloren gehen" } } })).toBe(0);

      // Danach mit Recht über die bisherige Seite übernehmen.
      await prisma.projectMember.update({ where: { projectId_userId: { projectId: project.id, userId: member.user.id } }, data: { role: "EDITOR" } });
      const done = await shareToPlace(member.actor, sess, id!, { target: targetValue(project.id, anderes.id) });
      expect(done.kind).toBe("place");
      void owner;
    });
  });

  describe("Sprachnotiz", () => {
    async function enableLocal(on: boolean) {
      if (on) await downloadModel("base");
      await setLocalSettings(admin.actor, { enabled: on, model: "base", language: "de" });
    }

    it("Knopf nur mit eingerichteter Transkription am Eingang", async () => {
      const { owner, inboxTarget } = await setup();
      const inbox = await setCaptureInbox(owner.actor, inboxTarget);
      await enableLocal(false);
      expect(await captureVoiceAvailable(inbox)).toBe(false);
      await enableLocal(true);
      expect(await captureVoiceAvailable(inbox)).toBe(true);
      expect(await captureVoiceAvailable({ state: "none" })).toBe(false);
    });

    it("Aufnahme → vorhandene Transkription → Folge-Job wartet, wird geweckt und legt die Notiz an", async () => {
      await enableLocal(true);
      const { owner, project, braindump } = await setup();
      const file = await createFile(owner.actor, { projectId: project.id, topicId: braindump.id, folder: "Sprachnotizen", name: "Sprachnotiz 2026-12-22 10-00-00.wav", content: tone(2) });
      await startVoiceNote(owner.actor, { fileId: file.id, wofuer: "Einkauf" });

      const job = await prisma.job.findFirstOrThrow({ where: { dedupeKey: voiceNoteKey(file.id, 1), status: "PENDING" } });
      expect(job.type).toBe("capture.voicenote");
      const payload = job.payload as { fileId: string; version: number; userId: string; wofuer: string; requestedAt: string };

      // Noch nicht fertig → zurückstellen (kein Versuch verbraucht).
      await expect(runVoiceNoteJob(payload)).rejects.toBeInstanceOf(JobDeferredError);
      await prisma.job.update({ where: { id: job.id }, data: { runAt: new Date(Date.now() + 3600_000) } });

      const t = await prisma.transcript.findFirstOrThrow({ where: { fileId: file.id } });
      expect(await runTranscriptionJob({ transcriptId: t.id })).toBe("done");
      // Der Lauf weckt den Folge-Job.
      expect((await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).runAt.getTime()).toBeLessThanOrEqual(Date.now());

      expect(await runVoiceNoteJob(payload)).toBe("created");
      const note = await prisma.note.findFirstOrThrow({ where: { projectId: project.id, topicId: braindump.id, createdById: owner.user.id }, orderBy: { createdAt: "desc" } });
      expect(note.title).toMatch(/^Willkommen zur lokalen Testaufnahme/);
      expect(note.content.startsWith("Wofür: Einkauf\n\n")).toBe(true);
      expect(note.content).toContain(`[Aufnahme](/verweis/datei/${file.id})`);
      // Der Dateiname mit Datum und Uhrzeit steht nicht im Text — sonst schlüge die Notiz einen Termin vor.
      expect(findDates(note.content, { reference: note.createdAt })).toEqual([]);
      // Die Aufnahme bleibt als Datei.
      expect(await prisma.fileEntry.findUnique({ where: { id: file.id } })).not.toBeNull();
    });

    it("gescheiterte Transkription → Notiz mit Hinweis; fremde Datei und keine Aufnahme abgelehnt", async () => {
      await enableLocal(true);
      const { owner, project, braindump } = await setup();
      const file = await createFile(owner.actor, { projectId: project.id, topicId: braindump.id, name: "kaputt.wav", content: tone(1) });
      await startVoiceNote(owner.actor, { fileId: file.id, wofuer: "" });
      process.env.TRANSCRIBE_TEST_WHISPER_FAIL = "1";
      const t = await prisma.transcript.findFirstOrThrow({ where: { fileId: file.id } });
      expect(await runTranscriptionJob({ transcriptId: t.id })).toBe("failed");
      const job = await prisma.job.findFirstOrThrow({ where: { dedupeKey: voiceNoteKey(file.id, 1) } });
      expect(await runVoiceNoteJob(job.payload as never)).toBe("created");
      const note = await prisma.note.findFirstOrThrow({ where: { projectId: project.id, topicId: braindump.id }, orderBy: { createdAt: "desc" } });
      expect(note.title).toMatch(/^Sprachnotiz /);
      expect(note.content).toContain("nicht in Text umwandeln");

      const member = await makeUser();
      await prisma.projectMember.create({ data: { projectId: project.id, userId: member.user.id, role: "EDITOR" } });
      await expect(startVoiceNote(member.actor, { fileId: file.id, wofuer: "" })).rejects.toBeInstanceOf(ValidationError);
      const text = await createFile(owner.actor, { projectId: project.id, topicId: braindump.id, name: "notiz.txt", content: Buffer.from("hallo") });
      await expect(startVoiceNote(owner.actor, { fileId: text.id, wofuer: "" })).rejects.toBeInstanceOf(ValidationError);
    });

    it("Titel aus den ersten Worten", () => {
      expect(voiceTitle("", "Sprachnotiz 1")).toBe("Sprachnotiz 1");
      expect(voiceTitle("Kurz und gut.", "x")).toBe("Kurz und gut.");
      const long = voiceTitle("Morgen früh unbedingt beim Bäcker anrufen wegen der Torte für den Geburtstag von Oma am Samstag", "x");
      expect(long.length).toBeLessThanOrEqual(61);
      expect(long.endsWith("…")).toBe(true);
    });
  });
});
