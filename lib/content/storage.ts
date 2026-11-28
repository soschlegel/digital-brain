/**
 * Inhaltsadressierte Ablage unter DATA_DIR/files:
 *   files/<aa>/<sha256>   (aa = erste zwei Hex-Zeichen, damit Ordner klein bleiben)
 *   files/tmp/<zufall>    (Uploads im Entstehen)
 *
 * Pfade entstehen ausschließlich aus geprüften SHA-256-Hexwerten bzw.
 * Zufallsnamen — nie aus Nutzereingaben. Geschrieben wird per Stream
 * (Hash und Größe unterwegs, Größenlimit mit Abbruch), erst in eine
 * temporäre Datei, dann atomar umbenannt.
 *
 * Gleichzeitigkeit: Hochladen (Datei an ihren Platz + Datenbankzeile) und
 * Löschen (Referenzen zählen + Datei entfernen) laufen je unter einer
 * Postgres-Advisory-Sperre auf den Hash. So kann eine Datei nie
 * verschwinden, während eine neue Version gerade auf sie zeigt.
 */
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import { dataPath } from "@/lib/data-dir";
import { ValidationError } from "@/lib/errors";
import { prisma, type Db } from "@/lib/prisma";

const SHA256_RE = /^[0-9a-f]{64}$/;

/** Standard 100 MB; Umgebung `MAX_UPLOAD_BYTES`. */
export function maxUploadBytes(): number {
  const v = Number(process.env.MAX_UPLOAD_BYTES);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 100 * 1024 * 1024;
}

export class UploadTooLargeError extends ValidationError {
  constructor(limit: number) {
    super(`Datei ist zu groß (höchstens ${formatBytes(limit)}).`);
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} ${units[i]}`;
}

export function isSha256(v: string): boolean {
  return SHA256_RE.test(v);
}

/** Absoluter Pfad eines Inhalts; wirft bei ungültigem Hash (Schutz vor Pfadmanipulation). */
export function blobPath(sha256: string): string {
  if (!isSha256(sha256)) throw new Error("Ungültiger Inhalts-Hash.");
  return path.join(dataPath("files"), sha256.slice(0, 2), sha256);
}

export type StagedBlob = {
  sha256: string;
  size: number;
  /** Temporäre Datei; mit commitBlob an ihren Platz bringen oder mit discardBlob verwerfen. */
  tempPath: string;
};

export type BlobSource = Readable | ReadableStream<Uint8Array> | Buffer | Uint8Array;

function toNodeStream(source: BlobSource): Readable {
  if (source instanceof Readable) return source;
  if (Buffer.isBuffer(source) || source instanceof Uint8Array) return Readable.from([Buffer.from(source)]);
  return Readable.fromWeb(source as import("node:stream/web").ReadableStream<Uint8Array>);
}

/**
 * Schreibt einen Datenstrom in eine temporäre Datei und berechnet dabei
 * SHA-256 und Größe. Überschreitet er `maxBytes`, wird abgebrochen und die
 * Datei entfernt (UploadTooLargeError).
 */
export async function stageBlob(source: BlobSource, maxBytes = maxUploadBytes()): Promise<StagedBlob> {
  const tmpDir = path.join(dataPath("files"), "tmp");
  await mkdir(tmpDir, { recursive: true });
  const tempPath = path.join(tmpDir, `${Date.now()}-${randomBytes(8).toString("hex")}`);
  const hash = createHash("sha256");
  let size = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      size += chunk.length;
      if (size > maxBytes) {
        cb(new UploadTooLargeError(maxBytes));
        return;
      }
      hash.update(chunk);
      cb(null, chunk);
    },
  });
  try {
    await pipeline(toNodeStream(source), meter, createWriteStream(tempPath, { flags: "wx" }));
  } catch (err) {
    await rm(tempPath, { force: true });
    throw err;
  }
  return { sha256: hash.digest("hex"), size, tempPath };
}

export async function discardBlob(staged: StagedBlob): Promise<void> {
  await rm(staged.tempPath, { force: true });
}

/**
 * Sperre auf einen Hash für die Dauer der laufenden Transaktion
 * (pg_advisory_xact_lock). Nur innerhalb von prisma.$transaction aufrufen.
 */
export async function lockBlob(tx: Db, sha256: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`blob:${sha256}`}))`;
}

/**
 * Bringt eine temporäre Datei an ihren Platz (atomar per rename). Existiert
 * der Inhalt schon, wird die temporäre Datei verworfen. Innerhalb der
 * Transaktion aufrufen, die die Datenbankzeile anlegt, nach lockBlob.
 */
export async function commitBlob(staged: StagedBlob): Promise<void> {
  const target = blobPath(staged.sha256);
  if (await exists(target)) {
    await discardBlob(staged);
    return;
  }
  await mkdir(path.dirname(target), { recursive: true });
  await rename(staged.tempPath, target);
}

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

export async function blobExists(sha256: string): Promise<boolean> {
  return exists(blobPath(sha256));
}

export function openBlob(sha256: string, range?: { start: number; end: number }): Readable {
  return createReadStream(blobPath(sha256), range);
}

export async function readBlob(sha256: string, maxBytes?: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of openBlob(sha256, maxBytes ? { start: 0, end: maxBytes - 1 } : undefined)) {
    chunks.push(chunk as Buffer);
    total += (chunk as Buffer).length;
  }
  return Buffer.concat(chunks, total);
}

/** Wie viele Dateien/Versionen zeigen noch auf den Hash? */
async function countBlobRefs(db: Db, sha256: string): Promise<number> {
  const [entries, versions] = await Promise.all([
    db.fileEntry.count({ where: { sha256 } }),
    db.fileVersion.count({ where: { sha256 } }),
  ]);
  return entries + versions;
}

/**
 * Entfernt Inhalte, auf die keine Datei und keine Version mehr zeigt. Nach
 * dem Löschen der Datenbankzeilen (eigene Transaktion) aufrufen.
 * Liefert die Zahl entfernter Inhalte.
 */
export async function removeUnreferencedBlobs(hashes: Iterable<string>): Promise<number> {
  let removed = 0;
  for (const sha256 of new Set(hashes)) {
    if (!isSha256(sha256)) continue;
    await prisma.$transaction(async (tx) => {
      await lockBlob(tx, sha256);
      if ((await countBlobRefs(tx, sha256)) > 0) return;
      if (!(await exists(blobPath(sha256)))) return;
      await rm(blobPath(sha256), { force: true });
      removed++;
    });
  }
  return removed;
}
