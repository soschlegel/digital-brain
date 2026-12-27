/**
 * Probestart der externen Programme (lib/transcription/availability.ts) mit
 * echten Kindprozessen: Wer nur langsam startet, gilt als vorhanden (#142).
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { programStarts, resetToolAvailability, toolAvailable } from "@/lib/transcription/availability";

describe("Probestart", () => {
  let dir: string;
  const script = async (name: string, code: string) => {
    const p = path.join(dir, name);
    await writeFile(p, code);
    return p;
  };
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "probestart-"));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));
  beforeEach(() => resetToolAvailability());

  it("verzögerter Start: vorhanden, und das Zeitlimit beendet den Probestart", async () => {
    const slow = await script("langsam.mjs", "setTimeout(() => {}, 20_000);");
    const t0 = Date.now();
    expect(await programStarts(slow, ["--help"], process.env, 300)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(10_000);
  });

  it("Ende mit Fehlercode: vorhanden", async () => {
    const bad = await script("code.mjs", "process.exit(3);");
    expect(await toolAvailable("whisper", { ...process.env, WHISPER_CPP_BIN: bad })).toBe(true);
  });

  it("Programm fehlt: nicht vorhanden", async () => {
    const env = { ...process.env, WHISPER_CPP_BIN: path.join(dir, "gibt-es-nicht"), FFMPEG_BIN: path.join(dir, "auch-nicht") };
    expect(await toolAvailable("whisper", env)).toBe(false);
    expect(await toolAvailable("ffmpeg", env)).toBe(false);
  });
});
