import { randomBytes } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createNote } from "@/lib/content/notes";
import { prisma } from "@/lib/prisma";
import { runIndexJob } from "@/lib/rag/indexing";
import { minSimilarity, search as searchResult } from "@/lib/rag/search";

import { hasTestDb, makeProject, makeUser } from "./helpers";
import { searchHits as search } from "./search-hits";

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

describe.skipIf(!hasTestDb)("Suche ohne Embedding (#130)", () => {
  afterEach(() => vi.restoreAllMocks());

  /** Zwei Notizen: eine mit dem Suchwort, eine ohne; dazu eine mit dem Wort an einem fremden Ort. */
  async function setup() {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const stranger = await makeUser();
    const foreign = await makeProject(stranger.user.id);
    const otherText = { title: "Rezept", content: "Äpfel schälen und backen." };
    // Das Wortbeutel-„Embedding“ hat nur 384 Fächer: Fällt das Zufallswort in ein Fach der
    // Notiz ohne Suchwort, läge diese in der Vektorsuche vorn (so am 29.12.2026 in der
    // GitHub-Prüfung). Deshalb ein Wort ohne Überschneidung wählen.
    const otherVector = fakeVector(`${otherText.title} ${otherText.content}`);
    let word: string;
    do {
      word = `brennwert${randomBytes(3).toString("hex")}`;
    } while (fakeVector(word).some((x, i) => x > 0 && otherVector[i] > 0));
    const hit = await createNote(actor, { projectId: project.id, title: "Heizung", content: `Der ${word} Kessel steht im Keller.` });
    const other = await createNote(actor, { projectId: project.id, ...otherText });
    const secret = await createNote(stranger.actor, { projectId: foreign.id, title: "Fremd", content: `Auch hier ein ${word}.` });
    for (const n of [hit, other, secret]) await runIndexJob("NOTE", n.id, { embed: fakeEmbed });
    return { actor, word, hit, other };
  }

  it("Embedding wirft: Volltext-Treffer mit Kennzeichen, protokolliert, Rechtefilter gilt", async () => {
    const { actor, word, hit } = await setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = async (): Promise<number[]> => {
      throw new Error("Modell fehlt");
    };
    const res = await searchResult(actor, { query: word }, { embedQuery: failing });
    expect(res.textOnly).toBe(true);
    expect(res.hits.map((h) => [h.sourceId, h.vectorRank, h.textRank, h.similarity])).toEqual([[hit.id, null, 1, null]]);
    expect(log).toHaveBeenCalledTimes(1);
    // Ohne Worttreffer: leer, aber als Wortsuche gekennzeichnet.
    expect(await searchResult(actor, { query: `nirgends${word}` }, { embedQuery: failing })).toEqual({ hits: [], textOnly: true });
    // Ein unbrauchbarer Vektor zählt ebenso als Ausfall.
    expect((await searchResult(actor, { query: word }, { embedQuery: async () => [1, 2] })).textOnly).toBe(true);
  });

  it("Embedding hängt: nach der Zeitgrenze nur Volltext; ein später Fehler bleibt folgenlos", async () => {
    const { actor, word, hit } = await setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let fail!: (err: Error) => void;
    const res = await searchResult(actor, { query: word }, { embedQuery: () => new Promise((_, reject) => (fail = reject)), embedTimeoutMs: 50 });
    expect(res.textOnly).toBe(true);
    expect(res.hits.map((h) => h.sourceId)).toEqual([hit.id]);
    expect(warn).toHaveBeenCalledTimes(1);
    fail(new Error("Laden abgebrochen"));
    await new Promise((r) => setImmediate(r));
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("Normalfall: beide Listen verschmolzen, kein Kennzeichen", async () => {
    const { actor, word, hit, other } = await setup();
    // Ohne Schwelle liefert die Vektorsuche beide Notizen, der Volltext nur eine: sie steht vorn.
    const res = await searchResult(actor, { query: word }, { embedQuery, minSimilarity: 0 });
    expect(res.textOnly).toBe(false);
    expect(res.hits.map((h) => [h.sourceId, h.vectorRank, h.textRank])).toEqual([
      [hit.id, 1, 1],
      [other.id, 2, null],
    ]);
    expect(res.hits[0].score).toBeCloseTo(2 / 61);
    expect(res.hits[1].score).toBeCloseTo(1 / 62);
  });
});
