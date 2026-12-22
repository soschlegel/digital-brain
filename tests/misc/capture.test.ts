/** Schnelleingang ohne Datenbank: Kurzformen, „Wofür“, Dateinamen der Aufnahme, Notiz-Text der Sprachnotiz. */
import { describe, expect, it } from "vitest";

import { PERMISSIONS_POLICY } from "@/lib/csp";
import { captureNote, decodeCaptureRef, encodeCaptureRef, wofuerField } from "@/lib/capture/service";
import { voiceNoteMarkdown } from "@/lib/capture/voice";
import { voiceExtension, voiceFileName } from "@/lib/capture/voice-limits";

describe("Schnelleingang", () => {
  it("Kurzform der Einträge hin und zurück, Unsinn abgelehnt", () => {
    for (const ref of [{ kind: "note", id: "abc123" }, { kind: "link", id: "x_y-z" }, { kind: "file", id: "f1" }] as const) {
      expect(decodeCaptureRef(encodeCaptureRef(ref))).toEqual(ref);
    }
    expect(decodeCaptureRef("x:abc")).toBeNull();
    expect(decodeCaptureRef("n:../etc")).toBeNull();
    expect(decodeCaptureRef("n:")).toBeNull();
  });

  it("„Wofür“: eine Zeile, gekürzt; Titel kommt aus dem Text", () => {
    expect(wofuerField.parse("  für\nOma \t ")).toBe("für Oma");
    expect(wofuerField.parse("a".repeat(500))).toHaveLength(200);
    expect(wofuerField.parse(undefined)).toBe("");
    expect(captureNote("# Überschrift\nText", "Urlaub", "x")).toEqual({ title: "Überschrift", content: "Wofür: Urlaub\n\n# Überschrift\nText" });
  });

  it("Aufnahme: Endung nach Format, Name ohne Doppelpunkte", () => {
    expect(voiceExtension("audio/webm;codecs=opus")).toBe("weba");
    expect(voiceExtension("audio/mp4")).toBe("m4a");
    expect(voiceExtension("audio/ogg; codecs=opus")).toBe("ogg");
    expect(voiceFileName(new Date(2026, 11, 22, 9, 5, 7), "weba")).toBe("Sprachnotiz 2026-12-22 09-05-07.weba");
  });

  it("Notiz der Sprachnotiz: Wofür zuerst, Text entschärft, Verweis auf die Aufnahme", () => {
    const md = voiceNoteMarkdown({ wofuer: "Einkauf", paragraphs: ["# kein Titel *fett*"], sourceLink: "[a.weba](/verweis/datei/f1)", origin: "Automatisch transkribiert.", problem: null });
    expect(md.split("\n\n")[0]).toBe("Wofür: Einkauf");
    expect(md).toContain("\\# kein Titel \\*fett\\*");
    expect(md).toContain("_Sprachnotiz: [a.weba](/verweis/datei/f1) · Automatisch transkribiert._");
  });

  it("Mikrofon nur für die eigene Herkunft, Kamera weiter gesperrt", () => {
    expect(PERMISSIONS_POLICY).toContain("microphone=(self)");
    expect(PERMISSIONS_POLICY).toContain("camera=()");
  });
});
