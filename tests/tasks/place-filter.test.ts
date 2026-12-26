/** Filter des Reiters „Aufgaben“: alte Adressen bleiben gültig, Standardwerte fehlen in der Adresse. */
import { describe, expect, it } from "vitest";

import { parsePlaceTaskFilter, placeTaskHref } from "@/lib/tasks/place-filter";

describe("Reiter Aufgaben: Filter in der Adresse", () => {
  it("liest alte und neue Adressen, Kaputtes fällt auf den Standard", () => {
    expect(parsePlaceTaskFilter({})).toEqual({ status: "open", mine: false, checklists: false, page: 1 });
    expect(parsePlaceTaskFilter({ wer: "meine", erledigt: "1", checklisten: "1" })).toEqual({ status: "all", mine: true, checklists: true, page: 1 });
    expect(parsePlaceTaskFilter({ erledigt: "nur" }).status).toBe("done");
    expect(parsePlaceTaskFilter({ wer: ["meine", "x"], erledigt: "ja", seite: "-1" })).toEqual({ status: "open", mine: false, checklists: false, page: 1 });
  });

  it("baut dieselben Adressen wieder", () => {
    for (const q of ["", "?wer=meine", "?erledigt=1", "?erledigt=nur", "?wer=meine&erledigt=1&checklisten=1"])
      expect(placeTaskHref("/projekte/p/aufgaben", parsePlaceTaskFilter(Object.fromEntries(new URLSearchParams(q))))).toBe(`/projekte/p/aufgaben${q}`);
  });

  it("Filterwechsel führt auf Seite 1, Blättern behält die Filter", () => {
    const f = parsePlaceTaskFilter({ wer: "meine", erledigt: "1", seite: "4" });
    expect(f.page).toBe(4);
    expect(placeTaskHref("/a", f, { page: 5 })).toBe("/a?wer=meine&erledigt=1&seite=5");
    expect(placeTaskHref("/a", f, { page: 1 })).toBe("/a?wer=meine&erledigt=1");
    expect(placeTaskHref("/a", f, { mine: false })).toBe("/a?erledigt=1");
    expect(placeTaskHref("/a", f, { checklists: true })).toBe("/a?wer=meine&erledigt=1&checklisten=1");
  });
});
