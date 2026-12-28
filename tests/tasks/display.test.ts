import { describe, expect, it } from "vitest";

import { taskDisplayText } from "@/lib/tasks/display";
import { readTaskDates } from "@/lib/tasks/due";

/** Wie der Index (lib/tasks/sync.ts): markierte Fundstelle. */
function indexed(text: string) {
  const hit = readTaskDates(text, { reference: new Date("2026-12-22T10:00:00Z") }).due;
  return { text, dueDate: hit?.date ?? null, dueText: hit?.text ?? null };
}

describe("Anzeige ohne erkannte Zeitangabe", () => {
  it("lässt relative und absolute Zeitangaben samt Füllwort weg", () => {
    expect(taskDisplayText(indexed("Schornsteinfeger anrufen @morgen"))).toBe("Schornsteinfeger anrufen");
    expect(taskDisplayText(indexed("@Morgen Milch kaufen"))).toBe("Milch kaufen");
    expect(taskDisplayText(indexed("Geschenk besorgen bis @Freitag @Anna"))).toBe("Geschenk besorgen @Anna");
    expect(taskDisplayText(indexed("am @24.12. Baum kaufen"))).toBe("Baum kaufen");
    expect(taskDisplayText(indexed("Zahnarzt @morgen um 10 Uhr"))).toBe("Zahnarzt");
    expect(taskDisplayText(indexed("Steuer (bis @31.12.) abgeben"))).toBe("Steuer abgeben");
    expect(taskDisplayText(indexed("Rechnung zahlen, spätestens @5.1."))).toBe("Rechnung zahlen");
  });

  it("lässt den Text stehen, wenn die Fundstelle nicht eindeutig oder nichts übrig ist", () => {
    // Kein Datum erkannt.
    expect(taskDisplayText(indexed("Milch kaufen"))).toBe("Milch kaufen");
    // Fundstelle fehlt im Text (z. B. Index veraltet) oder kommt zweimal vor.
    expect(taskDisplayText({ text: "Milch kaufen", dueDate: "2026-12-23", dueText: "morgen" })).toBe("Milch kaufen");
    expect(taskDisplayText({ text: "morgen anrufen, morgen!", dueDate: "2026-12-23", dueText: "morgen" })).toBe("morgen anrufen, morgen!");
    // Ohne Datum zählt die Fundstelle nicht.
    expect(taskDisplayText({ text: "Milch morgen", dueDate: null, dueText: "morgen" })).toBe("Milch morgen");
    // Nur die Zeitangabe → bleibt.
    expect(taskDisplayText(indexed("@morgen"))).toBe("@morgen");
    // Unmarkiert ist nicht fällig, der Text bleibt ganz.
    expect(taskDisplayText(indexed("Milch bis morgen"))).toBe("Milch bis morgen");
  });
});
