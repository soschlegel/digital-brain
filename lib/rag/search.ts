/**
 * Hybride Suche über alle Chunks: Vektor (Kosinus, HNSW) und Volltext
 * (tsvector 'simple'), zusammengeführt per Reciprocal Rank Fusion.
 *
 * Rechte: Der Lesefilter aus lib/access (`readableScope`) steht direkt in
 * beiden SQL-Abfragen — Chunks ohne Leserecht werden nie geladen, es wird
 * nicht nachträglich gefiltert. Alle Eingaben gehen als Parameter an
 * Postgres (Prisma.sql), nie als zusammengesetzter SQL-Text.
 */
import { Prisma } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { listVisibleProjects, scopeOfViews, type Actor } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { tagKey } from "@/lib/tags/normalize";
import { remarkTargets } from "@/lib/tasks/remark-text";
import { formatClock } from "@/lib/transcription/format";

import { embedQuery, toVectorLiteral } from "./embedder";
import { makeSnippet, queryTokens, toTsQuery } from "./query";
import { reciprocalRankFusion } from "./rrf";
import { getSource, hasSource, type SourceDescription, type SourceType } from "./sources";

export const SOURCE_TYPES = ["NOTE", "FILE", "DIAGRAM", "REPO", "BOOKMARK"] as const satisfies readonly SourceType[];

export const searchInput = z.object({
  query: z.string().trim().min(1, "Suchbegriff fehlt.").max(500, "Suchanfrage ist zu lang."),
  projectId: z.string().min(1).optional(),
  topicId: z.string().min(1).optional(),
  sourceTypes: z.array(z.enum(SOURCE_TYPES)).optional(),
  /** Diese Projekte auslassen (z. B. ausgeblendete). */
  excludeProjectIds: z.array(z.string().min(1).max(100)).max(10_000).optional(),
  /**
   * Filter „Archiv einschließen“ aus: archivierte Projekte, archivierte Topics
   * (Regel 7a) und einzeln archivierte Notizen/Links (7b) auslassen. Standard
   * nein — Archiviertes bleibt auffindbar, die Treffer tragen `archived`.
   */
  excludeArchived: z.boolean().default(false),
  /** Nur Quellen mit ALLEN diesen Stichworten (Schlüssel oder Schreibweise, lib/tags). */
  tags: z.array(z.string().min(1).max(200)).max(10).optional(),
  limit: z.number().int().min(1).max(50).default(10),
});
export type SearchInput = z.input<typeof searchInput>;

export type SearchHit = {
  chunkId: string;
  sourceType: SourceType;
  sourceId: string;
  /** Titel der Quelle (Notiztitel, Dateiname mit Ordner). */
  title: string;
  /** Link in die Web-Oberfläche. */
  href: string;
  projectId: string;
  topicId: string | null;
  /** Ausschnitt aus dem Chunk (um den ersten Treffer eines Suchworts). */
  snippet: string;
  /** Vollständiger Chunk-Text (für KI-Clients). */
  content: string;
  position: {
    /** Reihenfolge innerhalb der Quelle (0, 1, …). */
    index: number;
    heading?: string[];
    lineStart?: number;
    lineEnd?: number;
    page?: number;
    /** Stelle im Transkript einer Audio-/Videodatei (Sekunden). */
    time?: number;
  };
  /** RRF-Score (höher = besser) und Ränge in den Einzellisten. */
  score: number;
  vectorRank: number | null;
  textRank: number | null;
  /** Kosinus-Ähnlichkeit zur Anfrage, falls über die Bedeutung gefunden (Einstufung: lib/rag/relevance.ts). */
  similarity: number | null;
  /** Fundstelle in der Anmerkung zu einer Aufgabe der Notiz (`href` führt dann zur Aufgabe); taskId null = verwaist. */
  remark?: { taskId: string | null; taskText: string };
  /** Projekt, Topic oder die Quelle selbst archiviert (Regel 7/7a/7b) — Anzeigen stellen solche Treffer nach hinten. */
  archived: boolean;
};

export type SearchResult = {
  /** Beste zuerst, höchstens `limit`. */
  hits: SearchHit[];
  /**
   * Nur Wortsuche: Das Embedding der Anfrage ist gescheitert oder kam nicht
   * rechtzeitig, die Treffer stammen allein aus dem Volltext. Jede Anzeige
   * sagt das dazu — sonst hielte man „keine Treffer“ für das ganze Ergebnis.
   */
  textOnly: boolean;
};

export type SearchDeps = {
  /** Nur für Tests: Anfrage-Embedding ersetzen. */
  embedQuery?: (query: string) => Promise<number[]>;
  /** Nur für Tests: Zeitgrenze statt EMBED_TIMEOUT_MS. */
  embedTimeoutMs?: number;
  /** Nur für Tests: Mindest-Ähnlichkeit statt SEARCH_MIN_SIMILARITY. */
  minSimilarity?: number;
};

/**
 * Mindest-Kosinus-Ähnlichkeit für Vektortreffer (Umgebung
 * SEARCH_MIN_SIMILARITY, Standard 0,80; 0 = aus). Ohne Schwelle liefert die
 * Vektorsuche für JEDE Anfrage die nächsten Nachbarn, auch für völlig
 * unpassende. e5-Kosinuswerte liegen eng beieinander: Gemessen mit dem
 * echten Modell an deutschen Beispielen (docs/komponenten/rag-suche.md)
 * lagen passende Anfrage/Abschnitt-Paare bei 0,82–0,90, unpassende Anfragen
 * beim besten Abschnitt bei 0,72–0,81. 0,80 verwirft den Großteil der
 * unpassenden und lässt den passenden Abstand — vorsichtig gewählt; der
 * Volltext findet exakte Wörter unabhängig davon.
 */
export function minSimilarity(env: Record<string, string | undefined> = process.env): number {
  const v = Number(env.SEARCH_MIN_SIMILARITY);
  return Number.isFinite(v) && v >= 0 && v < 1 && env.SEARCH_MIN_SIMILARITY?.trim() ? v : 0.8;
}

/**
 * So lange wartet eine Suche höchstens auf das Embedding der Anfrage. Gemessen
 * (Entwicklungsrechner): mit geladenem Modell im Median 8 ms, höchstens
 * 160 ms; das erste Laden je Prozess gut 2 s, auf kleinen Servern mehr. 1,5 s
 * lassen einem geladenen Modell auch unter Last reichlich Luft und halten die
 * erste Suche nach einem Neustart kurz.
 */
const EMBED_TIMEOUT_MS = 1500;

/**
 * Anfrage-Vektor als pgvector-Literal — oder null (protokolliert), wenn das
 * Embedding scheitert oder die Zeitgrenze reißt. Wirft nie: Der Volltext darf
 * nicht am Modell hängen. Ein zu langsamer Aufruf wird nicht abgebrochen; das
 * Modell lädt im Hintergrund fertig und steht der nächsten Suche bereit
 * (getExtractor merkt sich das laufende Laden je Prozess).
 */
async function queryVector(query: string, deps: SearchDeps): Promise<string | null> {
  const limitMs = deps.embedTimeoutMs ?? EMBED_TIMEOUT_MS;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`[suche] Embedding der Anfrage nach ${limitMs} ms nicht fertig — nur Wortsuche.`);
      resolve(null);
    }, limitMs);
  });
  // Fängt auch einen Fehler nach Ablauf der Grenze (sonst unhandledRejection).
  const embedded = (async () => toVectorLiteral(await (deps.embedQuery ?? embedQuery)(query)))().catch((err: unknown) => {
    console.error("[suche] Embedding der Anfrage fehlgeschlagen — nur Wortsuche:", err);
    return null;
  });
  try {
    return await Promise.race([embedded, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Kandidaten je Einzelliste vor der Fusion. */
const CANDIDATES = 50;
/** Höchstens so viele Treffer je Quelle in der Ergebnisliste. */
const MAX_PER_SOURCE = 3;

type ChunkRow = {
  id: string;
  sourceType: SourceType;
  sourceId: string;
  sourcePath: string | null;
  projectId: string;
  topicId: string | null;
  position: number;
  content: string;
  metadata: Prisma.JsonValue;
};

/**
 * Sucht in allem, was der Akteur lesen darf. Optional eingeschränkt auf ein
 * Projekt, ein Topic und Quellarten. Fällt das Embedding aus, kommen die
 * Volltext-Treffer allein (`textOnly`).
 */
export async function search(actor: Actor, raw: SearchInput, deps: SearchDeps = {}): Promise<SearchResult> {
  const input = searchInput.parse(raw);
  // Wie readableScope (dieselben Sichten, je Darstellung gemerkt), dazu der Archiv-Zustand der Orte.
  const views = (await listVisibleProjects(actor)).filter((v) => !input.projectId || v.project.id === input.projectId);
  const scope = scopeOfViews(views);
  if (scope.projectIds.length === 0 && scope.topicIds.length === 0) return { hits: [], textOnly: false };
  const archivedProjects = new Set(views.filter((v) => v.archived).map((v) => v.project.id));
  const archivedTopics = new Set(views.flatMap((v) => [...v.archivedTopicIds]));
  const types = input.sourceTypes?.length ? input.sourceTypes.filter(hasSource) : SOURCE_TYPES.filter(hasSource);
  if (types.length === 0) return { hits: [], textOnly: false };

  const conditions: Prisma.Sql[] = [
    // Lesefilter (Bedeutung wie readableWhere): Projekt lesbar und Topic nicht
    // verborgen — oder Topic einzeln lesbar.
    Prisma.sql`(("projectId" = ANY(${scope.projectIds}::text[]) AND ("topicId" IS NULL OR NOT ("topicId" = ANY(${scope.hiddenTopicIds}::text[])))) OR "topicId" = ANY(${scope.topicIds}::text[]))`,
    Prisma.sql`"sourceType"::text = ANY(${types}::text[])`,
  ];
  if (input.projectId) conditions.push(Prisma.sql`"projectId" = ${input.projectId}`);
  if (input.topicId) conditions.push(Prisma.sql`"topicId" = ${input.topicId}`);
  if (input.excludeProjectIds?.length) conditions.push(Prisma.sql`NOT ("projectId" = ANY(${input.excludeProjectIds}::text[]))`);
  if (input.excludeArchived) {
    // Archivierte Orte über die (wenigen) Ids aus den Sichten; einzeln archivierte
    // Notizen/Links über die Quelle selbst (Primärschlüssel, je Kandidat ein
    // Index-Treffer) — so bleibt der Chunk unverändert, Archivieren bettet
    // nichts neu ein, und der HNSW-Weg filtert wie bisher iterativ.
    conditions.push(Prisma.sql`NOT ("projectId" = ANY(${[...archivedProjects]}::text[]))`);
    conditions.push(Prisma.sql`("topicId" IS NULL OR NOT ("topicId" = ANY(${[...archivedTopics]}::text[])))`);
    conditions.push(
      Prisma.sql`NOT ("sourceType" = 'NOTE' AND EXISTS (SELECT 1 FROM "Note" an WHERE an."id" = "Chunk"."sourceId" AND an."archivedAt" IS NOT NULL))`,
      Prisma.sql`NOT ("sourceType" = 'BOOKMARK' AND EXISTS (SELECT 1 FROM "Bookmark" ab WHERE ab."id" = "Chunk"."sourceId" AND ab."archivedAt" IS NOT NULL))`,
    );
  }
  // Stichwort-Filter: je Stichwort eine Zuordnung an derselben Quelle. Leserecht
  // steht schon oben (der Chunk liegt am Ort seiner Quelle).
  for (const key of new Set((input.tags ?? []).map(tagKey).filter(Boolean))) {
    conditions.push(
      Prisma.sql`EXISTS (SELECT 1 FROM "SourceTag" st WHERE st."sourceType" = "Chunk"."sourceType" AND st."sourceId" = "Chunk"."sourceId" AND st."key" = ${key})`,
    );
  }
  const where = Prisma.join(conditions, " AND ");

  const tokens = queryTokens(input.query);
  const tsq = toTsQuery(tokens);
  // Kosinus-Abstand = 1 − Ähnlichkeit (Vektoren sind normalisiert).
  const maxDistance = 1 - (deps.minSimilarity ?? minSimilarity());

  /** Vektortreffer; null = Embedding ausgefallen (Fehler der Datenbank werfen weiter). */
  const searchVectors = async (): Promise<Array<{ id: string; distance: number }> | null> => {
    const vec = await queryVector(input.query, deps);
    if (vec === null) return null;
    return prisma.$transaction(async (tx) => {
      // Gefilterte HNSW-Suche: iterativ weitersuchen, bis genug Treffer den
      // Filter passieren (pgvector ≥ 0.8), statt nach ef_search abzubrechen.
      // 200 statt 100: Mit 100 fehlten im Messbestand selten, aber dann fast alle
      // nahen Treffer einer Anfrage; kostet je Suche etwa 1 ms.
      await tx.$executeRaw`SET LOCAL hnsw.ef_search = 200`;
      await tx.$executeRaw`SET LOCAL hnsw.iterative_scan = relaxed_order`;
      // Der Archiv-Filter treibt die geschätzten Kosten über die Schwelle für die
      // Übersetzung zur Laufzeit (JIT); sie dauerte gemessen gut 200 ms bei 4 ms
      // eigentlicher Arbeit (docs/komponenten/rag-suche.md, scripts/measure-search.ts).
      await tx.$executeRaw`SET LOCAL jit = off`;
      const rows = await tx.$queryRaw<Array<{ id: string; distance: number }>>`
        SELECT "id", ("embedding" <=> ${vec}::vector) AS "distance" FROM "Chunk"
        WHERE "embedding" IS NOT NULL AND ${where} AND ("embedding" <=> ${vec}::vector) <= ${maxDistance}
        ORDER BY "embedding" <=> ${vec}::vector
        LIMIT ${CANDIDATES}`;
      return rows;
    });
  };

  // Der Volltext startet sofort, neben dem Embedding.
  const [vectorResult, textIds] = await Promise.all([
    searchVectors(),
    tsq
      ? prisma
          .$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "Chunk", to_tsquery('simple', ${tsq}) AS q
            WHERE "tsv" @@ q AND ${where}
            ORDER BY ts_rank_cd("tsv", q) DESC, "id"
            LIMIT ${CANDIDATES}`
          .then((rows) => rows.map((r) => r.id))
      : Promise.resolve<string[]>([]),
  ]);

  const textOnly = vectorResult === null;
  const vectorRows = vectorResult ?? [];
  const similarityOf = new Map(vectorRows.map((r) => [r.id, 1 - Number(r.distance)]));
  const fused = reciprocalRankFusion([vectorRows.map((r) => r.id), textIds]);
  if (fused.length === 0) return { hits: [], textOnly };

  const rows = await prisma.$queryRaw<ChunkRow[]>`
    SELECT "id", "sourceType", "sourceId", "sourcePath", "projectId", "topicId", "position", "content", "metadata"
    FROM "Chunk" WHERE "id" = ANY(${fused.map((f) => f.id)}::text[])`;
  const byId = new Map(rows.map((r) => [r.id, r]));

  // Je Quelle (bei Quellen mit Pfaden, z. B. Repos: je Datei) höchstens
  // MAX_PER_SOURCE Treffer, dann auf limit kürzen.
  const perSource = new Map<string, number>();
  const picked: Array<{ row: ChunkRow; score: number; ranks: Array<number | null> }> = [];
  for (const f of fused) {
    const row = byId.get(f.id);
    if (!row) continue;
    const key = `${row.sourceType}:${row.sourceId}:${row.sourcePath ?? ""}`;
    const n = perSource.get(key) ?? 0;
    if (n >= MAX_PER_SOURCE) continue;
    perSource.set(key, n + 1);
    picked.push({ row, score: f.score, ranks: f.ranks });
    if (picked.length >= input.limit) break;
  }

  // Titel und Links über die Registry (aktuelle Namen und Adressen), je Quellart gleichzeitig.
  const sourceTypes = [...new Set(picked.map((p) => p.row.sourceType))];
  const described = await Promise.all(
    sourceTypes.map((type) => getSource(type).describe(picked.filter((p) => p.row.sourceType === type).map((p) => p.row.sourceId))),
  );
  const descriptions = new Map<string, Map<string, SourceDescription>>(sourceTypes.map((type, i) => [type, described[i]]));

  const hits: SearchHit[] = [];
  for (const { row, score, ranks } of picked) {
    const desc = descriptions.get(row.sourceType)?.get(row.sourceId);
    if (!desc) continue; // Quelle gerade gelöscht
    const meta = (row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? row.metadata : {}) as Record<string, unknown>;
    const provider = getSource(row.sourceType);
    const shown = provider.describeChunk ? provider.describeChunk(desc, { sourcePath: row.sourcePath, metadata: meta }) : desc;
    hits.push({
      chunkId: row.id,
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      title: shown.title,
      href: shown.href,
      projectId: row.projectId,
      topicId: row.topicId,
      snippet: makeSnippet(row.content, tokens),
      content: row.content,
      position: {
        index: row.position,
        ...(Array.isArray(meta.heading) ? { heading: meta.heading.map(String) } : {}),
        ...(typeof meta.lineStart === "number" ? { lineStart: meta.lineStart, lineEnd: typeof meta.lineEnd === "number" ? meta.lineEnd : meta.lineStart } : {}),
        ...(typeof meta.page === "number" ? { page: meta.page } : {}),
        ...(typeof meta.time === "number" ? { time: meta.time } : {}),
      },
      score,
      vectorRank: ranks[0],
      textRank: ranks[1],
      similarity: similarityOf.get(row.id) ?? null,
      archived: archivedProjects.has(row.projectId) || (row.topicId !== null && archivedTopics.has(row.topicId)) || desc.archived === true,
    });
  }
  // Abschnitte aus Anmerkungen zu Aufgaben führen zur Aufgabe statt zur Notiz.
  const notes = hits.filter((h) => h.sourceType === "NOTE");
  const targets = await remarkTargets(notes.map((h) => ({ noteId: h.sourceId, noteHref: h.href, heading: h.position.heading })));
  notes.forEach((h, i) => {
    const t = targets[i];
    if (!t) return;
    h.href = t.href;
    h.remark = { taskId: t.taskId, taskText: t.taskText };
  });
  return { hits, textOnly };
}

/** Lesbare Positionsangabe, z. B. „Kapitel › Abschnitt“, „Zeilen 10–42“, „Seite 3“. */
export function formatPosition(p: SearchHit["position"]): string | null {
  const parts: string[] = [];
  if (p.heading?.length) parts.push(p.heading.join(" › "));
  if (p.page !== undefined) parts.push(`Seite ${p.page}`);
  if (p.time !== undefined) parts.push(`Transkript bei ${formatClock(p.time)}`);
  if (p.lineStart !== undefined) parts.push(p.lineEnd && p.lineEnd !== p.lineStart ? `Zeilen ${p.lineStart}–${p.lineEnd}` : `Zeile ${p.lineStart}`);
  return parts.length ? parts.join(" · ") : null;
}
