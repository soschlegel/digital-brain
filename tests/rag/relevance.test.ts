import { describe, expect, it } from "vitest";

import { hitStrength, keepHits, MEANING_MIN, MEANING_STRONG, meaningMin, splitGroups } from "@/lib/rag/relevance";

const hit = (similarity: number | null, textRank: number | null = null) => ({ similarity, textRank });

describe("Einstufung der Suchtreffer", () => {
  it("Schwellen liegen zwischen den Messwerten (Unsinn ≤ 0,822, Umschreibungen ≥ 0,836)", () => {
    expect(MEANING_MIN).toBeGreaterThan(0.822);
    expect(MEANING_MIN).toBeLessThan(0.836);
    expect(MEANING_STRONG).toBeGreaterThan(MEANING_MIN);
  });

  it("Unsinn (nur Bedeutung, gemessene Werte) wird verworfen", () => {
    for (const s of [0.805, 0.789, 0.812, 0.815, 0.822]) expect(hitStrength(hit(s))).toBe("none");
  });

  it("knappe Umschreibung steht unter „Weniger passend“, deutliche ist passend", () => {
    expect(hitStrength(hit(0.836))).toBe("weak");
    expect(hitStrength(hit(0.845))).toBe("weak");
    expect(hitStrength(hit(0.864))).toBe("strong");
    expect(hitStrength(hit(MEANING_STRONG))).toBe("strong");
  });

  it("ein Treffer mit dem Suchwort im Text ist immer passend, auch ohne oder mit schwacher Bedeutung", () => {
    expect(hitStrength(hit(null, 3))).toBe("strong");
    expect(hitStrength(hit(0.7, 1))).toBe("strong");
  });

  it("ohne Ähnlichkeit und ohne Volltext: verworfen", () => {
    expect(hitStrength(hit(null))).toBe("none");
  });

  it("eigene Untergrenze (z. B. aus SEARCH_MIN_SIMILARITY) gilt", () => {
    expect(hitStrength(hit(0.81), 0.8)).toBe("weak");
    expect(hitStrength(hit(0.79), 0.8)).toBe("none");
  });

  it("Untergrenze: ausdrücklich gesetzte Umgebung vor der Konstante", () => {
    expect(meaningMin({})).toBe(MEANING_MIN);
    expect(meaningMin({ SEARCH_MIN_SIMILARITY: "" })).toBe(MEANING_MIN);
    expect(meaningMin({ SEARCH_MIN_SIMILARITY: "0.75" })).toBe(0.75);
    expect(meaningMin({ SEARCH_MIN_SIMILARITY: "quatsch" })).toBe(MEANING_MIN);
    expect(meaningMin({ SEARCH_MIN_SIMILARITY: "1.5" })).toBe(MEANING_MIN);
  });

  it("keepHits lässt nur Verworfenes weg, Reihenfolge bleibt", () => {
    const hits = [hit(0.9), hit(0.81), hit(null, 2), hit(0.84)];
    expect(keepHits(hits)).toEqual([hits[0], hits[2], hits[3]]);
  });

  it("splitGroups: Gruppe zählt nach ihrem stärksten Treffer, Reihenfolge bleibt", () => {
    const a = { id: "a", best: hit(0.84), more: [hit(0.86)] };
    const b = { id: "b", best: hit(0.84), more: [] };
    const c = { id: "c", best: hit(0.83, 1), more: [] };
    const d = { id: "d", best: hit(0.835), more: [hit(0.84)] };
    const { strong, weak } = splitGroups([a, b, c, d]);
    expect(strong.map((g) => g.id)).toEqual(["a", "c"]);
    expect(weak.map((g) => g.id)).toEqual(["b", "d"]);
  });
});
