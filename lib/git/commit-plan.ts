/**
 * Commit einzelner Dateien über die App (MCP `commit_repo_files`) — reine
 * Prüfung und Planung, ohne git und ohne Datenbank (tests/git/commit-plan.test.ts).
 *
 * Anders als der ZIP-Import ersetzt so ein Commit nicht den ganzen Baum: Er
 * ändert NUR die genannten Pfade auf dem bisherigen Stand des Branches.
 * Pfade prüft dieselbe Funktion wie beim ZIP-Import (`checkRepoPath`).
 * Zusätzlich gegen den bestehenden Baum: Eine neue Datei darf weder einen
 * Ordner ersetzen (fast-import würde ihn samt Inhalt stillschweigend
 * entfernen) noch unter einer vorhandenen Datei liegen; Submodule werden nie
 * angefasst; gelöscht werden nur vorhandene Dateien.
 */
import { ValidationError } from "@/lib/errors";

import { assertNoPathConflicts, checkRepoPath, type PathSource } from "./zip-import";

const MB = 1024 * 1024;

export type RepoCommitLimits = {
  maxFiles: number;
  maxDeletes: number;
  maxFileBytes: number;
  maxTotalBytes: number;
  maxPathChars: number;
  maxMessageChars: number;
};

export const REPO_COMMIT_LIMITS: RepoCommitLimits = {
  /** Anzulegende bzw. zu ersetzende Dateien je Aufruf. */
  maxFiles: 200,
  /** Zu löschende Dateien je Aufruf. */
  maxDeletes: 200,
  /** Je Datei (dekodiert). */
  maxFileBytes: 5 * MB,
  /** Summe aller Dateien (dekodiert) — passt mit base64 in die Anfragegrenze schreibender Keys. */
  maxTotalBytes: 10 * MB,
  /** Zeichen je Pfad. */
  maxPathChars: 1000,
  /** Zeichen der Commit-Nachricht (wie beim ZIP-Import). */
  maxMessageChars: 2000,
};

export const COMMIT_PATH_SOURCE: PathSource = { contains: "Die Anfrage enthält", within: "In der Anfrage" };

export type CommitFileInput = {
  path: string;
  content: string;
  encoding?: "utf8" | "base64";
  /** Ausführbar (100755). Fehlt: wie die vorhandene Datei, sonst nicht ausführbar. */
  executable?: boolean;
};

export type DecodedCommitFile = { path: string; data: Buffer; executable?: boolean };

const fmtMb = (n: number) => `${Math.round(n / MB).toLocaleString("de-DE")} MB`;

/** Strenges base64 (Zeilenumbrüche erlaubt): Dekodieren und Zurückkodieren muss denselben Text ergeben. */
export function decodeBase64Strict(raw: string, path: string): Buffer {
  const text = raw.replace(/[\r\n]/g, "");
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) {
    throw new ValidationError(`Der Inhalt von „${path}“ ist kein gültiges base64.`);
  }
  const data = Buffer.from(text, "base64");
  if (data.toString("base64") !== text) throw new ValidationError(`Der Inhalt von „${path}“ ist kein gültiges base64.`);
  return data;
}

/** Ein Pfad einer Datei (kein Ordner) nach den Regeln des ZIP-Imports. */
export function checkCommitPath(raw: string): string {
  if (raw.length > REPO_COMMIT_LIMITS.maxPathChars) throw new ValidationError(`Ein Pfad ist länger als ${REPO_COMMIT_LIMITS.maxPathChars} Zeichen.`);
  const path = checkRepoPath(raw, COMMIT_PATH_SOURCE);
  if (path === null) throw new ValidationError(`„${raw.slice(0, 120)}“ ist ein Ordner — nur Dateien lassen sich schreiben oder löschen.`);
  return path;
}

/** Pfade prüfen, Inhalte dekodieren, Grenzen erzwingen. */
export function decodeCommitFiles(files: readonly CommitFileInput[], limits: RepoCommitLimits = REPO_COMMIT_LIMITS): DecodedCommitFile[] {
  if (files.length > limits.maxFiles) throw new ValidationError(`Höchstens ${limits.maxFiles} Dateien je Commit.`);
  let total = 0;
  return files.map((f) => {
    const path = checkCommitPath(f.path);
    const data = f.encoding === "base64" ? decodeBase64Strict(f.content, path) : Buffer.from(f.content, "utf8");
    if (data.length > limits.maxFileBytes) throw new ValidationError(`Die Datei „${path}“ ist größer als ${fmtMb(limits.maxFileBytes)}.`);
    total += data.length;
    if (total > limits.maxTotalBytes) throw new ValidationError(`Die Dateien sind zusammen größer als ${fmtMb(limits.maxTotalBytes)}.`);
    return { path, data, executable: f.executable };
  });
}

/** Zu löschende Pfade prüfen (doppelte Angaben → Fehler). */
export function checkDeletePaths(paths: readonly string[], limits: RepoCommitLimits = REPO_COMMIT_LIMITS): string[] {
  if (paths.length > limits.maxDeletes) throw new ValidationError(`Höchstens ${limits.maxDeletes} Löschungen je Commit.`);
  const out = paths.map(checkCommitPath);
  const seen = new Set<string>();
  for (const p of out) {
    if (seen.has(p)) throw new ValidationError(`${COMMIT_PATH_SOURCE.within} soll „${p}“ mehrfach gelöscht werden.`);
    seen.add(p);
  }
  return out;
}

/** Eintrag des bisherigen Baums (ls-tree -r: Dateien, Symlinks, Submodule). */
export type ExistingEntry = { path: string; type: "blob" | "tree" | "commit"; mode: string };

export type CommitPlan = {
  files: Array<{ path: string; data: Buffer; executable: boolean }>;
  deletes: string[];
};

function ancestors(p: string): string[] {
  const out: string[] = [];
  let i = p.indexOf("/");
  while (i >= 0) {
    out.push(p.slice(0, i));
    i = p.indexOf("/", i + 1);
  }
  return out;
}

/**
 * Prüft die gewünschten Änderungen gegen den bisherigen Baum (rekursiv, nur
 * Blätter) und legt die Modi fest. Wirft ValidationError mit dem Pfad.
 */
export function planCommit(opts: { files: readonly DecodedCommitFile[]; deletes: readonly string[]; existing: readonly ExistingEntry[] }): CommitPlan {
  const { files, deletes } = opts;
  if (files.length === 0 && deletes.length === 0) throw new ValidationError("Nichts zu tun: weder Dateien noch Löschungen angegeben.");
  assertNoPathConflicts(
    files.map((f) => f.path),
    COMMIT_PATH_SOURCE,
  );
  const written = new Set(files.map((f) => f.path));
  for (const d of deletes) {
    if (written.has(d)) throw new ValidationError(`„${d}“ soll zugleich geschrieben und gelöscht werden.`);
  }

  const byPath = new Map(opts.existing.map((e) => [e.path, e]));
  for (const d of deletes) {
    const e = byPath.get(d);
    if (!e) {
      const isDir = opts.existing.some((x) => x.path.startsWith(`${d}/`));
      throw new ValidationError(isDir ? `„${d}“ ist ein Ordner — nur einzelne Dateien lassen sich löschen.` : `Die Datei „${d}“ gibt es im Branch nicht.`);
    }
    if (e.type !== "blob") throw new ValidationError(`„${d}“ ist ein Submodul — das lässt sich hier nicht ändern.`);
  }

  // Stand nach den Löschungen: Ordner ergeben sich aus den verbliebenen Dateien.
  const deleted = new Set(deletes);
  const remaining = new Map<string, ExistingEntry>();
  const dirs = new Set<string>();
  for (const e of opts.existing) {
    if (deleted.has(e.path)) continue;
    remaining.set(e.path, e);
    for (const a of ancestors(e.path)) dirs.add(a);
  }

  const planned = files.map((f) => {
    const e = remaining.get(f.path);
    if (e && e.type !== "blob") throw new ValidationError(`„${f.path}“ ist ein Submodul — das lässt sich hier nicht ändern.`);
    if (dirs.has(f.path)) throw new ValidationError(`„${f.path}“ ist im Branch ein Ordner — eine Datei kann ihn nicht ersetzen.`);
    for (const a of ancestors(f.path)) {
      if (remaining.has(a)) throw new ValidationError(`„${a}“ ist im Branch eine Datei — „${f.path}“ kann nicht darunter liegen.`);
    }
    return { path: f.path, data: f.data, executable: f.executable ?? e?.mode === "100755" };
  });
  return { files: planned, deletes: [...deletes] };
}

/**
 * Trailer am Ende der Commit-Nachricht: Der Commit kam über einen API-Key
 * (Name und öffentlicher Anfang, nie das Geheimnis). Für jeden sichtbar, der
 * das Repo klont; die App selbst liest die Herkunft aus dem AuditLog, weil
 * ein Trailer auch per Hand geschrieben werden kann.
 */
export function commitMessageWithTrailer(message: string, key: { name: string; prefix: string } | null): string {
  const text = message.replace(/\r\n?/g, "\n").trim();
  if (!key) return text;
  const name = key.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 100) || "?";
  return `${text}\n\nDigital-Brain-API-Key: ${name} (${key.prefix})`;
}
