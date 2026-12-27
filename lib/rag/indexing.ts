/**
 * Indexierung: Job einstellen, Chunks einer Quelle ersetzen, Status führen.
 *
 * Ablauf: Eine Änderung ruft `requestIndex` (nach dem COMMIT) → Job
 * "rag.index" (dedupliziert je Quelle) → Worker: `runIndexJob` lädt die
 * Quelle über die Registry, zieht Text, zerlegt, bettet ein und ersetzt die
 * Chunks der Quelle in EINER Transaktion.
 *
 * Konsistenz:
 * - Löschen und Verschieben ändern die Chunks sofort in der Transaktion der
 *   Änderung (`removeIndex`/`moveIndex`) — Projekt/Topic der Chunks stimmen
 *   also immer, auch bevor der Job läuft (die Suche filtert danach).
 * - Alle Schreibzugriffe auf die Chunks einer Quelle laufen unter einer
 *   Advisory-Sperre je Quelle. Der Job prüft unter dieser Sperre, ob die
 *   Quelle sich seit dem Laden geändert hat, und verwirft dann sein
 *   Ergebnis (ein Folgejob ist schon eingestellt).
 * - Der Job löst beim Start seinen dedupeKey, damit Änderungen WÄHREND des
 *   Laufs einen neuen Job einstellen statt im laufenden aufzugehen.
 */
import { randomUUID } from "node:crypto";

import { Prisma, type ChunkSourceType, type IndexState } from "@/lib/generated/prisma/client";

import { requireContentRole, requireEntryRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { enqueue } from "@/lib/jobs/queue";
import { SUMMARY_HEADING, summaryChunkText } from "@/lib/llm/summary-index";
import { NotFoundError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";
import { publish } from "@/lib/realtime/events";

import { chunkDocument, chunkTranscript, passageText, type TextChunk } from "./chunk";
import { embedPassages, toVectorLiteral } from "./embedder";
import { getSource, type LoadedSource, type SourceType } from "./sources";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Chunks einer Quelle neu aufbauen (lib/rag/index.ts). */
    "rag.index": { sourceType: ChunkSourceType; sourceId: string };
  }
}

declare module "@/lib/realtime/events" {
  interface RealtimeEvents {
    /** Indexierung einer Quelle abgeschlossen (oder gescheitert). */
    "rag.indexed": { sourceType: ChunkSourceType; sourceId: string; state: IndexState };
  }
}

export function indexDedupeKey(sourceType: SourceType, sourceId: string): string {
  return `index:${sourceType}:${sourceId}`;
}

async function lockSource(tx: Db, sourceType: SourceType, sourceId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${indexDedupeKey(sourceType, sourceId)}))`;
}

/**
 * Stellt die (Neu-)Indexierung einer Quelle ein: Status „wartet“ und ein
 * deduplizierter Job. Nach dem COMMIT der Änderung aufrufen (nicht in einer
 * Transaktion: ein dedupeKey-Konflikt würde sie abbrechen).
 */
export async function requestIndex(sourceType: SourceType, sourceId: string, opts: { delayMs?: number } = {}): Promise<void> {
  await prisma.indexStatus.upsert({
    where: { sourceType_sourceId: { sourceType, sourceId } },
    create: { sourceType, sourceId, state: "PENDING" },
    update: { state: "PENDING", message: null },
  });
  // Verzögert (z. B. automatisches Speichern im Editor): Der Job wartet ein
  // wenig; weitere Anfragen in der Zeit gehen über den dedupeKey in ihm auf
  // (er lädt die Quelle erst beim Lauf, also den neuesten Stand).
  const delay = opts.delayMs && opts.delayMs > 0 ? opts.delayMs : 0;
  const job = await enqueue(
    "rag.index",
    { sourceType, sourceId },
    { dedupeKey: indexDedupeKey(sourceType, sourceId), maxAttempts: 3, runAt: delay ? new Date(Date.now() + delay) : undefined },
  );
  if (job.deduplicated && !delay) {
    // Ein noch wartender verzögerter Job soll jetzt laufen (explizites Speichern).
    const pulled = await prisma.job.updateMany({ where: { id: job.id, status: "PENDING", runAt: { gt: new Date() } }, data: { runAt: new Date() } });
    if (pulled.count > 0) await publish("job.enqueued", { jobType: "rag.index" });
  }
}

/** Entfernt Chunks und Status einer Quelle — in der Transaktion, die sie löscht. */
export async function removeIndex(sourceType: SourceType, sourceId: string, db: Db = prisma): Promise<void> {
  await lockSource(db, sourceType, sourceId);
  await db.chunk.deleteMany({ where: { sourceType, sourceId } });
  await db.indexStatus.deleteMany({ where: { sourceType, sourceId } });
  await db.sourceSummary.deleteMany({ where: { sourceType, sourceId } });
  // Erstauswertung und Kalender-Merker der Quelle (lib/insights) — ohne Fremdschlüssel, daher hier.
  await db.sourceInsight.deleteMany({ where: { sourceType, sourceId } });
  await db.sourceCalendarEntry.deleteMany({ where: { sourceType, sourceId } });
  // KI-Vorschläge und ihre Merker (lib/llm/suggest.ts).
  await db.llmSuggestion.deleteMany({ where: { sourceType, sourceId } });
  await db.llmSuggestionMark.deleteMany({ where: { sourceType, sourceId } });
  // Stichworte der Quelle (lib/tags) — ohne Fremdschlüssel auf die Quelle, daher hier.
  await db.sourceTag.deleteMany({ where: { sourceType, sourceId } });
  // Persönliche Wiedervorlagen aller Personen an der Quelle (lib/resurface) — ebenso ohne Fremdschlüssel.
  await db.resurface.deleteMany({ where: { sourceType, sourceId } });
}

/**
 * Setzt Projekt/Topic aller Chunks einer Quelle — in der Transaktion, die
 * sie verschiebt. So greift der Rechtefilter sofort am neuen Ort.
 */
export async function moveIndex(
  sourceType: SourceType,
  sourceId: string,
  target: { projectId: string; topicId: string | null },
  db: Db = prisma,
): Promise<void> {
  await lockSource(db, sourceType, sourceId);
  await db.chunk.updateMany({ where: { sourceType, sourceId }, data: { projectId: target.projectId, topicId: target.topicId } });
  // Stichworte tragen den Ort ebenfalls (Rechtefilter, lib/tags): mit verschieben, sie bleiben an der Quelle.
  await db.sourceTag.updateMany({ where: { sourceType, sourceId }, data: { projectId: target.projectId, topicId: target.topicId } });
}

export type IndexOutcome =
  | { result: "indexed"; chunks: number }
  | { result: "unsupported"; reason: string }
  | { result: "gone" }
  /** Quelle hat sich während des Laufs geändert; ein Folgejob übernimmt. */
  | { result: "stale" };

export type RunIndexOptions = {
  /** Id des laufenden Jobs — sein dedupeKey wird gelöst (siehe oben). */
  jobId?: string;
  signal?: AbortSignal;
  log?: (msg: string) => void;
  /** Nur für Tests: Embeddings ersetzen. */
  embed?: (passages: string[]) => Promise<number[][]>;
  /**
   * Nach dem Laden, vor dem Zerlegen (Worker: Erstauswertung ohne KI und
   * Texterkennung, lib/insights/hook.ts). Läuft vor dem Abschnitt
   * „Automatische Kurzfassung“, damit ein neuer Kurzauszug in DIESEM Lauf in
   * den Index geht. Fehler darin lassen die Indexierung nicht scheitern.
   */
  onLoaded?: (loaded: LoadedSource) => Promise<void>;
};

type PreparedChunk = TextChunk & { vector: number[] };

/** Der eigentliche Index-Lauf (Worker-Handler "rag.index"). */
export async function runIndexJob(sourceType: SourceType, sourceId: string, opts: RunIndexOptions = {}): Promise<IndexOutcome> {
  if (opts.jobId) await prisma.job.update({ where: { id: opts.jobId }, data: { dedupeKey: null } }).catch(() => undefined);
  const provider = getSource(sourceType);
  try {
    // Quellart mit eigenem Index-Lauf (z. B. Repos, dateiweise inkrementell).
    if (provider.index) return await provider.index(sourceId, { signal: opts.signal, log: opts.log, embed: opts.embed });
    const loaded = await provider.load(sourceId);
    if (!loaded) {
      await prisma.$transaction((tx) => removeIndex(sourceType, sourceId, tx));
      return { result: "gone" };
    }
    if (opts.onLoaded) {
      await opts.onLoaded(loaded).catch((err) => opts.log?.(`Erstauswertung übersprungen: ${err instanceof Error ? err.message : String(err)}`));
      opts.signal?.throwIfAborted();
    }

    let prepared: PreparedChunk[] = [];
    let unsupported: string | null = null;
    if ("unsupported" in loaded) {
      unsupported = loaded.unsupported;
    } else {
      const chunks = chunkDocument(loaded.document);
      if (loaded.transcript?.length) chunks.push(...chunkTranscript(loaded.transcript));
      // Automatisch erzeugte Kurzfassung (lib/llm) als eigener, gekennzeichneter Abschnitt.
      const summary = await summaryChunkText(sourceType, sourceId);
      if (summary) chunks.push({ content: summary, heading: [SUMMARY_HEADING] });
      const passages = chunks.map((c) => passageText(loaded.title, c));
      const vectors = await (opts.embed ?? ((p) => embedPassages(p, { signal: opts.signal })))(passages);
      prepared = chunks.map((c, i) => ({ ...c, vector: vectors[i] }));
    }
    opts.signal?.throwIfAborted();

    const outcome = await prisma.$transaction(
      async (tx): Promise<IndexOutcome> => {
        await lockSource(tx, sourceType, sourceId);
        const now = await provider.scope(sourceId, tx);
        if (!now) {
          await removeIndex(sourceType, sourceId, tx);
          return { result: "gone" };
        }
        if (now.updatedAt.getTime() !== loaded.updatedAt.getTime()) return { result: "stale" };
        const status = await tx.indexStatus.findUnique({ where: { sourceType_sourceId: { sourceType, sourceId } } });
        if (status?.sourceUpdatedAt && status.sourceUpdatedAt > loaded.updatedAt) return { result: "stale" };

        await tx.chunk.deleteMany({ where: { sourceType, sourceId } });
        if (prepared.length > 0) await insertChunks(tx, sourceType, sourceId, now, loaded, prepared);
        const data = {
          state: (unsupported ? "UNSUPPORTED" : "INDEXED") as IndexState,
          message: unsupported ?? ("truncated" in loaded && loaded.truncated ? "Nur der Anfang wurde indexiert (Text zu lang)." : null),
          chunkCount: prepared.length,
          sourceUpdatedAt: loaded.updatedAt,
          indexedAt: new Date(),
        };
        await tx.indexStatus.upsert({
          where: { sourceType_sourceId: { sourceType, sourceId } },
          create: { sourceType, sourceId, ...data },
          update: data,
        });
        await publish("rag.indexed", { sourceType, sourceId, state: data.state }, tx);
        return unsupported ? { result: "unsupported", reason: unsupported } : { result: "indexed", chunks: prepared.length };
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
    opts.log?.(`${sourceType} ${sourceId}: ${outcome.result}${outcome.result === "indexed" ? ` (${outcome.chunks} Chunks)` : ""}`);
    return outcome;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.indexStatus
      .upsert({
        where: { sourceType_sourceId: { sourceType, sourceId } },
        create: { sourceType, sourceId, state: "FAILED", message: message.slice(0, 1000) },
        update: { state: "FAILED", message: message.slice(0, 1000) },
      })
      .catch(() => undefined);
    await publish("rag.indexed", { sourceType, sourceId, state: "FAILED" }).catch(() => undefined);
    throw err;
  }
}

const INSERT_BATCH = 50;

async function insertChunks(
  tx: Db,
  sourceType: SourceType,
  sourceId: string,
  scope: { projectId: string; topicId: string | null },
  loaded: { title: string; metadata?: Prisma.InputJsonObject },
  chunks: PreparedChunk[],
): Promise<void> {
  for (let i = 0; i < chunks.length; i += INSERT_BATCH) {
    const rows = chunks.slice(i, i + INSERT_BATCH).map((c, j) => {
      const metadata: Prisma.InputJsonObject = {
        title: loaded.title,
        ...(c.heading ? { heading: c.heading } : {}),
        ...(c.lineStart !== undefined ? { lineStart: c.lineStart, lineEnd: c.lineEnd ?? c.lineStart } : {}),
        ...(c.page !== undefined ? { page: c.page } : {}),
        ...(c.time !== undefined ? { time: c.time } : {}),
        ...(loaded.metadata ? { source: loaded.metadata } : {}),
      };
      return Prisma.sql`(${randomUUID()}, ${sourceType}::"ChunkSourceType", ${sourceId}, ${c.heading?.join(" > ") ?? null}, ${scope.projectId}, ${scope.topicId}, ${i + j}, ${c.content}, ${JSON.stringify(metadata)}::jsonb, ${toVectorLiteral(c.vector)}::vector)`;
    });
    await tx.$executeRaw`
      INSERT INTO "Chunk" ("id", "sourceType", "sourceId", "sourcePath", "projectId", "topicId", "position", "content", "metadata", "embedding")
      VALUES ${Prisma.join(rows)}`;
  }
}

// ---------------------------------------------------------------------------
// Status für die Oberfläche
// ---------------------------------------------------------------------------

export type IndexStatusView = {
  state: IndexState | "NONE";
  message: string | null;
  chunkCount: number;
  indexedAt: Date | null;
};

export const INDEX_STATE_LABEL: Record<IndexStatusView["state"], string> = {
  NONE: "nicht indexiert",
  PENDING: "wartet",
  INDEXED: "indexiert",
  UNSUPPORTED: "nicht indexierbar",
  FAILED: "Fehler",
};

/** Status mehrerer Quellen einer Art (Rechte prüft der Aufrufer über die Quellen selbst). */
export async function getIndexStatuses(sourceType: SourceType, sourceIds: readonly string[]): Promise<Map<string, IndexStatusView>> {
  const rows = sourceIds.length
    ? await prisma.indexStatus.findMany({ where: { sourceType, sourceId: { in: [...sourceIds] } } })
    : [];
  const byId = new Map(rows.map((r) => [r.sourceId, r]));
  return new Map(
    sourceIds.map((id) => {
      const r = byId.get(id);
      return [id, r ? { state: r.state, message: r.message, chunkCount: r.chunkCount, indexedAt: r.indexedAt } : { state: "NONE", message: null, chunkCount: 0, indexedAt: null }];
    }),
  );
}

/** Indexstatus einer Quelle mit Rechteprüfung (mind. VIEWER am Ort der Quelle). */
export async function getIndexStatus(actor: Actor, sourceType: SourceType, sourceId: string): Promise<IndexStatusView> {
  const scope = await getSource(sourceType).scope(sourceId);
  if (!scope) throw new NotFoundError();
  await requireContentRole(actor, scope, "VIEWER");
  return (await getIndexStatuses(sourceType, [sourceId])).get(sourceId)!;
}

/**
 * „Neu indexieren“ von Hand — braucht EDITOR am Ort der Quelle und ist im
 * Archiv gesperrt (Projekt, Topic und einzeln archivierte Notizen/Links).
 */
export async function reindexSource(actor: Actor, sourceType: SourceType, sourceId: string): Promise<void> {
  const scope = await getSource(sourceType).scope(sourceId);
  if (!scope) throw new NotFoundError();
  await requireEntryRole(actor, { ...scope, archivedAt: scope.archivedAt ?? null }, "EDITOR");
  await requestIndex(sourceType, sourceId);
  await audit({
    actor,
    action: "index.request",
    entityType: sourceType === "NOTE" ? "Note" : sourceType === "FILE" ? "FileEntry" : sourceType === "REPO" ? "Repo" : sourceType === "BOOKMARK" ? "Bookmark" : sourceType,
    entityId: sourceId,
    projectId: scope.projectId,
    topicId: scope.topicId,
  });
}
