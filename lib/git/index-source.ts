/**
 * Repos als Quelle der Suche (Quellart REPO, lib/rag/sources.ts).
 *
 * Indexiert wird der Stand des Standard-Branches, dateiweise:
 * - Chunks tragen `sourceId` = Repo-Id, `sourcePath` = Pfad der Datei,
 *   `metadata.source.blob` = Blob-Id; Code-Chunks dazu den Zeilenbereich.
 * - Auswahl (`selectIndexableFiles`): nur Dateien bis 512 KB, ohne
 *   Abhängigkeits-/Build-Ordner (node_modules, dist, …), Lockfiles,
 *   minifizierte Dateien, Bilder/Archive/Binärformate; höchstens 5000
 *   Dateien und 50 MB je Repo. Binärinhalt (NUL-Bytes) wird beim Lesen
 *   verworfen.
 * - INKREMENTELL nach Blob-Id: Dateien, deren Blob sich nicht geändert hat,
 *   behalten ihre Chunks (keine neue Einbettung); entfernte oder geänderte
 *   Dateien verlieren ihre Chunks. Welche Dateien ohne Chunks (z. B. binär,
 *   leer) neu geprüft werden, entscheidet der Diff seit `Repo.indexedCommit`
 *   — ohne diesen Stand (erster Lauf, „Index neu aufbauen“) alle.
 * - „INDEX NEU AUFBAUEN“ setzt `Repo.indexRebuildAt`: Chunks von davor gelten
 *   als veraltet und werden stapelweise ersetzt, auch bei gleichem Blob. Die
 *   alten bleiben bis dahin durchsuchbar. Der Zeitpunkt statt eines Schalters
 *   im Job, damit ein abgebrochener oder überholter Neuaufbau im Folgelauf
 *   dort weitermacht, wo er war.
 *
 * Konsistenz: alle Schreibzugriffe unter derselben Advisory-Sperre je Quelle
 * wie lib/rag/indexing.ts (`index:REPO:<id>`); vor jedem Stapel wird
 * geprüft, ob der Branch inzwischen weiter ist — dann bricht der Lauf ab
 * („stale“), der nach dem Push eingestellte Folgejob übernimmt.
 *
 * Diese Datei importiert zur Laufzeit NICHTS aus lib/rag/sources.ts oder
 * lib/rag/indexing.ts (die Registry importiert sie — Kreis vermeiden).
 */
import { randomUUID } from "node:crypto";

import { Prisma } from "@/lib/generated/prisma/client";

import { contentBase } from "@/lib/content/links";
import { guessMimeType } from "@/lib/content/mime";
import { prisma, type Db } from "@/lib/prisma";
import { chunkDocument, passageText, type TextChunk } from "@/lib/rag/chunk";
import { embedPassages, toVectorLiteral } from "@/lib/rag/embedder";
import { extractDocument } from "@/lib/rag/extract-safe";
import type { SourceIndexOptions, SourceIndexOutcome, SourceProvider } from "@/lib/rag/sources";
import { publish } from "@/lib/realtime/events";

import { repoFileHrefFrom } from "./links";
import { repoGitDir } from "./paths";
import { changedPaths, hasObject, listAllFiles, readBlobsBatch, repoExists, resolveCommit, type TreeEntry } from "./repo-git";

export const REPO_INDEX_LIMITS = {
  maxFileBytes: 512 * 1024,
  maxFiles: 5000,
  maxTotalBytes: 50 * 1024 * 1024,
  /** Dateien je Stapel (lesen, einbetten, schreiben). */
  batchFiles: 25,
};

const EXCLUDED_DIRS = new Set([
  "node_modules", "bower_components", "jspm_packages", "vendor", "dist", "build", "out", "target", ".git", ".hg", ".svn",
  ".next", ".nuxt", ".svelte-kit", ".turbo", ".cache", ".parcel-cache", "coverage", ".nyc_output", "__pycache__",
  ".venv", "venv", ".tox", ".mypy_cache", ".pytest_cache", ".gradle", ".idea", ".terraform", ".yarn", ".pnpm-store", "Pods",
]);

const LOCKFILES = new Set([
  "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "bun.lock", "cargo.lock", "gemfile.lock",
  "composer.lock", "poetry.lock", "pipfile.lock", "uv.lock", "go.sum", "packages.lock.json", "flake.lock", "mix.lock", "pubspec.lock",
  "gradle.lockfile", "podfile.lock", "deno.lock",
]);

const BINARY_EXT = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico", "icns", "tif", "tiff", "psd", "ai", "sketch", "fig", "svg", "eps",
  "woff", "woff2", "ttf", "otf", "eot", "zip", "gz", "tgz", "bz2", "xz", "7z", "rar", "zst", "jar", "war", "ear", "apk", "aab",
  "exe", "dll", "so", "dylib", "a", "o", "obj", "lib", "class", "pyc", "pyo", "wasm", "node", "mp3", "mp4", "m4a", "wav", "ogg",
  "flac", "webm", "mov", "avi", "mkv", "db", "sqlite", "sqlite3", "bin", "dat", "iso", "dmg", "img", "npy", "npz", "pkl",
  "parquet", "onnx", "pt", "pth", "h5", "ckpt", "safetensors", "lockb", "xlsx", "xls", "pptx", "ppt", "doc", "odt", "ods",
]);

export type SkipReason = "dir" | "lockfile" | "minified" | "binary" | "size" | "limit" | "type";

/** Dateiauswahl für den Index (rein, getestet). Reihenfolge: nach Pfad. */
export function selectIndexableFiles(
  entries: readonly TreeEntry[],
  limits: Pick<typeof REPO_INDEX_LIMITS, "maxFileBytes" | "maxFiles" | "maxTotalBytes"> = REPO_INDEX_LIMITS,
): { files: TreeEntry[]; skipped: Map<SkipReason, number> } {
  const skipped = new Map<SkipReason, number>();
  const skip = (r: SkipReason) => skipped.set(r, (skipped.get(r) ?? 0) + 1);
  const files: TreeEntry[] = [];
  let total = 0;
  const sorted = [...entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const e of sorted) {
    // Nur normale Dateien (keine Symlinks 120000, keine Submodule).
    if (e.type !== "blob" || (e.mode !== "100644" && e.mode !== "100755")) {
      skip("type");
      continue;
    }
    const parts = e.path.split("/");
    const base = parts[parts.length - 1].toLowerCase();
    if (parts.slice(0, -1).some((d) => EXCLUDED_DIRS.has(d))) {
      skip("dir");
      continue;
    }
    if (LOCKFILES.has(base) || base.endsWith(".lock")) {
      skip("lockfile");
      continue;
    }
    if (/[.-]min\.(js|mjs|cjs|css)$/.test(base) || base.endsWith(".map") || /\.bundle\.js$/.test(base) || /\.chunk\.js$/.test(base)) {
      skip("minified");
      continue;
    }
    const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1) : "";
    if (BINARY_EXT.has(ext)) {
      skip("binary");
      continue;
    }
    const size = e.size ?? 0;
    if (size === 0 || size > limits.maxFileBytes) {
      skip("size");
      continue;
    }
    if (files.length >= limits.maxFiles || total + size > limits.maxTotalBytes) {
      skip("limit");
      continue;
    }
    files.push(e);
    total += size;
  }
  return { files, skipped };
}

/** Sieht der Text minifiziert aus (sehr lange Zeilen)? */
export function looksMinified(text: string): boolean {
  if (text.length < 5000) return false;
  const lines = text.split("\n").length;
  return text.length / lines > 500;
}

function lockKey(repoId: string): string {
  // Gleicher Schlüssel wie indexDedupeKey in lib/rag/indexing.ts.
  return `index:REPO:${repoId}`;
}

async function lockRepo(tx: Db, repoId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey(repoId)}))`;
}

type Prepared = { path: string; oid: string; chunks: Array<TextChunk & { vector: number[] }> };

async function insertFileChunks(tx: Db, repo: { id: string; projectId: string; topicId: string | null }, commit: string, file: Prepared): Promise<void> {
  const BATCH = 50;
  for (let i = 0; i < file.chunks.length; i += BATCH) {
    const rows = file.chunks.slice(i, i + BATCH).map((c, j) => {
      const metadata: Prisma.InputJsonObject = {
        title: file.path,
        ...(c.heading ? { heading: c.heading } : {}),
        ...(c.lineStart !== undefined ? { lineStart: c.lineStart, lineEnd: c.lineEnd ?? c.lineStart } : {}),
        ...(c.page !== undefined ? { page: c.page } : {}),
        source: { path: file.path, blob: file.oid, commit },
      };
      return Prisma.sql`(${randomUUID()}, 'REPO'::"ChunkSourceType", ${repo.id}, ${file.path}, ${repo.projectId}, ${repo.topicId}, ${i + j}, ${c.content}, ${JSON.stringify(metadata)}::jsonb, ${toVectorLiteral(c.vector)}::vector)`;
    });
    await tx.$executeRaw`
      INSERT INTO "Chunk" ("id", "sourceType", "sourceId", "sourcePath", "projectId", "topicId", "position", "content", "metadata", "embedding")
      VALUES ${Prisma.join(rows)}`;
  }
}

async function setStatus(db: Db, repoId: string, data: { state: "INDEXED" | "UNSUPPORTED"; message: string | null; chunkCount: number }) {
  const row = { ...data, indexedAt: new Date() };
  await db.indexStatus.upsert({
    where: { sourceType_sourceId: { sourceType: "REPO", sourceId: repoId } },
    create: { sourceType: "REPO", sourceId: repoId, ...row },
    update: row,
  });
}

/** Der Index-Lauf eines Repos (aufgerufen von runIndexJob über die Registry). */
export async function indexRepo(repoId: string, opts: SourceIndexOptions = {}): Promise<SourceIndexOutcome> {
  const repo = await prisma.repo.findUnique({ where: { id: repoId } });
  if (!repo) {
    await prisma.$transaction(async (tx) => {
      await lockRepo(tx, repoId);
      await tx.chunk.deleteMany({ where: { sourceType: "REPO", sourceId: repoId } });
      await tx.indexStatus.deleteMany({ where: { sourceType: "REPO", sourceId: repoId } });
    });
    return { result: "gone" };
  }
  const gitDir = repoGitDir(repo.id);
  const branch = repo.defaultBranch;
  const commit = (await repoExists(gitDir)) ? await resolveCommit(gitDir, branch) : null;

  if (!commit) {
    await prisma.$transaction(async (tx) => {
      await lockRepo(tx, repo.id);
      await tx.chunk.deleteMany({ where: { sourceType: "REPO", sourceId: repo.id } });
      await setStatus(tx, repo.id, { state: "INDEXED", message: "Repo ist leer (kein Commit im Standard-Branch).", chunkCount: 0 });
      await tx.repo.update({ where: { id: repo.id }, data: { indexedCommit: null } });
      await publish("rag.indexed", { sourceType: "REPO", sourceId: repo.id, state: "INDEXED" }, tx);
    });
    return { result: "indexed", chunks: 0 };
  }

  const { files, skipped } = selectIndexableFiles(await listAllFiles(gitDir, commit));
  const wanted = new Map(files.map((f) => [f.path, f]));

  // Zeitvergleich in der Datenbank: beide Werte stammen von ihrer Uhr.
  const existingRows = await prisma.$queryRaw<Array<{ path: string | null; blob: string | null; outdated: boolean }>>`
    SELECT c."sourcePath" AS path, c."metadata"->'source'->>'blob' AS blob,
           COALESCE(bool_or(c."createdAt" <= r."indexRebuildAt"), false) AS outdated
    FROM "Chunk" c JOIN "Repo" r ON r."id" = c."sourceId"
    WHERE c."sourceType" = 'REPO' AND c."sourceId" = ${repo.id}
    GROUP BY 1, 2`;
  const existing = new Map<string, string | null>();
  /** Dateien, deren Chunks vor dem letzten „Index neu aufbauen“ entstanden. */
  const outdated = new Set<string>();
  for (const r of existingRows) {
    if (r.path === null) continue;
    existing.set(r.path, r.blob);
    if (r.outdated) outdated.add(r.path);
  }

  // Seit dem zuletzt indexierten Commit geänderte Pfade (null = alles prüfen).
  let changed: Set<string> | null = null;
  if (repo.indexedCommit && (await hasObject(gitDir, repo.indexedCommit))) {
    changed = repo.indexedCommit === commit ? new Set() : await changedPaths(gitDir, repo.indexedCommit, commit);
  }

  const toRemove = [...existing.keys()].filter((p) => wanted.get(p)?.oid !== existing.get(p));
  const toAdd = files.filter(
    (f) => outdated.has(f.path) || (existing.get(f.path) !== f.oid && (changed === null || changed.has(f.path) || existing.has(f.path))),
  );
  opts.log?.(`REPO ${repo.id}: ${files.length} Dateien im Umfang, ${toAdd.length} einzulesen, ${toRemove.length} zu entfernen`);

  const scope = { id: repo.id, projectId: repo.projectId, topicId: repo.topicId };
  const stillCurrent = async (tx: Db): Promise<"ok" | "gone" | "stale"> => {
    const now = await tx.repo.findUnique({ where: { id: repo.id }, select: { projectId: true, topicId: true, defaultBranch: true, indexRebuildAt: true } });
    if (!now) return "gone";
    // Neuaufbau während des Laufs angefordert: Der Folgejob fängt damit an.
    if (now.indexRebuildAt?.getTime() !== repo.indexRebuildAt?.getTime()) return "stale";
    if (now.defaultBranch !== branch || now.projectId !== scope.projectId || now.topicId !== scope.topicId) return "stale";
    return (await resolveCommit(gitDir, branch)) === commit ? "ok" : "stale";
  };

  if (toRemove.length) {
    const state = await prisma.$transaction(async (tx) => {
      await lockRepo(tx, repo.id);
      const s = await stillCurrent(tx);
      if (s !== "ok") return s;
      for (let i = 0; i < toRemove.length; i += 500) {
        await tx.chunk.deleteMany({ where: { sourceType: "REPO", sourceId: repo.id, sourcePath: { in: toRemove.slice(i, i + 500) } } });
      }
      return s;
    });
    if (state !== "ok") return { result: state };
  }

  const embed = opts.embed ?? ((p: string[]) => embedPassages(p, { signal: opts.signal }));
  let unreadable = 0;
  for (let i = 0; i < toAdd.length; i += REPO_INDEX_LIMITS.batchFiles) {
    opts.signal?.throwIfAborted();
    const batch = toAdd.slice(i, i + REPO_INDEX_LIMITS.batchFiles);
    const blobs = await readBlobsBatch(gitDir, [...new Set(batch.map((f) => f.oid))]);
    const prepared: Prepared[] = [];
    const passages: string[] = [];
    /** Dateien, deren alte Chunks bleiben, weil der Auszug abgestürzt ist. */
    const kept = new Set<string>();
    for (const f of batch) {
      const data = blobs.get(f.oid);
      if (!data) continue;
      const name = f.path.slice(f.path.lastIndexOf("/") + 1);
      const result = await extractDocument(data, { name, mimeType: guessMimeType(name) }, { signal: opts.signal }).catch(() => null);
      // Beim Beenden des Workers nichts als unlesbar werten (und löschen).
      opts.signal?.throwIfAborted();
      // Absturz ist eher ein Fehler der Umgebung als der Datei: Chunks desselben
      // Inhalts sind besser als keine; veraltet bleiben sie für den nächsten Lauf.
      if (!result && existing.get(f.path) === f.oid) kept.add(f.path);
      if (!result || !result.ok) {
        unreadable++;
        continue;
      }
      const doc = result.document;
      if ((doc.format === "code" || doc.format === "text") && looksMinified(doc.text)) {
        unreadable++;
        continue;
      }
      const chunks = chunkDocument(doc);
      if (chunks.length === 0) continue;
      prepared.push({ path: f.path, oid: f.oid, chunks: chunks.map((c) => ({ ...c, vector: [] })) });
      for (const c of chunks) passages.push(passageText(`${repo.name}: ${f.path}`, c));
    }
    const vectors = passages.length ? await embed(passages) : [];
    let k = 0;
    for (const p of prepared) for (const c of p.chunks) c.vector = vectors[k++];

    const state = await prisma.$transaction(
      async (tx) => {
        await lockRepo(tx, repo.id);
        const s = await stillCurrent(tx);
        if (s !== "ok") return s;
        await tx.chunk.deleteMany({ where: { sourceType: "REPO", sourceId: repo.id, sourcePath: { in: batch.map((f) => f.path).filter((p) => !kept.has(p)) } } });
        for (const p of prepared) await insertFileChunks(tx, scope, commit, p);
        return s;
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
    if (state !== "ok") return { result: state };
  }

  const skippedTotal = [...skipped.values()].reduce((a, b) => a + b, 0);
  const limited = skipped.get("limit") ?? 0;
  const outcome = await prisma.$transaction(async (tx) => {
    await lockRepo(tx, repo.id);
    const s = await stillCurrent(tx);
    if (s !== "ok") return { result: s } as const;
    const count = await tx.chunk.count({ where: { sourceType: "REPO", sourceId: repo.id } });
    const fileCount = (
      await tx.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(DISTINCT "sourcePath") AS n FROM "Chunk" WHERE "sourceType" = 'REPO' AND "sourceId" = ${repo.id}`
    )[0].n;
    const parts = [`${fileCount} Dateien aus ${branch} @ ${commit.slice(0, 7)}`];
    if (skippedTotal + unreadable > 0) parts.push(`${skippedTotal + unreadable} übersprungen`);
    if (limited > 0) parts.push(`Obergrenze erreicht (${REPO_INDEX_LIMITS.maxFiles} Dateien / ${REPO_INDEX_LIMITS.maxTotalBytes / 1024 / 1024} MB)`);
    await setStatus(tx, repo.id, { state: "INDEXED", message: parts.join(", ") + ".", chunkCount: count });
    await tx.repo.update({ where: { id: repo.id }, data: { indexedCommit: commit } });
    await publish("rag.indexed", { sourceType: "REPO", sourceId: repo.id, state: "INDEXED" }, tx);
    return { result: "indexed", chunks: count } as const;
  });
  opts.log?.(`REPO ${repo.id}: ${outcome.result}`);
  return outcome;
}

const placeSelect = { project: { select: { slug: true } }, topic: { select: { slug: true } } } as const;

export const repoSource: SourceProvider = {
  type: "REPO",
  label: "Repo",
  async load() {
    // Repos werden über `index` dateiweise indexiert (siehe oben).
    return null;
  },
  async scope(id, db) {
    return (db ?? prisma).repo.findUnique({ where: { id }, select: { projectId: true, topicId: true, updatedAt: true } });
  },
  async describe(ids) {
    const rows = await prisma.repo.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, slug: true, projectId: true, topicId: true, ...placeSelect } });
    return new Map(
      rows.map((r) => [
        r.id,
        {
          title: r.name,
          href: `${contentBase({ projectSlug: r.project.slug, topicSlug: r.topic?.slug })}/repos/${encodeURIComponent(r.slug)}`,
          projectId: r.projectId,
          topicId: r.topicId,
        },
      ]),
    );
  },
  describeChunk(source, chunk) {
    if (!chunk.sourcePath) return { title: source.title, href: source.href };
    const start = typeof chunk.metadata.lineStart === "number" ? chunk.metadata.lineStart : undefined;
    const end = typeof chunk.metadata.lineEnd === "number" ? chunk.metadata.lineEnd : start;
    return {
      title: `${source.title}: ${chunk.sourcePath}`,
      href: repoFileHrefFrom(source.href, null, chunk.sourcePath, start !== undefined ? { start, end } : undefined),
    };
  },
  index: indexRepo,
};
