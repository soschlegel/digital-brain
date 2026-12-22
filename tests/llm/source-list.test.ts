import { describe, expect, it } from "vitest";

import { groupAnswerSources } from "@/lib/llm/source-list";

const s = (n: number, source: string, title: string, href = `/x/${source}`) => ({ n, title, href, chunkId: `c${n}`, source });

describe("Quellen unter der KI-Antwort", () => {
  it("fasst Abschnitte derselben Quelle zusammen, Nummern bleiben", () => {
    const out = groupAnswerSources([s(1, "NOTE:a", "Vorrat"), s(2, "NOTE:b", "Keller"), s(3, "NOTE:a", "Vorrat"), s(4, "NOTE:a", "Vorrat")]);
    expect(out.map((g) => [g.title, g.refs.map((r) => r.n)])).toEqual([
      ["Vorrat", [1, 3, 4]],
      ["Keller", [2]],
    ]);
  });

  it("jede Nummer behält ihren Sprung an die Stelle; der Titel führt zum besten Abschnitt", () => {
    const out = groupAnswerSources([s(1, "FILE:v", "Video.mp4", "/d/v#t=10"), s(2, "FILE:v", "Video.mp4", "/d/v#t=95")]);
    expect(out).toHaveLength(1);
    expect(out[0].href).toBe("/d/v#t=10");
    expect(out[0].refs).toEqual([
      { n: 1, href: "/d/v#t=10" },
      { n: 2, href: "/d/v#t=95" },
    ]);
  });

  it("verschiedene Dateien eines Repos bleiben getrennt", () => {
    const out = groupAnswerSources([s(1, "REPO:r", "Repo: a.ts"), s(2, "REPO:r", "Repo: b.ts"), s(3, "REPO:r", "Repo: a.ts")]);
    expect(out.map((g) => g.refs.map((r) => r.n))).toEqual([[1, 3], [2]]);
  });

  it("ohne Quellkennung (älterer Server): je Abschnitt ein Eintrag", () => {
    expect(groupAnswerSources([{ n: 1, title: "A", href: "/a", chunkId: "1" }, { n: 2, title: "A", href: "/a", chunkId: "2" }])).toHaveLength(2);
  });
});
