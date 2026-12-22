/**
 * Texte des Auswahlmodus und des Sammel-Verschiebens
 * (components/content/bulk/selection-text.ts).
 */
import { describe, expect, it } from "vitest";

import { entryStatusText, moveButtonLabel, previewSummary, selectionCountText, splitCommonEffects, toastOfReport } from "@/components/content/bulk/selection-text";
import type { MoveManyReport } from "@/lib/content/move-many";

function report(counts: MoveManyReport["counts"]): MoveManyReport {
  return {
    preview: false,
    bulkId: "b",
    target: {
      projectId: "p",
      topicId: "t",
      label: "Ablage › Rezepte",
      projectName: "Ablage",
      isPrivate: false,
      href: "/projekte/ablage/topics/rezepte",
      hrefs: { note: "/n", file: "/f", link: "/l", diagram: "/d" },
    },
    entries: [],
    counts,
  };
}

describe("Texte Sammel-Verschieben", () => {
  it("Zähler und Knopf", () => {
    expect(selectionCountText(0)).toBe("Nichts ausgewählt");
    expect(selectionCountText(3)).toBe("3 ausgewählt");
    expect(moveButtonLabel(1)).toBe("1 Eintrag verschieben");
    expect(moveButtonLabel(5)).toBe("5 Einträge verschieben");
    expect(moveButtonLabel(0)).toBe("Nichts zu verschieben");
  });

  it("Kurzfassung der Vorschau und Zustand je Eintrag", () => {
    expect(previewSummary({ move: 5, here: 1, rejected: 2, attachments: 0 })).toBe("5 lassen sich verschieben · 1 liegt schon dort · 2 gehen nicht");
    expect(previewSummary({ move: 1, here: 0, rejected: 0, attachments: 0 })).toBe("1 lässt sich verschieben");
    expect(entryStatusText({ status: "rejected", reason: "Nicht gefunden." })).toBe("geht nicht: Nicht gefunden.");
    expect(entryStatusText({ status: "here" })).toBe("liegt schon dort");
  });

  it("Rückmeldung: Zahl, Ziel, Öffnen zur Liste der Art; Teilfehler; nichts", () => {
    expect(toastOfReport(report({ move: 3, here: 0, rejected: 0, attachments: 0 }), "link")).toMatchObject({
      message: "3 verschoben nach „Ablage › Rezepte“",
      link: { label: "Öffnen", href: "/l" },
    });
    expect(toastOfReport(report({ move: 2, here: 0, rejected: 1, attachments: 0 }), "note").message).toBe("2 verschoben nach „Ablage › Rezepte“ (1 nicht — siehe Liste)");
    expect(toastOfReport(report({ move: 0, here: 0, rejected: 2, attachments: 0 }), "note")).toEqual({ message: "Nichts verschoben — Gründe stehen über der Liste." });
  });

  it("gleiche Folgen aller Einträge stehen einmal oben", () => {
    const cross = { kind: "cross-project" as const, text: "Wechselt von A nach B" };
    const share = { kind: "public-shares-end" as const, text: "Link erlischt" };
    const entries = [
      { type: "note" as const, id: "1", title: "a", status: "move" as const, effects: [cross, share] },
      { type: "link" as const, id: "2", title: "b", status: "move" as const, effects: [cross] },
      { type: "note" as const, id: "3", title: null, status: "rejected" as const, reason: "x", effects: [] },
    ];
    const s = splitCommonEffects(entries);
    expect(s.common).toEqual([cross]);
    expect(s.effectsOf(entries[0])).toEqual([share]);
    expect(s.effectsOf(entries[1])).toEqual([]);
    // Ein einzelner Eintrag: alles bleibt an der Zeile.
    expect(splitCommonEffects([entries[0]]).common).toEqual([]);
  });
});
