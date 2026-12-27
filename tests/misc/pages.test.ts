/** Blättern in Listen (lib/pages.ts): Adresse, Grenzen, zu hohe Seite, leere Liste. */
import { describe, expect, it } from "vitest";

import { PAGE_MAX, pageRange, parsePage, readPage, withPage, type PageWindow } from "@/lib/pages";

/** Bestand 1…n, wie ihn eine Abfrage mit skip/take liefert; merkt sich die Ausschnitte. */
function source(n: number) {
  const all = Array.from({ length: n }, (_, i) => i + 1);
  const seen: PageWindow[] = [];
  return {
    seen,
    read: async (w: PageWindow) => {
      seen.push(w);
      return { items: all.slice(w.skip, w.skip + w.take), total: n };
    },
  };
}

describe("Seite in der Adresse", () => {
  it("liest tolerant: Kaputtes ist Seite 1, Riesiges wird gekappt", () => {
    for (const v of [undefined, "", "0", "-2", "2.5", "1e3", "x", " 3"]) expect(parsePage(v), String(v)).toBe(1);
    expect(parsePage("7")).toBe(7);
    expect(parsePage(["2", "9"])).toBe(2);
    expect(parsePage("9".repeat(400))).toBe(PAGE_MAX);
  });

  it("setzt die Seite neben die übrigen Filter, Seite 1 fehlt", () => {
    expect(withPage("/x/links?q=a+b&archiv=1", 3)).toBe("/x/links?q=a+b&archiv=1&seite=3");
    expect(withPage("/x/links?q=a&seite=3", 1)).toBe("/x/links?q=a");
    expect(withPage("/x/links?", 1)).toBe("/x/links");
    expect(withPage("/x/dateien?ordner=a%2Fb", 2)).toBe("/x/dateien?ordner=a%2Fb&seite=2");
  });
});

describe("readPage", () => {
  it("liest genau den Ausschnitt, eine Abfrage", async () => {
    const s = source(25);
    const p = await readPage(2, 10, s.read);
    expect(p).toEqual({ items: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20], total: 25, page: 2, pages: 3, size: 10 });
    expect(s.seen).toEqual([{ skip: 10, take: 10 }]);
    expect(pageRange(p)).toEqual({ from: 11, to: 20 });
  });

  it("volle letzte Seite: keine leere dahinter", async () => {
    expect(await readPage(1, 10, source(10).read)).toMatchObject({ pages: 1 });
    expect(await readPage(2, 10, source(20).read)).toMatchObject({ page: 2, pages: 2 });
    expect(await readPage(2, 10, source(11).read)).toMatchObject({ items: [11], page: 2, pages: 2 });
  });

  it("zu hohe Seite zeigt die letzte", async () => {
    const p = await readPage(99, 10, source(25).read);
    expect(p).toMatchObject({ items: [21, 22, 23, 24, 25], page: 3, pages: 3 });
    expect(pageRange(p)).toEqual({ from: 21, to: 25 });
  });

  it("leere Liste: Seite 1 von 1", async () => {
    for (const wanted of [1, 4]) {
      const p = await readPage(wanted, 10, source(0).read);
      expect(p).toEqual({ items: [], total: 0, page: 1, pages: 1, size: 10 });
      expect(pageRange(p)).toEqual({ from: 0, to: 0 });
    }
  });
});
