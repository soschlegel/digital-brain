import { describe, expect, it } from "vitest";

import { activeSearchFilters } from "@/lib/rag/filter-summary";

describe("activeSearchFilters", () => {
  it("Standard (alle Orte, mit Archiv, alle Quellarten) ist kein Filter", () => {
    expect(activeSearchFilters({ project: null, topic: null, includeArchive: true, types: [] })).toEqual([]);
  });

  it("nennt Ort, „ohne Archiv“ und Quellarten in dieser Reihenfolge", () => {
    expect(activeSearchFilters({ project: "Haushalt", topic: "Versicherungen", includeArchive: false, types: ["Notizen", "Links"] })).toEqual([
      "Haushalt › Versicherungen",
      "ohne Archiv",
      "Notizen, Links",
    ]);
  });

  it("Projekt ohne Topic: nur der Projektname", () => {
    expect(activeSearchFilters({ project: "Garten", topic: null, includeArchive: true, types: [] })).toEqual(["Garten"]);
  });
});
