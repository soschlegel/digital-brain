import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createNote } from "@/lib/content/notes";
import { prisma } from "@/lib/prisma";
import { runIndexJob } from "@/lib/rag/indexing";
import { minSimilarity, search } from "@/lib/rag/search";

import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Wortbeutel-„Embedding“ wie in content-rag.db.test.ts (ohne Modell). */
function fakeVector(text: string): number[] {
  const v = new Array<number>(384).fill(0);
  for (const w of text.toLowerCase().replace(/^(query|passage): /, "").match(/[\p{L}\p{N}]+/gu) ?? []) {
    let h = 7;
    for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    v[h % 384] += 1;
  }
  const n = Math.hypot(...v);
  if (n === 0) {
    v[0] = 1;
    return v;
  }
  return v.map((x) => x / n);
}
const fakeEmbed = async (texts: string[]) => texts.map(fakeVector);
const embedQuery = async (q: string) => fakeVector(q);

describe("Suche: Schwelle und Titel", () => {
  it("Schwelle aus der Umgebung, Standard 0,80", () => {
    expect(minSimilarity({})).toBe(0.8);
    expect(minSimilarity({ SEARCH_MIN_SIMILARITY: "0.75" })).toBe(0.75);
    expect(minSimilarity({ SEARCH_MIN_SIMILARITY: "0" })).toBe(0);
    expect(minSimilarity({ SEARCH_MIN_SIMILARITY: "quatsch" })).toBe(0.8);
    expect(minSimilarity({ SEARCH_MIN_SIMILARITY: "1.5" })).toBe(0.8);
  });
});

describe.skipIf(!hasTestDb)("Suche mit Datenbank: Schwelle und Titel", () => {
  it("völlig unpassende Anfrage liefert nichts (ohne Schwelle: beliebige nächste Nachbarn)", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const n = await createNote(actor, { projectId: project.id, title: "Rezept", content: "Äpfel schälen, Zimt und Zucker, bei 180 Grad backen." });
    await runIndexJob("NOTE", n.id, { embed: fakeEmbed });
    const q = `quanten${randomBytes(3).toString("hex")} verschränkung`;
    expect(await search(actor, { query: q, projectId: project.id }, { embedQuery })).toEqual([]);
    // Gegenprobe: Ohne Schwelle liefert die Vektorsuche trotzdem den nächsten Nachbarn.
    const loose = await search(actor, { query: q, projectId: project.id }, { embedQuery, minSimilarity: 0 });
    expect(loose.map((h) => h.sourceId)).toEqual([n.id]);
    // Die Ähnlichkeit kommt mit (Einstufung der Suchseite, lib/rag/relevance.ts).
    expect(loose[0].similarity).toEqual(expect.any(Number));
    expect(loose[0].similarity!).toBeLessThan(0.8);
  });

  it("Titel steht im Volltext (nur im ersten Abschnitt, höher gewichtet)", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const word = `haushaltsbuch${randomBytes(3).toString("hex")}`;
    const titled = await createNote(actor, { projectId: project.id, title: `Mein ${word}`, content: "Einnahmen und Ausgaben im März." });
    const mentioned = await createNote(actor, { projectId: project.id, title: "Notiz", content: `Siehe auch das ${word} vom Februar.` });
    await runIndexJob("NOTE", titled.id, { embed: fakeEmbed });
    await runIndexJob("NOTE", mentioned.id, { embed: fakeEmbed });
    // Vektor aus, damit nur der Volltext zählt.
    const hits = await search(actor, { query: word, projectId: project.id }, { embedQuery, minSimilarity: 0.9999 });
    expect(hits.map((h) => h.sourceId)).toEqual([titled.id, mentioned.id]);
    // Nur über den Wortlaut gefunden: keine Ähnlichkeit.
    expect(hits.map((h) => h.similarity)).toEqual([null, null]);
    const tsv = await prisma.$queryRaw<Array<{ position: number; hasTitle: boolean }>>`
      SELECT "position", "tsv" @@ to_tsquery('simple', ${word}) AS "hasTitle" FROM "Chunk" WHERE "sourceId" = ${titled.id} ORDER BY "position"`;
    expect(tsv[0]).toEqual({ position: 0, hasTitle: true });
  });
});
