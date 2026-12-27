/**
 * Verfügbarkeit von Tesseract/pdftoppm (lib/ocr/settings.ts): Nur ein fehlendes
 * Programm gilt als nicht verfügbar. Ein Start, der auf einem ausgelasteten
 * Rechner das Zeitlimit reißt, zählt als vorhanden — sonst bliebe die
 * Texterkennung 60 s lang aus (Issue #142).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ocrToolAvailable, resetOcrAvailability } from "@/lib/ocr/settings";
import { runTool, ToolError } from "@/lib/transcription/tools";

vi.mock("@/lib/transcription/tools", async (original) => ({ ...(await original<typeof import("@/lib/transcription/tools")>()), runTool: vi.fn() }));

describe("ocrToolAvailable", () => {
  beforeEach(() => resetOcrAvailability());

  it.each([
    ["missing", false],
    ["failed", true],
    ["timeout", true],
  ] as const)("Ausgang „%s“ → verfügbar: %s", async (kind, available) => {
    vi.mocked(runTool).mockRejectedValue(new ToolError(kind, kind));
    expect(await ocrToolAvailable("tesseract", {})).toBe(available);
  });
});
