/** Seitenzahl eines TIFF aus der Kette seiner Verzeichnisse (lib/ocr/tiff.ts, Issue #180). */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { tiffPageCount } from "@/lib/ocr/tiff";

import { makeTiff } from "../support/fixtures";

describe("Seitenzahl eines TIFF", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "tiff-"));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));
  const count = async (content: Buffer) => {
    const file = path.join(dir, "bild");
    await writeFile(file, content);
    return tiffPageCount(file);
  };

  it.each([{}, { bigEndian: true }, { big: true }, { big: true, bigEndian: true }])("zählt die Seiten (%o)", async (opts) => {
    expect(await count(makeTiff(1, "", opts))).toBe(1);
    expect(await count(makeTiff(35, "Rest", opts))).toBe(35);
  });

  it("kein TIFF, leer oder abgebrochener Kopf: unbekannt", async () => {
    const png = Buffer.from("\x89PNG\r\n\x1a\nxxxx", "latin1");
    for (const c of [Buffer.alloc(0), Buffer.from("II"), png, makeTiff(0), makeTiff(1, "", { big: true }).subarray(0, 10)]) expect(await count(c)).toBeNull();
  });

  it("Kette im Kreis endet; abgeschnittene Datei zählt die fehlende Seite mit", async () => {
    const loop = makeTiff(3);
    // Zeiger der letzten Seite zurück auf die erste.
    loop.writeUInt32LE(8, loop.length - 4);
    expect(await count(loop)).toBe(3);
    const five = makeTiff(5);
    expect(await count(five.subarray(0, 8 + 2 * 18))).toBe(3);
  });
});
