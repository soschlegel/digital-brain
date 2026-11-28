/**
 * Relative Links und Bilder in Markdown-Dateien eines Repos (README,
 * Dateiansicht) auflösen — rein, ohne git und ohne Rechte.
 *
 * Regeln (wie bei GitHub, aber streng):
 *  - `#anker`, Adressen mit Schema (`https:`, `mailto:` …) und `//host`
 *    bleiben unverändert (die Markdown-Darstellung entschärft sie wie bisher).
 *  - `pfad`, `./pfad`, `../pfad` gelten relativ zum Ordner der Markdown-Datei,
 *    `/pfad` relativ zur Wurzel des Repos. Query (`?…`) wird verworfen, der
 *    Anker bleibt bei Links erhalten.
 *  - Abgelehnt: Backslash, Steuerzeichen, kaputte %-Kodierung, `..` über die
 *    Wurzel hinaus und alles, was `normalizeRepoPath` nicht annimmt.
 */
import { safeRepoPath } from "./validate";

export type RepoUrlResolution =
  | { type: "keep" }
  | { type: "invalid" }
  | {
      type: "repo";
      /** Normalisierter Pfad im Repo ("" = Wurzel). */
      path: string;
      /** Endete die Angabe auf `/` (Ordner)? */
      directory: boolean;
      /** Anker ohne `#` (nur bei Links sinnvoll), sonst "". */
      hash: string;
    };

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Ordner einer Datei im Repo ("docs/a.md" → "docs", "README.md" → ""). */
export function dirOf(filePath: string): string {
  const i = filePath.lastIndexOf("/");
  return i < 0 ? "" : filePath.slice(0, i);
}

export function resolveRepoUrl(url: string, baseDir: string): RepoUrlResolution {
  const raw = url.trim();
  if (!raw || raw.startsWith("#") || raw.startsWith("//") || SCHEME.test(raw)) return { type: "keep" };
  if (raw.includes("\\") || CONTROL.test(raw) || raw.length > 4096) return { type: "invalid" };

  const hashAt = raw.indexOf("#");
  const hash = hashAt >= 0 ? raw.slice(hashAt + 1) : "";
  let rest = hashAt >= 0 ? raw.slice(0, hashAt) : raw;
  const queryAt = rest.indexOf("?");
  if (queryAt >= 0) rest = rest.slice(0, queryAt);
  if (!rest) return { type: "keep" }; // nur Query/Anker

  const fromRoot = rest.startsWith("/");
  const directory = rest.endsWith("/");
  const stack = fromRoot ? [] : baseDir.split("/").filter(Boolean);
  for (const seg of rest.split("/")) {
    if (seg === "" || seg === ".") continue;
    let decoded: string;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      return { type: "invalid" };
    }
    // Kodierte Trenner/Steuerzeichen nie als Pfadbestandteil zulassen.
    if (decoded.includes("/") || decoded.includes("\\") || CONTROL.test(decoded)) return { type: "invalid" };
    if (decoded === "..") {
      if (stack.length === 0) return { type: "invalid" };
      stack.pop();
      continue;
    }
    if (decoded === ".") continue;
    stack.push(decoded);
  }
  const path = safeRepoPath(stack.join("/"));
  if (path === null) return { type: "invalid" };
  return { type: "repo", path, directory: directory || path === "", hash };
}

/** Rasterformate, die als Bild inline ausgeliefert werden dürfen (kein SVG). */
const RASTER: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

export function rasterTypeByName(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  return RASTER[name.slice(dot + 1).toLowerCase()] ?? null;
}

/** Bildtyp aus den ersten Bytes (Signatur) oder null. */
export function sniffRasterType(data: Uint8Array): string | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => data[i + k] === b);
  if (data.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (data.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (data.length >= 6 && (at(0, 0x47, 0x49, 0x46, 0x38, 0x37, 0x61) || at(0, 0x47, 0x49, 0x46, 0x38, 0x39, 0x61))) return "image/gif";
  if (data.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

/**
 * Darf diese Datei als Bild inline gezeigt werden? Nur wenn Endung UND
 * Signatur dasselbe Rasterformat ergeben. Liefert den Content-Type oder null.
 */
export function inlineRasterType(path: string, data: Uint8Array): string | null {
  const byName = rasterTypeByName(path);
  if (!byName) return null;
  return sniffRasterType(data) === byName ? byName : null;
}
