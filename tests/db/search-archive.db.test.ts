/**
 * Vollständigkeit der Vektorsuche hinter Filtern (Issue #125): Der HNSW-Index
 * liefert Nachbarn, gefiltert wird erst danach. Findet die Suche einen klar
 * passenden Eintrag auch dann, wenn sehr viele ähnlichere am Filter scheitern
 * (Archiv, Ort, Leserecht)?
 *
 * Bei wenigen Zeilen liest der Planer lieber exakt; ein Fehler zeigte sich
 * dann nie. Diese Datei schaltet deshalb für ihre Verbindungen die anderen
 * Wege aus; die Gegenprobe zeigt, dass damit wirklich der Vektorindex läuft.
 */
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  // Vor dem Laden von lib/prisma, damit es für jede Verbindung dieser Datei gilt.
  if (!process.env.TEST_DATABASE_URL || !process.env.DATABASE_URL) return;
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("options", "-c enable_seqscan=off -c enable_bitmapscan=off -c enable_sort=off");
  process.env.DATABASE_URL = url.toString();
});

import type { Actor } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { toVectorLiteral } from "@/lib/rag/embedder";
import type { SearchInput } from "@/lib/rag/search";

import { hasTestDb, makeProject, makeUser } from "./helpers";
import { searchHits } from "./search-hits";

/** So viele ähnlichere Abschnitte stehen vor dem gesuchten — ein Vielfaches von `ef_search` (200). */
const NEARER = 2000;

/** Eigene Richtung je Lauf: Reste anderer Tests in der Datenbank liegen so nie in der Nähe. */
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const unit = (v: number[]) => {
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
};
const direction = () => unit(Array.from({ length: 384 }, gauss));
const query = direction();
/** Vektor mit ungefähr dieser Kosinus-Ähnlichkeit zur Anfrage. */
const at = (similarity: number) => {
  const other = direction();
  return unit(query.map((x, i) => similarity * x + Math.sqrt(1 - similarity ** 2) * other[i]));
};

describe.skipIf(!hasTestDb)("Vektorsuche: viele ähnlichere Abschnitte scheitern am Filter (#125)", () => {
  let owner: Actor;
  let guest: Actor;
  let busy: { id: string; topics: Array<{ id: string }> };
  let calm: { id: string };
  /** 2000 sehr ähnliche Abschnitte in busy/viel; je ein passender in busy/ziel und calm. */
  let crowd: string;
  let targetInTopic: string;
  let targetInProject: string;

  async function addNote(place: { projectId: string; topicId: string | null }, vectors: number[][]): Promise<string> {
    const note = await prisma.note.create({ data: { ...place, title: "Eintrag", content: "" } });
    for (let i = 0; i < vectors.length; i += 500) {
      const part = vectors.slice(i, i + 500);
      await prisma.$executeRaw`
        INSERT INTO "Chunk" ("id", "sourceType", "sourceId", "projectId", "topicId", "position", "content", "embedding")
        SELECT u."id", 'NOTE', ${note.id}, ${place.projectId}, ${place.topicId}, u."n" + ${i}, 'Abschnitt', u."v"::vector
        FROM unnest(${part.map(() => randomUUID())}::text[], ${part.map(toVectorLiteral)}::text[]) WITH ORDINALITY AS u("id", "v", "n")`;
    }
    return note.id;
  }

  beforeAll(async () => {
    const o = await makeUser();
    const g = await makeUser();
    owner = o.actor;
    guest = g.actor;
    busy = await makeProject(o.user.id, ["viel", "ziel"]);
    calm = await makeProject(o.user.id);
    const [many, target] = busy.topics;
    await prisma.topicMember.create({ data: { topicId: target.id, userId: g.user.id, role: "VIEWER" } });
    crowd = await addNote({ projectId: busy.id, topicId: many.id }, Array.from({ length: NEARER }, () => at(0.97)));
    targetInTopic = await addNote({ projectId: busy.id, topicId: target.id }, [at(0.87)]);
    targetInProject = await addNote({ projectId: calm.id, topicId: null }, [at(0.86)]);
  });

  afterAll(async () => {
    await prisma.project.deleteMany({ where: { id: { in: [busy.id, calm.id] } } });
  });

  beforeEach(async () => {
    await prisma.project.updateMany({ where: { id: { in: [busy.id, calm.id] } }, data: { archivedAt: null } });
    await prisma.topic.updateMany({ where: { projectId: busy.id }, data: { archivedAt: null } });
    await prisma.note.updateMany({ where: { projectId: { in: [busy.id, calm.id] } }, data: { archivedAt: null } });
  });

  /** Gefundene Quellen, nur über die Bedeutung (das Suchwort kommt nirgends vor). */
  async function found(actor: Actor, input: Omit<SearchInput, "query"> = {}): Promise<string[]> {
    const hits = await searchHits(actor, { query: "zzunbekannt", limit: 50, ...input }, { embedQuery: async () => query });
    return [...new Set(hits.map((h) => h.sourceId))];
  }
  const archivedAt = new Date();

  it("Gegenprobe: ohne iteratives Weitersuchen bliebe die Liste leer (der Vektorindex läuft wirklich)", async () => {
    const rows = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL hnsw.ef_search = 200`;
      await tx.$executeRaw`SET LOCAL hnsw.iterative_scan = off`;
      return tx.$queryRaw<unknown[]>`
        SELECT "id" FROM "Chunk" WHERE "embedding" IS NOT NULL AND "projectId" = ${calm.id}
        ORDER BY "embedding" <=> ${toVectorLiteral(query)}::vector LIMIT 50`;
    });
    expect(rows).toEqual([]);
    // Ohne Filter verdecken die ähnlicheren Abschnitte die Ziele: Die Falle ist gestellt.
    expect(await found(owner)).toEqual([crowd]);
  });

  it("ohne Archiv: Aktives wird hinter Archiviertem gefunden (Topic, Notiz, Projekt)", async () => {
    await prisma.topic.update({ where: { id: busy.topics[0].id }, data: { archivedAt } });
    expect((await found(owner, { excludeArchived: true })).sort()).toEqual([targetInTopic, targetInProject].sort());
    await prisma.topic.update({ where: { id: busy.topics[0].id }, data: { archivedAt: null } });

    await prisma.note.update({ where: { id: crowd }, data: { archivedAt } });
    expect((await found(owner, { excludeArchived: true })).sort()).toEqual([targetInTopic, targetInProject].sort());

    await prisma.project.update({ where: { id: busy.id }, data: { archivedAt } });
    expect(await found(owner, { excludeArchived: true })).toEqual([targetInProject]);
  });

  it("umgekehrt: Archiviertes wird am gewählten Ort hinter Aktivem gefunden", async () => {
    await prisma.project.update({ where: { id: calm.id }, data: { archivedAt } });
    expect(await found(owner, { projectId: calm.id })).toEqual([targetInProject]);
    await prisma.topic.update({ where: { id: busy.topics[1].id }, data: { archivedAt } });
    expect(await found(owner, { projectId: busy.id, topicId: busy.topics[1].id })).toEqual([targetInTopic]);
  });

  it("Lesefilter: Wer nur ein Topic lesen darf, findet dort seinen Eintrag hinter Verborgenem", async () => {
    expect(await found(guest)).toEqual([targetInTopic]);
    expect(await found(guest, { excludeArchived: true })).toEqual([targetInTopic]);
  });
});
