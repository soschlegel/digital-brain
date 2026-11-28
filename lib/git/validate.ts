/**
 * Strenge Prüfung aller Werte, die als Argument an `git` gehen (Refs,
 * Revisionen, Pfade im Repo, Repo-Kurznamen). Reine Funktionen, vollständig
 * in tests/git/validate.test.ts geprüft.
 *
 * Grundsätze:
 * - Nichts, was mit `-` beginnt, erreicht git als eigenständiges Argument
 *   (zusätzlich setzen die Aufrufer `--end-of-options` bzw. `--`).
 * - Keine Steuerzeichen, keine `..`-Segmente, keine absoluten Pfade.
 * - Refs nach den Regeln von `git check-ref-format`, etwas strenger.
 */
import { ValidationError } from "@/lib/errors";

/** Höchstlänge eines Ref-Namens (ohne `refs/heads/`). */
export const MAX_REF_LENGTH = 200;
/** Höchstlänge eines Pfads im Repo. */
export const MAX_PATH_LENGTH = 4096;

// Steuerzeichen (inkl. DEL) — in Refs und Pfaden nie erlaubt.
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * Kurzer Ref-Name (Branch oder Tag, z. B. `main`, `feature/x`, `v1.2.0`)
 * nach `git check-ref-format`, zusätzlich: kein führendes `-`, keine
 * Leerzeichen, Länge begrenzt.
 */
export function isValidRefName(name: string): boolean {
  if (typeof name !== "string" || name.length === 0 || name.length > MAX_REF_LENGTH) return false;
  if (CONTROL.test(name)) return false;
  if (/[\s~^:?*[\\]/.test(name)) return false;
  if (name.startsWith("-") || name.startsWith("/") || name.endsWith("/") || name.endsWith(".")) return false;
  if (name.includes("..") || name.includes("//") || name.includes("@{") || name === "@") return false;
  for (const part of name.split("/")) {
    if (part.startsWith(".") || part.endsWith(".lock")) return false;
  }
  // Kurzformen, die git als Revision anders deuten würde.
  if (name === "HEAD" || name.startsWith("refs/")) return false;
  return true;
}

export function assertRefName(name: string, what = "Branch- oder Tag-Name"): string {
  if (!isValidRefName(name)) throw new ValidationError(`Ungültiger ${what}.`);
  return name;
}

/** Vollständige oder abgekürzte Commit-Id (SHA-1 oder SHA-256, hex). */
export function isCommitId(value: string): boolean {
  return /^[0-9a-f]{4,64}$/.test(value);
}

/** Vollständige Objekt-Id (40 bzw. 64 Hex-Zeichen). */
export function isFullObjectId(value: string): boolean {
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
}

/**
 * Revision aus Nutzereingabe: Commit-Id oder kurzer Ref-Name. Ausdrücke wie
 * `main~2`, `HEAD^`, `a..b` oder `@{-1}` sind bewusst nicht erlaubt.
 */
export function isValidRevision(value: string): boolean {
  return isCommitId(value) || isValidRefName(value);
}

export function assertRevision(value: string): string {
  if (!isValidRevision(value)) throw new ValidationError("Ungültige Revision.");
  return value;
}

/**
 * Normalisiert einen Pfad im Repo: `/` als Trenner, ohne führende/folgende
 * Schrägstriche, leere Segmente entfernt. Abgelehnt: `..`/`.`-Segmente,
 * Steuerzeichen, Backslash, Doppelpunkt am Anfang (git deutet `:` in
 * `rev:pfad` sonst um), überlange Pfade. "" = Wurzel.
 */
export function normalizeRepoPath(input: string): string {
  if (typeof input !== "string") throw new ValidationError("Ungültiger Pfad.");
  if (input.length > MAX_PATH_LENGTH) throw new ValidationError("Pfad ist zu lang.");
  if (CONTROL.test(input) || input.includes("\\")) throw new ValidationError("Ungültiger Pfad.");
  const parts = input.split("/").filter((p) => p.length > 0);
  for (const p of parts) {
    if (p === "." || p === "..") throw new ValidationError("Ungültiger Pfad.");
  }
  const out = parts.join("/");
  if (out.startsWith(":")) throw new ValidationError("Ungültiger Pfad.");
  return out;
}

/** Nicht werfende Variante. */
export function safeRepoPath(input: string): string | null {
  try {
    return normalizeRepoPath(input);
  } catch {
    return null;
  }
}

/**
 * Kurzname eines Repos (Teil der Git-Adresse `/git/<projekt>/<slug>.git`):
 * Kleinbuchstaben, Ziffern, `-`, `_`, `.`; beginnt mit Buchstabe/Ziffer,
 * endet nicht auf `.git`, kein `..`.
 */
export function isValidRepoSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,79}$/.test(slug) && !slug.endsWith(".git") && !slug.includes("..") && !slug.endsWith(".");
}

/** Vorschlag für einen Kurznamen aus einem Anzeigenamen. */
export function repoSlugFrom(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/\.git$/, "")
    .replace(/[-.]+$/, "")
    .slice(0, 80)
    .replace(/[-.]+$/, "");
  return s || "repo";
}

/** Id aus der Datenbank (cuid) — einzige Quelle für Pfade unter DATA_DIR/repos. */
export function isRepoId(id: string): boolean {
  return /^[a-z0-9]{8,40}$/.test(id);
}
