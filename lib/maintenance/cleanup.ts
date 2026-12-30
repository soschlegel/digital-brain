/**
 * Aufräumen verwaister Daten (Worker-Job "maintenance.cleanup").
 *
 * Löschen von Projekten und Topics entfernt per Datenbank-Kaskade nur
 * Zeilen. Übrig bleiben Dinge, die die Dienste beim Einzellöschen selbst
 * wegräumen würden:
 *   - Inhalte unter files/<aa>/<sha256>, auf die keine Datei/Version zeigt
 *   - liegengebliebene Uploads unter files/tmp (abgebrochene Prozesse)
 *   - IndexStatus-Zeilen und Chunks ohne Quelle
 *   - Stichwort-Zuordnungen ohne Quelle (lib/tags; sonst räumt removeIndex sie beim Löschen ab)
 *   - Wiedervorlagen ohne Quelle (lib/resurface; nach Löschen eines Projekts/Topics)
 *   - Verweise aus Notizen (NoteReference) auf Gelöschtes
 *   - Bare-Repos unter repos/<id>.git ohne Repo-Zeile
 *   - Transfer-Dateien unter drops/<schlüssel> ohne Drop-Zeile
 *   - Arbeitsdateien hart beendeter Läufe (./work-dirs.ts)
 *   - abgelaufene Teilen-Zwischenablagen unter teilen/ (lib/share)
 *   - erloschene bzw. abgelaufene öffentliche Teilen-Links nach 30 Tagen (lib/shares)
 *   - abgelaufene Upload-Tickets für MCP (lib/content/upload-tickets.ts)
 *
 * Wettläufe mit laufenden Uploads:
 *   - Inhalte: Hochladen bringt die Datei unter der Advisory-Sperre ihres
 *     Hashes an ihren Platz und legt in DERSELBEN Transaktion die Zeile an.
 *     Gelöscht wird hier nur unter derselben Sperre nach erneutem Zählen
 *     (removeUnreferencedBlobs) — ein Upload ist also entweder vorher fertig
 *     (Zeile sichtbar) oder legt die Datei danach neu ab. Zusätzlich gilt
 *     ein Mindestalter (Änderungszeit), als zweite Sicherung gegen künftige
 *     Schreiber ohne Sperre.
 *   - files/tmp: dort schreiben laufende Uploads; jede Schreiboperation
 *     frischt die Änderungszeit auf. Gelöscht wird erst nach TMP_MAX_AGE.
 *   - Transfer: die Datei liegt kurz vor ihrer Zeile an ihrem Platz
 *     (placeDropFile, dann Transaktion) — Mindestalter.
 *   - Repos: die Zeile entsteht vor dem Verzeichnis; Mindestalter wie bisher.
 *   - Index: requestIndex schreibt den Status nach dem COMMIT der Quelle;
 *     trotzdem nur Zeilen, die älter als das Mindestalter sind.
 *
 * Nur wenn der Datenordner zu dieser Datenbank gehört (instance.ts).
 */
import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";

import type { ChunkSourceType } from "@/lib/generated/prisma/client";

import { removeOrphanReferences } from "@/lib/content/references";
import { purgeUploadTickets } from "@/lib/content/upload-tickets";
import { isSha256, removeUnreferencedBlobs } from "@/lib/content/storage";
import { dataPath } from "@/lib/data-dir";
import { removeOrphanRepoDirs } from "@/lib/git/cleanup";
import { purgeRepoTokens } from "@/lib/git/repo-tokens";
import { enqueue } from "@/lib/jobs/queue";
import { prisma } from "@/lib/prisma";
import { purgeShares } from "@/lib/share/staging";
import { forgetEndedShareAddresses, purgeEndedPublicShares } from "@/lib/shares/service";

import { checkDataDirOwnership } from "./instance";
import { removeOrphanWorkDirs } from "./work-dirs";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Verwaiste Dateien, Repos und Indexzeilen entfernen. */
    "maintenance.cleanup": { reason?: string };
  }
}

export const CLEANUP_JOB = "maintenance.cleanup";
/** Eigener Schlüssel für den Lauf nach einem Löschen (unabhängig vom regelmäßigen). */
export const CLEANUP_AFTER_DELETE_KEY = "maintenance:cleanup:after-delete";

/** Mindestalter für Inhalte, Transfer-Dateien und Indexzeilen ohne Verweis. */
export const ORPHAN_MIN_AGE_MS = 60 * 60_000;
/** Liegengebliebene Upload-Dateien unter files/tmp. */
export const TMP_MAX_AGE_MS = 24 * 60 * 60_000;
/** Bare-Repos ohne Zeile (wie bisher in lib/git/cleanup.ts). */
export const REPO_MIN_AGE_MS = 10 * 60_000;

const DROP_KEY_RE = /^[0-9a-f]{32}$/;
const PREFIX_RE = /^[0-9a-f]{2}$/;
const BATCH = 500;

export type CleanupOptions = {
  now?: number;
  /** Überschreibt die Mindestalter (Tests). */
  orphanMinAgeMs?: number;
  tmpMaxAgeMs?: number;
  repoMinAgeMs?: number;
  log?: (msg: string) => void;
};

export type CleanupResult =
  | { skipped: true; reason: string }
  | {
      skipped: false;
      blobs: number;
      tmpFiles: number;
      indexStatus: number;
      chunks: number;
      repoDirs: number;
      dropFiles: number;
      /** Arbeitsordner und -dateien abgestürzter Läufe (./work-dirs.ts). */
      workDirs: number;
      /** Abgelaufene „Teilen“-Zwischenablagen (lib/share/staging.ts). */
      shares: number;
      /** Verweise aus Notizen auf nicht mehr vorhandene Ziele. */
      references: number;
      /** Öffentliche Teilen-Links, seit über 30 Tagen erloschen oder abgelaufen (lib/shares). */
      publicShares: number;
      /** Abgelaufene bzw. beendete Teilen-Links, deren verschlüsselte Adresse geleert wurde (lib/shares). */
      publicShareAddresses: number;
      /** Abgelaufene Upload-Tickets (MCP request_file_upload). */
      uploadTickets: number;
      /** Repo-Zugriffstokens, seit über 30 Tagen abgelaufen oder widerrufen (lib/git/repo-tokens.ts). */
      repoTokens: number;
      /** Stichwort-Zuordnungen ohne Quelle (lib/tags). */
      tags: number;
      /** Persönliche Wiedervorlagen ohne Quelle (lib/resurface). */
      resurface: number;
    };

/**
 * Stellt einen Aufräumlauf ein (nach dem Löschen eines Projekts/Topics).
 * Scheitern ist unkritisch — der regelmäßige Lauf holt es nach.
 */
export async function requestCleanup(reason: string): Promise<void> {
  try {
    await enqueue(CLEANUP_JOB, { reason }, { dedupeKey: CLEANUP_AFTER_DELETE_KEY, maxAttempts: 3 });
  } catch (err) {
    console.error("[maintenance] Aufräumen nicht einplanbar:", err);
  }
}

export async function runOrphanCleanup(opts: CleanupOptions = {}): Promise<CleanupResult> {
  const log = opts.log ?? (() => undefined);
  const owner = await checkDataDirOwnership();
  if (!owner.ok) {
    log(owner.reason);
    return { skipped: true, reason: owner.reason };
  }
  if (owner.claimed) log("Datenordner dieser Datenbank zugeordnet (Kennungsdatei angelegt).");
  const now = opts.now ?? Date.now();
  const orphanMinAge = opts.orphanMinAgeMs ?? ORPHAN_MIN_AGE_MS;

  const index = await removeOrphanIndexRows(new Date(now - orphanMinAge));
  const blobs = await removeOrphanBlobs(now, orphanMinAge);
  const tmpFiles = await removeStaleTmpFiles(now, opts.tmpMaxAgeMs ?? TMP_MAX_AGE_MS);
  const repoDirs = (await removeOrphanRepoDirs({ minAgeMs: opts.repoMinAgeMs ?? REPO_MIN_AGE_MS, now })).length;
  const dropFiles = await removeOrphanDropFiles(now, orphanMinAge);
  const workDirs = await removeOrphanWorkDirs(log);
  const shares = await purgeShares({ now: new Date(now) });
  const references = await removeOrphanReferences(new Date(now - orphanMinAge));
  const publicShareAddresses = await forgetEndedShareAddresses(new Date(now));
  const publicShares = await purgeEndedPublicShares(new Date(now));
  const uploadTickets = await purgeUploadTickets(new Date(now));
  const repoTokens = await purgeRepoTokens(new Date(now));
  return {
    skipped: false,
    blobs,
    tmpFiles,
    indexStatus: index.status,
    chunks: index.chunks,
    repoDirs,
    dropFiles,
    workDirs,
    shares,
    references,
    publicShares,
    publicShareAddresses,
    uploadTickets,
    repoTokens,
    tags: index.tags,
    resurface: index.resurface,
  };
}

// ── Index ────────────────────────────────────────────────────────────────

const SOURCE_TABLES: Record<ChunkSourceType, string> = {
  NOTE: "Note",
  FILE: "FileEntry",
  DIAGRAM: "Diagram",
  REPO: "Repo",
  BOOKMARK: "Bookmark",
};

/** Quellarten mit Stichworten (lib/tags/normalize.ts, TAG_SOURCE_TYPES). */
const TAGGED_TYPES = new Set<ChunkSourceType>(["NOTE", "FILE", "BOOKMARK"]);

/** Quellarten mit Wiedervorlage (lib/resurface/service.ts, RESURFACE_SOURCE_TYPES). */
const RESURFACE_TYPES = new Set<ChunkSourceType>(["NOTE", "BOOKMARK", "FILE"]);

async function removeOrphanIndexRows(olderThan: Date): Promise<{ status: number; chunks: number; tags: number; resurface: number }> {
  let status = 0;
  let chunks = 0;
  let tags = 0;
  let resurface = 0;
  for (const [type, table] of Object.entries(SOURCE_TABLES) as Array<[ChunkSourceType, string]>) {
    // Tabellenname aus der festen Liste oben, nie aus Eingaben.
    status += await prisma.$executeRawUnsafe(
      `DELETE FROM "IndexStatus" s WHERE s."sourceType" = $1::"ChunkSourceType" AND s."updatedAt" < $2
         AND NOT EXISTS (SELECT 1 FROM "${table}" x WHERE x."id" = s."sourceId")`,
      type,
      olderThan,
    );
    chunks += await prisma.$executeRawUnsafe(
      `DELETE FROM "Chunk" c WHERE c."sourceType" = $1::"ChunkSourceType" AND c."createdAt" < $2
         AND NOT EXISTS (SELECT 1 FROM "${table}" x WHERE x."id" = c."sourceId")`,
      type,
      olderThan,
    );
    if (TAGGED_TYPES.has(type)) {
      tags += await prisma.$executeRawUnsafe(
        `DELETE FROM "SourceTag" t WHERE t."sourceType" = $1::"ChunkSourceType" AND t."createdAt" < $2
           AND NOT EXISTS (SELECT 1 FROM "${table}" x WHERE x."id" = t."sourceId")`,
        type,
        olderThan,
      );
    }
    if (RESURFACE_TYPES.has(type)) {
      // Projekt/Topic gelöscht (Kaskade erreicht die Zeile nicht, sie trägt keinen Ort).
      resurface += await prisma.$executeRawUnsafe(
        `DELETE FROM "Resurface" r WHERE r."sourceType" = $1::"ChunkSourceType" AND r."createdAt" < $2
           AND NOT EXISTS (SELECT 1 FROM "${table}" x WHERE x."id" = r."sourceId")`,
        type,
        olderThan,
      );
    }
  }
  return { status, chunks, tags, resurface };
}

// ── Inhalte unter files/ ─────────────────────────────────────────────────

async function listDir(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}

async function isOldFile(p: string, now: number, minAge: number): Promise<boolean> {
  const s = await stat(p).catch(() => null);
  return Boolean(s?.isFile() && now - s.mtimeMs >= minAge);
}

async function removeOrphanBlobs(now: number, minAge: number): Promise<number> {
  const root = dataPath("files");
  const candidates: string[] = [];
  for (const prefix of await listDir(root)) {
    if (!PREFIX_RE.test(prefix)) continue; // tmp/ und Unbekanntes nie anfassen
    for (const name of await listDir(path.join(root, prefix))) {
      if (!isSha256(name) || name.slice(0, 2) !== prefix) continue;
      if (await isOldFile(path.join(root, prefix, name), now, minAge)) candidates.push(name);
    }
  }
  let removed = 0;
  for (let i = 0; i < candidates.length; i += BATCH) {
    const batch = candidates.slice(i, i + BATCH);
    const [entries, versions] = await Promise.all([
      prisma.fileEntry.findMany({ where: { sha256: { in: batch } }, select: { sha256: true } }),
      prisma.fileVersion.findMany({ where: { sha256: { in: batch } }, select: { sha256: true } }),
    ]);
    const used = new Set([...entries, ...versions].map((r) => r.sha256));
    // Endgültig entscheidet removeUnreferencedBlobs unter der Sperre je Hash.
    removed += await removeUnreferencedBlobs(batch.filter((h) => !used.has(h)));
  }
  return removed;
}

async function removeStaleTmpFiles(now: number, maxAge: number): Promise<number> {
  const dir = path.join(dataPath("files"), "tmp");
  let removed = 0;
  for (const name of await listDir(dir)) {
    const p = path.join(dir, name);
    if (!(await isOldFile(p, now, maxAge))) continue;
    await rm(p, { force: true });
    removed++;
  }
  return removed;
}

// ── Transfer-Dateien ─────────────────────────────────────────────────────

async function removeOrphanDropFiles(now: number, minAge: number): Promise<number> {
  const dir = dataPath("drops");
  const keys: string[] = [];
  for (const name of await listDir(dir)) {
    if (DROP_KEY_RE.test(name) && (await isOldFile(path.join(dir, name), now, minAge))) keys.push(name);
  }
  let removed = 0;
  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH);
    const used = new Set(
      (await prisma.drop.findMany({ where: { storageKey: { in: batch } }, select: { storageKey: true } })).map((d) => d.storageKey),
    );
    for (const key of batch) {
      if (used.has(key)) continue;
      await rm(path.join(dir, key), { force: true });
      removed++;
    }
  }
  return removed;
}
