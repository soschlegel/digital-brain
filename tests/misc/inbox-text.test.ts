/**
 * Rückmeldung „Als gesichtet markieren“ im Auswahlmodus (rein, ohne Datenbank).
 */
import { describe, expect, it } from "vitest";

import { inboxMarkToast } from "@/components/content/bulk/selection-text";

const ref = (id: string) => ({ type: "note" as const, id });

describe("inboxMarkToast", () => {
  it("zählt Geänderte, schon Gesichtete und Abgelehnte", () => {
    expect(inboxMarkToast({ changed: [ref("a"), ref("b")], unchanged: [], rejected: [] }).message).toBe("2 Einträge als gesichtet markiert");
    expect(inboxMarkToast({ changed: [ref("a")], unchanged: [ref("b")], rejected: [] }).message).toBe("1 Eintrag als gesichtet markiert · 1 war es schon");
    expect(
      inboxMarkToast({ changed: [], unchanged: [ref("a"), ref("b")], rejected: [{ ...ref("c"), code: "FORBIDDEN", reason: "x" }] }).message,
    ).toBe("Nichts geändert · 2 waren es schon · 1 ging nicht");
  });
});
