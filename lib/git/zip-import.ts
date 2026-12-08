/**
 * ZIP für den Import in ein Repo lesen und streng prüfen (yauzl).
 *
 * Grundsätze (ZIP kommt vom Nutzer, ist also feindlich anzunehmen):
 * - Nie ins Dateisystem entpacken: Inhalte gehen als Datenstrom direkt an
 *   `git fast-import` (repo-git.ts), Pfade nur als Daten an git.
 * - Grenzen: Größe des ZIPs, Zahl der Einträge, Größe je Datei und Summe —
 *   erst nach den Angaben des Verzeichnisses, beim Lesen nochmals gezählt
 *   (eine ZIP-Bombe mit gefälschten Größen bricht beim Streamen ab).
 * - Pfade: kein `..`, nichts Absolutes, kein Laufwerk, kein Backslash,
 *   keine Steuerzeichen, kein `.git`; keine Symlinks, keine Sonderdateien,
 *   keine verschlüsselten Einträge.
 */
import { Transform, type Readable } from "node:stream";

import yauzl from "yauzl";

import { ValidationError } from "@/lib/errors";

export type ZipImportLimits = {
  /** Größe des hochgeladenen ZIPs. */
  maxZipBytes: number;
  /** Dateien (ohne Ordnereinträge). */
  maxFiles: number;
  /** Summe der entpackten Größen. */
  maxTotalBytes: number;
  /** Je Datei entpackt. */
  maxFileBytes: number;
};

export const ZIP_IMPORT_LIMITS: ZipImportLimits = {
  maxZipBytes: 50 * 1024 * 1024,
  maxFiles: 5000,
  maxTotalBytes: 200 * 1024 * 1024,
  maxFileBytes: 50 * 1024 * 1024,
};

const MB = 1024 * 1024;
const fmtCount = (n: number) => n.toLocaleString("de-DE");
const fmtMb = (n: number) => `${Math.round(n / MB).toLocaleString("de-DE")} MB`;

export type ZipImportFile = {
  /** Pfad im Repo (geprüft, ggf. ohne gemeinsamen Wurzelordner). */
  path: string;
  /** Entpackte Größe laut Verzeichnis — beim Lesen erzwungen. */
  size: number;
  executable: boolean;
  /** Inhalt als Datenstrom (zählt mit, bricht bei Abweichung ab). */
  open: () => Promise<Readable>;
};

export type ImportZip = {
  files: ZipImportFile[];
  /** Entfernter gemeinsamer Wurzelordner (wie bei GitHub-ZIPs) oder null. */
  strippedRoot: string | null;
  totalBytes: number;
  close: () => void;
};

// ---------------------------------------------------------------------------
// Pfade (rein)
// ---------------------------------------------------------------------------

/** Steuerzeichen (C0, DEL, C1) sind in Pfaden nie erlaubt. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
/** `.git` und seine Schreibweisen, die Windows/NTFS als `.git` liest. */
const GIT_DIR = /^(\.git[. ]*|git~\d+)$/i;

/**
 * Wer den Pfad liefert — nur für die Fehlertexte. Dieselbe Prüfung gilt für
 * Einträge eines ZIP-Imports und für Pfade eines Commits über MCP
 * (`commit_repo_files`), damit beide Wege dieselben Pfade ablehnen.
 */
export type PathSource = {
  /** Satzanfang, z. B. „Das ZIP enthält“. */
  contains: string;
  /** Ort für „mehrfach“/„zugleich“, z. B. „Im ZIP“. */
  within: string;
};

export const ZIP_PATH_SOURCE: PathSource = { contains: "Das ZIP enthält", within: "Im ZIP" };

/**
 * Prüft einen Pfad für eine Datei im Repo. Rückgabe: normierter Pfad, `null`
 * für Ordner (Name endet auf `/`); wirft `ValidationError` mit
 * verständlichem Text. Abgelehnt: Backslash, Steuerzeichen, absolute Pfade
 * und Laufwerke, leere/`.`/`..`-Abschnitte, `.git` (auch NTFS-Schreibweisen),
 * zu lange Pfade bzw. Abschnitte.
 */
export function checkRepoPath(name: string, source: PathSource = ZIP_PATH_SOURCE): string | null {
  const shown = JSON.stringify(name.length > 120 ? `${name.slice(0, 120)}…` : name);
  const has = source.contains;
  if (name === "") throw new ValidationError(`${has} einen leeren Pfad.`);
  if (name.includes("\\")) throw new ValidationError(`${has} einen Pfad mit Backslash (${shown}) — nicht erlaubt.`);
  if (CONTROL.test(name)) throw new ValidationError(`${has} einen Pfad mit Steuerzeichen (${shown}).`);
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) throw new ValidationError(`${has} einen absoluten Pfad (${shown}) — nicht erlaubt.`);
  if (Buffer.byteLength(name, "utf8") > 4096) throw new ValidationError(`${has} einen zu langen Pfad.`);
  const isDir = name.endsWith("/");
  const segments = (isDir ? name.slice(0, -1) : name).split("/");
  for (const s of segments) {
    if (s === "") throw new ValidationError(`${has} einen Pfad mit leerem Abschnitt (${shown}).`);
    if (s === "." || s === "..") throw new ValidationError(`${has} einen Pfad mit „${s}“ (${shown}) — nicht erlaubt.`);
    if (GIT_DIR.test(s)) throw new ValidationError(`${has} ein .git-Verzeichnis (${shown}) — nicht erlaubt.`);
    if (Buffer.byteLength(s, "utf8") > 255) throw new ValidationError(`${has} einen zu langen Datei- oder Ordnernamen.`);
  }
  return isDir ? null : segments.join("/");
}

/** Eintragsname aus dem ZIP prüfen (siehe `checkRepoPath`). */
export function checkZipPath(name: string): string | null {
  return checkRepoPath(name, ZIP_PATH_SOURCE);
}

/**
 * Liegen alle Dateien in genau einem Wurzelordner (wie bei GitHub-ZIPs
 * `repo-main/…`), wird er entfernt. Rückgabe: Name des Ordners oder null.
 */
export function singleRootFolder(paths: readonly string[]): string | null {
  if (paths.length === 0) return null;
  let root: string | null = null;
  for (const p of paths) {
    const slash = p.indexOf("/");
    if (slash < 0) return null;
    const first = p.slice(0, slash);
    if (root === null) root = first;
    else if (root !== first) return null;
  }
  return root;
}

/** Datei und gleichnamiger Ordner (`a` und `a/b`) bzw. doppelte Pfade → Fehler. */
export function assertNoPathConflicts(paths: readonly string[], source: PathSource = ZIP_PATH_SOURCE): void {
  const files = new Set<string>();
  for (const p of paths) {
    if (files.has(p)) throw new ValidationError(`${source.within} kommt die Datei „${p}“ mehrfach vor.`);
    files.add(p);
  }
  for (const p of paths) {
    let i = p.indexOf("/");
    while (i >= 0) {
      const prefix = p.slice(0, i);
      if (files.has(prefix)) throw new ValidationError(`${source.within} ist „${prefix}“ zugleich Datei und Ordner.`);
      i = p.indexOf("/", i + 1);
    }
  }
}

// ---------------------------------------------------------------------------
// Einträge
// ---------------------------------------------------------------------------

const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;
const S_IFLNK = 0o120000;

/** Unix-Rechte aus den externen Attributen (nur wenn das ZIP unter Unix/macOS entstand). */
function unixMode(entry: yauzl.Entry): number | null {
  const host = entry.versionMadeBy >> 8;
  if (host !== 3 && host !== 19) return null;
  const mode = (entry.externalFileAttributes >>> 16) & 0xffff;
  return mode === 0 ? null : mode;
}

/** Namen dekodieren: UTF-8-Flag, sonst Info-ZIP-Unicode-Feld, sonst UTF-8 wenn gültig, sonst Latin-1. */
function decodeName(entry: yauzl.Entry): string {
  const raw = entry.fileNameRaw ?? (entry.fileName as unknown as Buffer);
  if (entry.generalPurposeBitFlag & 0x800) return raw.toString("utf8");
  const unicode = entry.extraFields?.find((f) => f.id === 0x7075);
  if (unicode && unicode.data.length > 5 && unicode.data[0] === 1) return unicode.data.subarray(5).toString("utf8");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    return raw.toString("latin1");
  }
}

function openZip(buffer: Buffer): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    // decodeStrings: false — Namen prüfen wir selbst (eigene Fehlertexte,
    // kein stilles Umschreiben von Backslashes).
    yauzl.fromBuffer(buffer, { lazyEntries: true, autoClose: false, decodeStrings: false, validateEntrySizes: true }, (err, zip) => {
      if (err || !zip) reject(new ValidationError("Die Datei ist kein gültiges ZIP."));
      else resolve(zip);
    });
  });
}

function readEntries(zip: yauzl.ZipFile, maxEntries: number): Promise<yauzl.Entry[]> {
  return new Promise((resolve, reject) => {
    const entries: yauzl.Entry[] = [];
    zip.on("entry", (e: yauzl.Entry) => {
      entries.push(e);
      if (entries.length > maxEntries) {
        reject(new ValidationError(`Das ZIP enthält mehr als ${fmtCount(maxEntries)} Einträge.`));
        return;
      }
      zip.readEntry();
    });
    zip.on("end", () => resolve(entries));
    zip.on("error", () => reject(new ValidationError("Das ZIP ist beschädigt (Inhaltsverzeichnis nicht lesbar).")));
    zip.readEntry();
  });
}

/** Zählt beim Lesen mit; mehr Bytes als angegeben → Abbruch (ZIP-Bombe). */
function countingStream(expected: number, path: string): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      seen += chunk.length;
      if (seen > expected) cb(new ValidationError(`Die Datei „${path}“ im ZIP ist größer als angegeben — Import abgebrochen.`));
      else cb(null, chunk);
    },
    flush(cb) {
      if (seen !== expected) cb(new ValidationError(`Die Datei „${path}“ im ZIP ist unvollständig.`));
      else cb();
    },
  });
}

/**
 * Öffnet und prüft ein ZIP vollständig anhand seines Verzeichnisses. Die
 * Inhalte werden erst beim Import gelesen (`open`), dabei nochmals gezählt.
 */
export async function openImportZip(buffer: Buffer, limits: ZipImportLimits = ZIP_IMPORT_LIMITS): Promise<ImportZip> {
  if (buffer.length > limits.maxZipBytes) throw new ValidationError(`Das ZIP ist größer als ${fmtMb(limits.maxZipBytes)}.`);
  const zip = await openZip(buffer);
  try {
    // Ordnereinträge zählen mit (großzügig), damit ein Verzeichnis aus
    // Millionen leerer Einträge nicht erst vollständig gelesen wird.
    const entries = await readEntries(zip, limits.maxFiles * 4);
    const files: Array<{ path: string; entry: yauzl.Entry; executable: boolean }> = [];
    let total = 0;
    for (const entry of entries) {
      const name = decodeName(entry);
      const mode = unixMode(entry);
      const type = mode === null ? null : mode & S_IFMT;
      if (type === S_IFLNK) throw new ValidationError(`Das ZIP enthält einen symbolischen Link („${name}“) — nicht erlaubt.`);
      const path = checkZipPath(name);
      if (path === null || type === S_IFDIR) continue;
      if (type !== null && type !== S_IFREG) throw new ValidationError(`Das ZIP enthält eine Sonderdatei („${name}“) — nicht erlaubt.`);
      if (entry.isEncrypted()) throw new ValidationError(`Das ZIP enthält verschlüsselte Dateien („${name}“) — nicht unterstützt.`);
      if (entry.compressionMethod !== 0 && entry.compressionMethod !== 8) {
        throw new ValidationError(`Die Datei „${name}“ ist mit einem nicht unterstützten Verfahren gepackt (nur „Deflate“ oder ungepackt).`);
      }
      if (entry.uncompressedSize > limits.maxFileBytes) throw new ValidationError(`Die Datei „${name}“ ist entpackt größer als ${fmtMb(limits.maxFileBytes)}.`);
      total += entry.uncompressedSize;
      if (total > limits.maxTotalBytes) throw new ValidationError(`Das ZIP ist entpackt größer als ${fmtMb(limits.maxTotalBytes)}.`);
      files.push({ path, entry, executable: mode !== null && (mode & 0o111) !== 0 });
      if (files.length > limits.maxFiles) throw new ValidationError(`Das ZIP enthält mehr als ${fmtCount(limits.maxFiles)} Dateien.`);
    }
    if (files.length === 0) throw new ValidationError("Das ZIP enthält keine Dateien.");

    const root = singleRootFolder(files.map((f) => f.path));
    const result: ZipImportFile[] = files.map((f) => {
      const path = root ? f.path.slice(root.length + 1) : f.path;
      return {
        path,
        size: f.entry.uncompressedSize,
        executable: f.executable,
        open: () =>
          new Promise<Readable>((resolve, reject) => {
            zip.openReadStream(f.entry, (err, stream) => {
              if (err || !stream) return reject(new ValidationError(`Die Datei „${f.path}“ im ZIP ist beschädigt.`));
              const counter = countingStream(f.entry.uncompressedSize, f.path);
              stream.on("error", (e) => counter.destroy(e instanceof ValidationError ? e : new ValidationError(`Die Datei „${f.path}“ im ZIP ist beschädigt.`)));
              resolve(stream.pipe(counter));
            });
          }),
      };
    });
    assertNoPathConflicts(result.map((f) => f.path));
    return { files: result, strippedRoot: root, totalBytes: total, close: () => zip.close() };
  } catch (err) {
    zip.close();
    throw err;
  }
}

/** Liest einen Datenstrom bis zur Grenze in den Speicher; darüber → ValidationError. */
export async function readLimited(source: ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  const iterable: AsyncIterable<Uint8Array> =
    Symbol.asyncIterator in source ? (source as AsyncIterable<Uint8Array>) : streamIterable(source as ReadableStream<Uint8Array>);
  for await (const chunk of iterable) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new ValidationError(`Das ZIP ist größer als ${fmtMb(maxBytes)}.`);
    chunks.push(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
  }
  return Buffer.concat(chunks);
}

async function* streamIterable(stream: ReadableStream<Uint8Array>): AsyncIterable<Uint8Array> {
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value) yield value;
    }
  } finally {
    reader.releaseLock();
  }
}
