/**
 * Regel für „Erneut lesen“ (Issue #182) an gespeicherten Ergebnissen, auch an
 * solchen von vor dem Update: Dort steht nur im Hinweis, wie viele Seiten
 * scheiterten, und `pagesDone` zählte sie mit.
 */
import { describe, expect, it } from "vitest";

import { joinNotes, unreadableNote } from "@/lib/ocr/notes";
import { DAMAGED_PAGE } from "@/lib/ocr/raster";
import { ocrReadNothing } from "@/lib/ocr/run";
import { ToolError } from "@/lib/transcription/tools";

const row = (r: Partial<Parameters<typeof ocrReadNothing>[0]>) => ({ state: "DONE", pages: [], pagesDone: 1, pageCount: 1, message: null, ...r });
const failures = (n: number, reason = new ToolError("timeout", "Zeitlimit überschritten.").message) => unreadableNote(Array.from({ length: n }, (_, i) => ({ page: i + 1, reason })));
const LIMIT = "Zeitlimit erreicht: 5 von 20 Seiten erkannt.";

describe("ocrReadNothing", () => {
  it.each([
    ["fehlgeschlagen", { state: "FAILED", pagesDone: 0 }],
    ["neu gespeichert: keine Seite gelesen", { pagesDone: 0, pageCount: 20, message: "Zeitlimit erreicht: 0 von 20 Seiten erkannt." }],
    ["früher: Foto am Zeitlimit", { message: failures(1) }],
    ["früher: alle Seiten am Zeitlimit", { pagesDone: 4, pageCount: 4, message: failures(4) }],
    ["früher: fünf Seiten am Zeitlimit, dann das der Datei", { pagesDone: 5, pageCount: 20, message: joinNotes(failures(5), LIMIT) }],
    ["früher: alle Seiten aus verschiedenen Gründen", { pagesDone: 1, pageCount: 2, message: unreadableNote([{ page: 1, reason: "a" }, { page: 2, reason: "b" }]) }],
    ["vor Issue #173: Foto", { message: "Seite 1: Zeitlimit überschritten." }],
  ])("ja — %s", (_name, r) => expect(ocrReadNothing(row(r))).toBe(true));

  it.each([
    ["Foto ohne Schrift", {}],
    ["leer mit Seitengrenze", { pagesDone: 3, pageCount: 3, message: "Nur 3 von 8 Seiten ohne Text wurden gelesen." }],
    ["leer, eine Seite unlesbar", { pagesDone: 3, pageCount: 3, message: failures(1) }],
    ["früher: eine Seite leer, eine beschädigt, dann Zeitlimit", { pagesDone: 1, pageCount: 20, message: joinNotes(failures(1, DAMAGED_PAGE), LIMIT) }],
    ["früher: leere Seiten, dann Zeitlimit der Datei", { pagesDone: 5, pageCount: 20, message: LIMIT }],
    ["teilweise gelesen", { pages: [{ page: 2, text: "x" }], pagesDone: 2, pageCount: 2, message: failures(1) }],
    ["PDF ohne Seiten", { pagesDone: 0, pageCount: 0 }],
  ])("nein — %s", (_name, r) => expect(ocrReadNothing(row(r))).toBe(false));
});
