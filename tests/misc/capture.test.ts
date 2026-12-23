/** Schnelleingang ohne Datenbank: Kurzformen, „Wofür“, Mikrofon-Freigabe fürs Diktieren. */
import { describe, expect, it } from "vitest";

import { PERMISSIONS_POLICY } from "@/lib/csp";
import { captureNote, decodeCaptureRef, encodeCaptureRef, wofuerField } from "@/lib/capture/service";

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

  it("Mikrofon (Diktieren) nur für die eigene Herkunft, Kamera weiter gesperrt", () => {
    expect(PERMISSIONS_POLICY).toContain("microphone=(self)");
    expect(PERMISSIONS_POLICY).toContain("camera=()");
  });
});
