import { describe, expect, it } from "vitest";

import { pickSimilar, SHORT_CHARS, SIMILAR_MIN, SIMILAR_MIN_SHORT, similarKey } from "@/lib/rag/similar-pick";

const self = { sourceType: "NOTE", sourceId: "self" };
const row = (sourceId: string, similarity: number, sourceType = "NOTE") => ({ sourceType, sourceId, similarity });

describe("Ähnliches: Auswahl", () => {
  it("Schwelle liegt zwischen gemessenem höchstem Nicht-Doppelten (0,891) und niedrigstem Doppelten (0,902)", () => {
    expect(SIMILAR_MIN).toBeGreaterThan(0.891);
    expect(SIMILAR_MIN).toBeLessThan(0.902);
  });

  it("je Quelle der beste Wert, beste zuerst, höchstens limit", () => {
    const got = pickSimilar([row("a", 0.9), row("b", 0.95), row("a", 0.97), row("c", 0.91), row("d", 0.92)], { self, limit: 3 });
    expect(got.map((g) => [g.sourceId, g.similarity])).toEqual([
      ["a", 0.97],
      ["b", 0.95],
      ["d", 0.92],
    ]);
  });

  it("unter der Schwelle nichts — gemessene fremde und verwandte Werte fallen weg", () => {
    // 0,877 „Ferienbetreuung“ ↔ „Urlaubsantrag“ (fremd), 0,891 „Wochenplan“ ↔ „Kürbissuppe“ (gleicher Bereich), 0,853 gleiches Thema
    expect(pickSimilar([row("a", 0.877), row("b", 0.891), row("c", 0.853)], { self })).toEqual([]);
    // 0,902 und 0,961: fast doppelte Notizen
    expect(pickSimilar([row("a", 0.902), row("b", 0.961)], { self }).map((g) => g.sourceId)).toEqual(["b", "a"]);
  });

  it("ohne die Quelle selbst und ohne ausgeschlossene; gleiche Kennung anderer Art zählt getrennt", () => {
    const got = pickSimilar([row("self", 0.99), row("x", 0.95), row("self", 0.96, "FILE"), row("y", 0.94)], { self, exclude: new Set([similarKey("NOTE", "x")]) });
    expect(got.map((g) => similarKey(g.sourceType, g.sourceId))).toEqual(["FILE:self", "NOTE:y"]);
  });

  it("archivierte bzw. ausgeblendete Orte stehen hinten", () => {
    const got = pickSimilar([row("alt", 0.98), row("neu", 0.91)], { self, quiet: (c) => c.sourceId === "alt" });
    expect(got.map((g) => g.sourceId)).toEqual(["neu", "alt"]);
  });

  it("kurze Abschnitte brauchen die strengere Grenze — gemessene Einzeiler", () => {
    const short = (id: string, similarity: number) => ({ sourceType: "NOTE", sourceId: id, similarity, minChars: 24 });
    // „Das ist ein Test Eintrag“ ↔ „Audio von Sören“ 0,895 und fremde Einzeiler bis 0,911: nichts.
    expect(pickSimilar([short("fremd", 0.895), short("fremd2", 0.911), short("verwandt", 0.923)], { self })).toEqual([]);
    // Derselbe Gedanke (0,942–0,962) bleibt.
    expect(pickSimilar([short("gleich", 0.942), short("fremd", 0.911)], { self }).map((c) => c.sourceId)).toEqual(["gleich"]);
    // Lange Abschnitte: unverändert die normale Grenze.
    expect(pickSimilar([{ sourceType: "NOTE", sourceId: "lang", similarity: 0.9, minChars: 900 }], { self }).map((c) => c.sourceId)).toEqual(["lang"]);
    expect(SIMILAR_MIN_SHORT).toBeGreaterThan(0.923);
    expect(SIMILAR_MIN_SHORT).toBeLessThan(0.942);
    expect(SHORT_CHARS).toBeGreaterThan(24);
  });

  it("ungültige Werte zählen nicht", () => {
    expect(pickSimilar([row("a", Number.NaN)], { self, min: 0 })).toEqual([]);
  });
});
