/**
 * Sind die externen Programme da? (lib/transcription/availability.ts) Gesucht
 * wird nur die Datei: Ein Probestart hielt die Administration auf, und ein
 * ausgelasteter Rechner darf nie als „Programm fehlt“ zählen (#142).
 */
import { access, chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ocrToolAvailable } from "@/lib/ocr/settings";
import { programFound, toolAvailable } from "@/lib/transcription/availability";

const win = process.platform === "win32";

describe("Programme vorhanden?", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "programme-"));
    for (const name of ["ffmpeg", "tesseract"]) {
      const file = path.join(dir, win ? `${name}.exe` : name);
      await writeFile(file, "");
      await chmod(file, 0o755);
    }
    await mkdir(path.join(dir, win ? "whisper-cli.exe" : "whisper-cli"));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("startet das Programm nicht", async () => {
    const marker = path.join(dir, "gestartet");
    const bin = path.join(dir, "merker.mjs");
    await writeFile(bin, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "");`);
    expect(await toolAvailable("whisper", { ...process.env, WHISPER_CPP_BIN: bin })).toBe(true);
    await expect(access(marker)).rejects.toThrow();
  });

  it("sucht bloße Namen in den Ordnern aus PATH", async () => {
    const PATH = [path.join(dir, "gibt-es-nicht"), dir].join(path.delimiter);
    expect(await toolAvailable("ffmpeg", { PATH })).toBe(true);
    expect(await ocrToolAvailable("tesseract", { PATH })).toBe(true);
    expect(await ocrToolAvailable("pdftoppm", { PATH })).toBe(false);
    expect(await toolAvailable("ffmpeg", {})).toBe(false);
  });

  it("Pfad aus der Variablen: nur, wenn die Datei da ist", async () => {
    expect(await programFound(path.join(dir, "ffmpeg"))).toBe(true);
    expect(await programFound(path.join(dir, "fehlt"))).toBe(false);
    expect(await programFound(path.join(dir, "fehlt.mjs"))).toBe(false);
  });

  it("ein Ordner mit dem Namen zählt nicht", async () => {
    expect(await toolAvailable("whisper", { PATH: dir })).toBe(false);
  });

  it.skipIf(win)("nicht ausführbar zählt nicht", async () => {
    const file = path.join(dir, "ohne-recht");
    await writeFile(file, "");
    await chmod(file, 0o644);
    expect(await programFound(file)).toBe(false);
  });
});
