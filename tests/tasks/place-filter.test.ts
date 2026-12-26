/** Filter des Reiters „Aufgaben“: alte Adressen bleiben gültig, Standardwerte fehlen in der Adresse. */
import { describe, expect, it } from "vitest";

import { parsePlaceTaskFilter, placeTaskHref } from "@/lib/tasks/place-filter";

describe("Reiter Aufgaben: Filter in der Adresse", () => {
  it("liest alte und neue Adressen, Kaputtes fällt auf den Standard", () => {
    expect(parsePlaceTaskFilter({})).toEqual({ status: "open", mine: false, checklists: false });
    expect(parsePlaceTaskFilter({ wer: "meine", erledigt: "1", checklisten: "1" })).toEqual({ status: "all", mine: true, checklists: true });
    expect(parsePlaceTaskFilter({ erledigt: "nur" }).status).toBe("done");
    expect(parsePlaceTaskFilter({ wer: ["meine", "x"], erledigt: "ja" })).toEqual({ status: "open", mine: false, checklists: false });
  });

  it("baut dieselben Adressen wieder", () => {
    for (const q of ["", "?wer=meine", "?erledigt=1", "?erledigt=nur", "?wer=meine&erledigt=1&checklisten=1"])
      expect(placeTaskHref("/projekte/p/aufgaben", parsePlaceTaskFilter(Object.fromEntries(new URLSearchParams(q))))).toBe(`/projekte/p/aufgaben${q}`);
  });
});
