import { createHash } from "node:crypto";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { fileKind, guessMimeType, inlineContentType } from "@/lib/content/mime";
import { chunkTranscript } from "@/lib/rag/chunk";
import { formatPosition } from "@/lib/rag/search";
import { formatClock, paragraphsOf, timeFromHash, timeHash, transcriptNoteMarkdown, transcriptText } from "@/lib/transcription/format";
import { allowedModelHost, checkModelUrl, downloadModel, expectedOf, modelPath, WHISPER_MODELS } from "@/lib/transcription/models";
import {
  chunkSecondsFor,
  mergeChunkResults,
  parseFfprobe,
  parseTranscriptionResponse,
  parseWhisperCppJson,
  parseWhisperProgress,
  planChunks,
  segmentsFromJson,
} from "@/lib/transcription/parse";
import { chooseWay, setupProblem, type WayEndpoint } from "@/lib/transcription/rules";
import { assertDataPath, childEnv, commandFor, ffmpegArgs, ffprobeArgs, whisperArgs } from "@/lib/transcription/tools";

const ROOT = path.resolve("/srv/data/app");
const ORIGINAL_DATA_DIR = process.env.DATA_DIR;
afterAll(() => {
  process.env.DATA_DIR = ORIGINAL_DATA_DIR;
});
const ep = (available = true, location: "LOCAL" | "EXTERNAL" = "LOCAL"): WayEndpoint => ({ id: "e1", name: "Whisper-PC", location, available });
const ready = { ready: true, reason: null };
const off = { ready: false, reason: "Server aus." };

describe("Auswahlregel Endpunkt / Server", () => {
  it("Endpunkt, sonst Server (Vorgabe)", () => {
    expect(chooseWay("ENDPOINT_THEN_LOCAL", ep(), ready)).toMatchObject({ way: "endpoint" });
    expect(chooseWay("ENDPOINT_THEN_LOCAL", ep(false), ready)).toEqual({ way: "local" });
    expect(chooseWay("ENDPOINT_THEN_LOCAL", ep(false), off)).toMatchObject({ way: "wait" });
    expect(chooseWay("ENDPOINT_THEN_LOCAL", null, ready)).toEqual({ way: "local" });
    const none = chooseWay("ENDPOINT_THEN_LOCAL", null, off);
    expect(none.way).toBe("none");
    expect(none.way === "none" && none.reason).toContain("Server aus.");
  });
  it("nur Endpunkt: nie der Server", () => {
    expect(chooseWay("ENDPOINT_ONLY", ep(false), ready)).toMatchObject({ way: "wait" });
    expect(chooseWay("ENDPOINT_ONLY", null, ready).way).toBe("none");
  });
  it("nur Server: nie der Endpunkt (die Aufnahme verlässt den Server nicht)", () => {
    expect(chooseWay("LOCAL_ONLY", ep(), ready)).toEqual({ way: "local" });
    expect(chooseWay("LOCAL_ONLY", ep(), off)).toEqual({ way: "none", reason: "Server aus." });
  });
  it("Einrichtung: Erreichbarkeit zählt nicht", () => {
    expect(setupProblem("ENDPOINT_ONLY", ep(false), off)).toBeNull();
    expect(setupProblem("LOCAL_ONLY", null, off)).toBe("Server aus.");
  });
});

describe("Abschnitte und Zusammenfügen", () => {
  it("Abschnittslänge aus dem Größenlimit (WAV 16 kHz mono)", () => {
    expect(chunkSecondsFor(24 * 1024 * 1024)).toBe(600);
    expect(chunkSecondsFor(5 * 1024 * 1024)).toBe(155);
    expect(chunkSecondsFor(100_000)).toBe(30);
  });
  it("planChunks deckt die Dauer lückenlos ab", () => {
    expect(planChunks(1500, 600)).toEqual([
      { index: 0, start: 0, duration: 600 },
      { index: 1, start: 600, duration: 600 },
      { index: 2, start: 1200, duration: 300 },
    ]);
    expect(planChunks(600, 600)).toHaveLength(1);
    expect(planChunks(0, 600)).toHaveLength(1);
  });
  it("Zeitmarken werden um den Beginn des Abschnitts verschoben", () => {
    const part = (t: string, s: number, e: number) => ({ text: t, segments: [{ start: s, end: e, text: t }], language: "de", duration: e });
    const merged = mergeChunkResults([
      { offset: 600, result: part("zwei", 1, 2) },
      { offset: 0, result: part("eins", 0.5, 3) },
    ]);
    expect(merged.segments).toEqual([
      { start: 0.5, end: 3, text: "eins" },
      { start: 601, end: 602, text: "zwei" },
    ]);
    expect(merged.text).toBe("eins zwei");
    expect(merged.language).toBe("de");
  });
});

describe("Parser", () => {
  it("verbose_json mit Abschnitten", () => {
    const r = parseTranscriptionResponse(
      JSON.stringify({ language: "german", duration: 9, text: " A B ", segments: [{ id: 0, start: 0, end: 1.5, text: " A" }, { id: 1, start: 1.5, end: 3, text: " B\u0007" }] }),
      "application/json",
    );
    expect(r).toEqual({ text: "A B", segments: [{ start: 0, end: 1.5, text: "A" }, { start: 1.5, end: 3, text: "B" }], language: "german", duration: 9 });
  });
  it("json ohne Abschnitte und reiner Text → ein Abschnitt", () => {
    expect(parseTranscriptionResponse('{"text":"Hallo Welt"}', "application/json", 12)?.segments).toEqual([{ start: 0, end: 12, text: "Hallo Welt" }]);
    expect(parseTranscriptionResponse("Hallo Welt", "text/plain", 7)?.segments).toEqual([{ start: 0, end: 7, text: "Hallo Welt" }]);
  });
  it("Unsinn ergibt null", () => {
    expect(parseTranscriptionResponse("{kaputt", "application/json")).toBeNull();
    expect(parseTranscriptionResponse('{"segments":"nein"}', "application/json")).toBeNull();
    expect(parseTranscriptionResponse("", null)).toBeNull();
  });
  it("whisper.cpp -oj", () => {
    const raw = JSON.stringify({
      result: { language: "de" },
      transcription: [
        { timestamps: { from: "00:00:00,000", to: "00:00:02,000" }, offsets: { from: 0, to: 2000 }, text: " Guten Tag." },
        { timestamps: {}, offsets: { from: 2000, to: 4500 }, text: " Zweiter Satz." },
        { offsets: { from: 4500, to: 5000 }, text: "  " },
      ],
    });
    const r = parseWhisperCppJson(raw);
    expect(r?.segments).toEqual([
      { start: 0, end: 2, text: "Guten Tag." },
      { start: 2, end: 4.5, text: "Zweiter Satz." },
    ]);
    expect(r?.language).toBe("de");
    expect(parseWhisperCppJson("{}")).toBeNull();
  });
  it("ffprobe und Fortschritt", () => {
    expect(parseFfprobe('{"streams":[{"codec_type":"video"},{"codec_type":"audio"}],"format":{"duration":"61.5"}}')).toEqual({ duration: 61.5, hasAudio: true, hasVideo: true });
    expect(parseFfprobe('{"streams":[],"format":{}}')).toEqual({ duration: null, hasAudio: false, hasVideo: false });
    expect(parseWhisperProgress("whisper_print_progress_callback: progress =  45%")).toBe(45);
    expect(parseWhisperProgress("irgendwas")).toBeNull();
  });
  it("gespeicherte Abschnitte", () => {
    expect(segmentsFromJson([{ start: 1, end: 2, text: "x" }])).toEqual([{ start: 1, end: 2, text: "x" }]);
    expect(segmentsFromJson("nein")).toEqual([]);
  });
});

describe("Darstellung", () => {
  it("Uhrzeit, Anker, Absätze", () => {
    expect(formatClock(75)).toBe("1:15");
    expect(formatClock(3725)).toBe("1:02:05");
    expect(timeHash(75.9)).toBe("#t=75");
    expect(timeFromHash("#t=75.5")).toBe(75.5);
    expect(timeFromHash("#t=abc")).toBeNull();
    const p = paragraphsOf([
      { start: 0, end: 1, text: "Eins." },
      { start: 1.2, end: 2, text: "Zwei." },
      { start: 10, end: 11, text: "Nach der Pause." },
    ]);
    expect(p).toEqual([
      { start: 0, end: 2, text: "Eins. Zwei." },
      { start: 10, end: 11, text: "Nach der Pause." },
    ]);
    expect(transcriptText([{ start: 0, end: 1, text: "a" }, { start: 9, end: 10, text: "b" }])).toBe("a\n\nb");
  });
  it("Notiz aus Transkript: Zeitmarken, Markdown entschärft", () => {
    const md = transcriptNoteMarkdown({ sourceLink: "[x.mp3](/verweis/datei/1)", originLine: "Automatisch", segments: [{ start: 65, end: 66, text: "Ein *Stern* und [Link](javascript:x)" }] });
    expect(md).toContain("Transkript von [x.mp3](/verweis/datei/1)");
    expect(md).toContain("**[1:05]** Ein \\*Stern\\* und \\[Link\\](javascript:x)");
  });
  it("Position im Suchtreffer", () => {
    expect(formatPosition({ index: 0, time: 75 })).toBe("Transkript bei 1:15");
  });
  it("Transkript in Chunks mit Zeitmarke", () => {
    const segs = Array.from({ length: 40 }, (_, i) => ({ start: i * 5, end: i * 5 + 5, text: `Satz Nummer ${i} mit etwas mehr Text, damit es lang wird.` }));
    const chunks = chunkTranscript(segs);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].time).toBe(0);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(1600);
    // Jeder Abschnitt steckt in mindestens einem Chunk.
    for (const s of segs) expect(chunks.some((c) => c.content.includes(s.text))).toBe(true);
    expect(chunkTranscript([])).toEqual([]);
  });
});

describe("Dateitypen", () => {
  it("Audio und Video erkennen, inline mit echtem Typ", () => {
    expect(fileKind("sprachnachricht.opus")).toBe("audio");
    expect(fileKind("film.mkv")).toBe("video");
    expect(guessMimeType("a.m4a")).toBe("audio/mp4");
    expect(inlineContentType("a.mp3", "audio/mpeg")).toBe("audio/mpeg");
    expect(inlineContentType("a.webm", "video/webm")).toBe("video/webm");
  });
});

describe("Argumentlisten (keine Nutzereingabe außer geprüften Pfaden)", () => {
  const p = (x: string) => path.join(ROOT, x);
  it("Pfade nur unter DATA_DIR", () => {
    expect(assertDataPath(p("files/ab/x"), ROOT)).toBe(p("files/ab/x"));
    expect(() => assertDataPath(path.resolve("/etc/passwd"), ROOT)).toThrow();
    expect(() => assertDataPath("relativ/pfad", ROOT)).toThrow();
    expect(() => assertDataPath(`${ROOT}/../geheim`, ROOT)).toThrow();
    expect(() => assertDataPath(`${ROOT}-anders/x`, ROOT)).toThrow();
  });
  it("ffprobe/ffmpeg: Schutzoptionen, file:-Adresse, Zahlen geprüft", () => {
    process.env.DATA_DIR = ROOT;
    const a = ffprobeArgs(p("files/ab/x"));
    expect(a).toEqual(expect.arrayContaining(["-protocol_whitelist", "file", "-format_whitelist"]));
    expect(a[a.length - 1]).toBe(`file:${p("files/ab/x")}`);
    const f = ffmpegArgs({ input: p("files/ab/x"), output: p("transkription/t/a.wav"), start: 600, duration: 600, threads: 2, maxBytes: 1000 });
    expect(f.slice(0, 1)).toEqual(["-nostdin"]);
    expect(f).toEqual(expect.arrayContaining(["-ss", "600.000", "-t", "600.000", "-ar", "16000", "-ac", "1", "-fs", "1024"]));
    expect(f[f.length - 1]).toBe(`file:${p("transkription/t/a.wav")}`);
    expect(() => ffmpegArgs({ input: "/tmp/x", output: p("a.wav"), threads: 1, maxBytes: 1 })).toThrow();
    expect(() => ffmpegArgs({ input: p("x"), output: p("a.wav"), start: Number.NaN, threads: 1, maxBytes: 1 })).toThrow();
  });
  it("whisper: Sprache nur aus der Liste", () => {
    process.env.DATA_DIR = ROOT;
    const w = whisperArgs({ model: p("models/ggml-base.bin"), input: p("t/ton.wav"), outBase: p("t/ergebnis"), threads: 4, language: "de" });
    expect(w).toEqual(["-m", p("models/ggml-base.bin"), "-f", p("t/ton.wav"), "-l", "de", "-t", "4", "-oj", "-of", p("t/ergebnis"), "-pp", "-np"]);
    expect(() => whisperArgs({ model: p("m"), input: p("i"), outBase: p("o"), threads: 1, language: "--evil" as "de" })).toThrow();
  });
  it("Kindprozesse ohne Geheimnisse; .mjs nur über Node", () => {
    const env = childEnv({ PATH: "/bin", DATABASE_URL: "postgresql://x/y", AUTH_SECRET: "geheim", TRANSCRIBE_TEST_WHISPER_FAIL: "1" });
    expect(env).toEqual({ PATH: "/bin" });
    expect(childEnv({ DATABASE_URL: "postgresql://x/db_test", TRANSCRIBE_TEST_WHISPER_FAIL: "1" })).toEqual({ TRANSCRIBE_TEST_WHISPER_FAIL: "1" });
    expect(commandFor("/x/fake.mjs", ["-a"])).toEqual({ command: process.execPath, args: ["/x/fake.mjs", "-a"] });
    expect(commandFor("ffmpeg", ["-a"])).toEqual({ command: "ffmpeg", args: ["-a"] });
  });
});

describe("Modelle: Herkunft und Prüfsumme", () => {
  it("nur Hugging Face über https", () => {
    expect(allowedModelHost("huggingface.co")).toBe(true);
    expect(allowedModelHost("cas-bridge.xethub.hf.co")).toBe(true);
    expect(allowedModelHost("evil-huggingface.co")).toBe(false);
    expect(() => checkModelUrl("http://huggingface.co/x", {})).toThrow();
    expect(() => checkModelUrl("https://user:pw@huggingface.co/x", {})).toThrow();
    expect(() => checkModelUrl("https://example.org/x", {})).toThrow();
    expect(expectedOf("tiny", {}).url).toMatch(/^https:\/\/huggingface\.co\/ggerganov\/whisper\.cpp\/resolve\/[0-9a-f]{40}\/ggml-tiny\.bin$/);
    for (const m of Object.values(WHISPER_MODELS)) expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  const body = Buffer.from("Modellinhalt ".repeat(100));
  const sha = createHash("sha256").update(body).digest("hex");
  const env = { DATABASE_URL: "postgresql://x/db_test", TRANSCRIPTION_MODEL_TEST_ORIGIN: "http://127.0.0.1:9", TRANSCRIPTION_MODEL_TEST_SHA256: sha, TRANSCRIPTION_MODEL_TEST_BYTES: String(body.length) };

  it("richtige Datei wird gespeichert, Weiterleitung nur auf erlaubte Ziele", async () => {
    const tmp = path.join(process.cwd(), "data", `vitest-models-${process.pid}`);
    process.env.DATA_DIR = tmp;
    const calls: string[] = [];
    const fake: typeof fetch = async (input) => {
      const u = String(input);
      calls.push(u);
      if (u.endsWith("/ggml-tiny.bin")) return new Response(null, { status: 302, headers: { location: "/cdn/blob-123" } });
      return new Response(body, { status: 200, headers: { "content-length": String(body.length) } });
    };
    const res = await downloadModel("tiny", { fetch: fake, env });
    expect(res.sha256).toBe(sha);
    expect(calls).toHaveLength(2);
    const { readFile, rm } = await import("node:fs/promises");
    expect((await readFile(modelPath("tiny"))).equals(body)).toBe(true);
    await rm(tmp, { recursive: true, force: true });
  });

  it("falsche Prüfsumme bzw. fremdes Weiterleitungsziel → verworfen", async () => {
    const tmp = path.join(process.cwd(), "data", `vitest-models2-${process.pid}`);
    process.env.DATA_DIR = tmp;
    const wrong: typeof fetch = async () => new Response(Buffer.alloc(body.length, 1), { status: 200 });
    await expect(downloadModel("tiny", { fetch: wrong, env })).rejects.toThrow(/Prüfsumme/);
    const elsewhere: typeof fetch = async () => new Response(null, { status: 302, headers: { location: "https://example.org/x.bin" } });
    await expect(downloadModel("tiny", { fetch: elsewhere, env })).rejects.toThrow(/nicht erlaubt/);
    const { access, rm } = await import("node:fs/promises");
    await expect(access(modelPath("tiny"))).rejects.toThrow();
    await rm(tmp, { recursive: true, force: true });
  });
});
