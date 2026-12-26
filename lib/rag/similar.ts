/**
 * „Ähnliches“: zu einer Quelle (Notiz, Datei, Link, Grafik) die ähnlichsten
 * anderen Quellen — über die SCHON GESPEICHERTEN Vektoren ihrer Abschnitte,
 * ohne Modellaufruf. Beschreibung: docs/komponenten/aehnliches.md.
 *
 * Rechte: Die Quelle selbst prüft `requireContentRole(…, "VIEWER")`
 * (lib/access); die Nachbarn filtert `readableScope` direkt im SQL wie in
 * der Suche — Abschnitte ohne Leserecht werden nie geladen, Titel fremder
 * Orte erscheinen so nie. Alle Eingaben als Parameter (Prisma.sql).
 */
import { Prisma } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { listVisibleProjects, requireContentRole, scopeOfViews, type Actor } from "@/lib/access";
import { NotFoundError } from "@/lib/errors";
import { SUMMARY_HEADING } from "@/lib/llm/summary-index";
import { hiddenProjectIds } from "@/lib/navigation/hidden";
import { prisma } from "@/lib/prisma";

import { pickSimilar, SIMILAR_DEFAULT_LIMIT, SIMILAR_MAX_LIMIT, SIMILAR_MIN, similarKey, type NeighborRow } from "./similar-pick";
import { getSource, type SourceType } from "./sources";

/** Quellarten mit „Ähnliches“ — als Quelle und als Ziel. Repos nicht: Code-Dateien sind keine „Einträge“. */
export const SIMILAR_SOURCE_TYPES = ["NOTE", "FILE", "BOOKMARK", "DIAGRAM"] as const satisfies readonly SourceType[];
export type SimilarSourceType = (typeof SIMILAR_SOURCE_TYPES)[number];

export const similarInput = z.object({
  type: z.enum(SIMILAR_SOURCE_TYPES),
  id: z.string().trim().min(1).max(100),
  limit: z.number().int().min(1).max(SIMILAR_MAX_LIMIT).default(SIMILAR_DEFAULT_LIMIT),
});
export type SimilarInput = z.input<typeof similarInput>;

export type SimilarItem = {
  sourceType: SimilarSourceType;
  sourceId: string;
  /** Titel der Quelle (Nutzereingabe — nur als Text ausgeben). */
  title: string;
  href: string;
  projectId: string;
  topicId: string | null;
  /** „Projekt › Topic“. */
  place: string;
  /** Bester Kosinus-Wert zweier Abschnitte. */
  similarity: number;
  /** Ort archiviert bzw. von der Person ausgeblendet — steht hinten, gekennzeichnet. */
  archived: boolean;
  hidden: boolean;
};

/**
 * `pending`: Quelle noch nicht (fertig) indexiert — später noch einmal
 * fragen. `unavailable`: nicht indexierbar oder Fehler — es kommt nichts.
 * `ready`: fertig (Liste kann leer sein).
 */
export type SimilarResult = { state: "pending" | "ready" | "unavailable"; items: SimilarItem[] };

export type SimilarDeps = { /** Nur für Tests. */ min?: number };

/** Höchstens so viele Abschnitte der Quelle fragen nach Nachbarn (Anfang trägt meist das Thema). */
const SOURCE_CHUNKS = 8;
/** Nachbarn je Abschnitt (HNSW, LIMIT). */
const NEIGHBORS_PER_CHUNK = 20;

/**
 * Ähnliche Quellen für den Akteur. Wirft NotFoundError, wenn die Quelle fehlt
 * oder unsichtbar ist (403, wenn sichtbar ohne Leserecht — wie lib/access).
 */
export async function findSimilar(actor: Actor, raw: SimilarInput, deps: SimilarDeps = {}): Promise<SimilarResult> {
  const input = similarInput.parse(raw);
  const provider = getSource(input.type);
  const sourceScope = await provider.scope(input.id);
  if (!sourceScope) throw new NotFoundError();
  await requireContentRole(actor, sourceScope, "VIEWER");

  const status = await prisma.indexStatus.findUnique({ where: { sourceType_sourceId: { sourceType: input.type, sourceId: input.id } }, select: { state: true } });
  // Ohne Zeile: gerade angelegt, der Status kommt nach dem COMMIT — wie „wartet“.
  if (!status || status.state === "PENDING") return { state: "pending", items: [] };
  if (status.state !== "INDEXED") return { state: "unavailable", items: [] };

  const views = await listVisibleProjects(actor);
  const scope = scopeOfViews(views);
  if (scope.projectIds.length === 0 && scope.topicIds.length === 0) return { state: "ready", items: [] };

  const rows = await neighborRows(input.type, input.id, scope);
  if (rows.length === 0) return { state: "ready", items: [] };

  // Schon verbunden (Verweis in die eine oder andere Richtung, auch eigene
  // Anhänge einer Notiz): steht in der Notiz bzw. unter „Verwendet in“ — kein Hinweis nötig.
  const [linked, remarkLinks] = await Promise.all([
    prisma.noteReference.findMany({
      // Verweisziele sind genau die Arten von „Ähnliches“ (NoteReferenceTarget).
      where: { OR: [{ targetType: input.type, targetId: input.id }, ...(input.type === "NOTE" ? [{ noteId: input.id }] : [])] },
      select: { noteId: true, targetType: true, targetId: true },
      take: 1000,
    }),
    // Verweise aus Anmerkungen zu Aufgaben zählen für ihre Notiz.
    prisma.taskRemarkReference.findMany({
      where: { OR: [{ targetType: input.type, targetId: input.id }, ...(input.type === "NOTE" ? [{ remark: { noteId: input.id } }] : [])] },
      select: { targetType: true, targetId: true, remark: { select: { noteId: true } } },
      take: 1000,
    }),
  ]);
  const exclude = new Set<string>();
  for (const r of [...linked, ...remarkLinks.map((l) => ({ ...l, noteId: l.remark.noteId }))]) {
    if (r.targetId === input.id && r.targetType === input.type) exclude.add(similarKey("NOTE", r.noteId));
    if (input.type === "NOTE" && r.noteId === input.id) exclude.add(similarKey(r.targetType, r.targetId));
  }

  const byProject = new Map(views.map((v) => [v.project.id, v]));
  const [hidden, archivedEntries] = await Promise.all([hiddenProjectIds(actor.userId), archivedEntryKeys(rows)]);
  const rowOf = new Map(rows.map((r) => [similarKey(r.sourceType, r.sourceId), r]));
  // Hinten und gekennzeichnet: archiviertes Projekt, archiviertes Topic (Regel 7a), archivierter Eintrag (7b) oder ausgeblendet.
  const archivedPlace = (projectId: string, topicId: string | null) =>
    byProject.get(projectId)?.archived === true || (topicId !== null && byProject.get(projectId)?.archivedTopicIds.has(topicId) === true);
  const quietRow = (k: string) => {
    const r = rowOf.get(k);
    return !!r && (archivedPlace(r.projectId, r.topicId) || archivedEntries.has(k) || hidden.has(r.projectId));
  };

  const picked = pickSimilar(rows, {
    self: { sourceType: input.type, sourceId: input.id },
    exclude,
    min: deps.min ?? SIMILAR_MIN,
    // Etwas mehr holen: eine eben gelöschte oder verschobene Quelle fällt beim Beschreiben weg.
    limit: input.limit + 3,
    quiet: (c) => quietRow(similarKey(c.sourceType, c.sourceId)),
  });
  if (picked.length === 0) return { state: "ready", items: [] };

  const types = [...new Set(picked.map((p) => p.sourceType as SimilarSourceType))];
  const described = new Map(
    await Promise.all(types.map(async (t) => [t, await getSource(t).describe(picked.filter((p) => p.sourceType === t).map((p) => p.sourceId))] as const)),
  );
  const readable = (projectId: string, topicId: string | null) =>
    (scope.projectIds.includes(projectId) && (topicId === null || !scope.hiddenTopicIds.includes(topicId))) || (topicId !== null && scope.topicIds.includes(topicId));

  const items: SimilarItem[] = [];
  for (const p of picked) {
    const type = p.sourceType as SimilarSourceType;
    const desc = described.get(type)?.get(p.sourceId);
    // Gelöscht, oder inzwischen an einem Ort ohne Leserecht (zweite Sicherung neben dem SQL).
    if (!desc || !readable(desc.projectId, desc.topicId)) continue;
    const view = byProject.get(desc.projectId);
    const topic = desc.topicId ? view?.topics.find((t) => t.id === desc.topicId) : null;
    items.push({
      sourceType: type,
      sourceId: p.sourceId,
      title: desc.title,
      href: desc.href,
      projectId: desc.projectId,
      topicId: desc.topicId,
      place: view ? (topic ? `${view.project.name} › ${topic.name}` : view.project.name) : "",
      similarity: Math.round(p.similarity * 1000) / 1000,
      archived: archivedPlace(desc.projectId, desc.topicId) || desc.archived === true,
      hidden: hidden.has(desc.projectId),
    });
    if (items.length >= input.limit) break;
  }
  return { state: "ready", items };
}

type Scope = { projectIds: string[]; hiddenTopicIds: string[]; topicIds: string[] };

/**
 * Je Abschnitt der Quelle (ohne Kurzfassung, höchstens SOURCE_CHUNKS) die
 * nächsten Abschnitte anderer Quellen über den HNSW-Index (LATERAL, je
 * Abschnitt ein Index-Scan). Der Lesefilter steht im SQL; mit
 * `iterative_scan` sucht der Index weiter, bis genug Zeilen ihn passieren.
 * Die Schwelle gilt erst danach (in pickSimilar) — sonst liefe der Scan bei
 * Quellen ohne Nachbarn bis zur Obergrenze weiter.
 *
 * Abschnitte „Automatische Kurzfassung“ zählen auf beiden Seiten nicht: Ihr
 * gemeinsamer Aufbau („… > Automatische Kurzfassung“, „Stichworte: …“)
 * machte Fremdes einander ähnlich.
 */
/** Schlüssel der einzeln archivierten Notizen und Links unter den Kandidaten (eine Abfrage je Art, nur die Ids). */
async function archivedEntryKeys(rows: ReadonlyArray<{ sourceType: string; sourceId: string }>): Promise<Set<string>> {
  const ids = (t: string) => [...new Set(rows.filter((r) => r.sourceType === t).map((r) => r.sourceId))];
  const [notes, links] = await Promise.all([
    ids("NOTE").length ? prisma.note.findMany({ where: { id: { in: ids("NOTE") }, archivedAt: { not: null } }, select: { id: true } }) : [],
    ids("BOOKMARK").length ? prisma.bookmark.findMany({ where: { id: { in: ids("BOOKMARK") }, archivedAt: { not: null } }, select: { id: true } }) : [],
  ]);
  return new Set([...notes.map((n) => similarKey("NOTE", n.id)), ...links.map((l) => similarKey("BOOKMARK", l.id))]);
}

async function neighborRows(type: SimilarSourceType, id: string, scope: Scope): Promise<Array<NeighborRow & { projectId: string; topicId: string | null }>> {
  const readable = Prisma.sql`((c."projectId" = ANY(${scope.projectIds}::text[]) AND (c."topicId" IS NULL OR NOT (c."topicId" = ANY(${scope.hiddenTopicIds}::text[])))) OR c."topicId" = ANY(${scope.topicIds}::text[]))`;
  const types = [...SIMILAR_SOURCE_TYPES];
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL hnsw.ef_search = 100`;
    await tx.$executeRaw`SET LOCAL hnsw.iterative_scan = relaxed_order`;
    const rows = await tx.$queryRaw<Array<{ sourceType: string; sourceId: string; projectId: string; topicId: string | null; distance: number; minChars: number }>>`
      SELECT n."sourceType"::text AS "sourceType", n."sourceId", n."projectId", n."topicId", n."distance", LEAST(src."chars", n."chars")::int AS "minChars"
      FROM (
        SELECT s."embedding", char_length(s."content") AS "chars" FROM "Chunk" s
        WHERE s."sourceType" = CAST(${type} AS "ChunkSourceType") AND s."sourceId" = ${id} AND s."embedding" IS NOT NULL
          AND COALESCE(s."metadata"->'heading'->>0, '') <> ${SUMMARY_HEADING}
        ORDER BY s."position"
        LIMIT ${SOURCE_CHUNKS}
      ) src
      CROSS JOIN LATERAL (
        SELECT c."sourceType", c."sourceId", c."projectId", c."topicId", (c."embedding" <=> src."embedding") AS "distance", char_length(c."content") AS "chars"
        FROM "Chunk" c
        WHERE c."embedding" IS NOT NULL
          AND ${readable}
          AND c."sourceType"::text = ANY(${types}::text[])
          AND NOT (c."sourceType"::text = ${type} AND c."sourceId" = ${id})
          AND COALESCE(c."metadata"->'heading'->>0, '') <> ${SUMMARY_HEADING}
        ORDER BY c."embedding" <=> src."embedding"
        LIMIT ${NEIGHBORS_PER_CHUNK}
      ) n`;
    return rows.map((r) => ({ sourceType: r.sourceType, sourceId: r.sourceId, projectId: r.projectId, topicId: r.topicId, similarity: 1 - Number(r.distance), minChars: Number(r.minChars) }));
  });
}
