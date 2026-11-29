/**
 * Sichere, stabile Pfade im Export-ZIP — rein (keine Datenbank, kein
 * Dateisystem). Tests: tests/export/names.test.ts.
 *
 * Titel und Dateinamen stammen von Nutzern (oder einem KI-Assistenten über
 * MCP) und landen beim Entpacken als echte Pfade auf fremden Rechnern.
 * Deshalb:
 *  - keine Pfadtrenner, keine Steuer- oder unsichtbaren Richtungszeichen,
 *    keine unter Windows verbotenen Zeichen (`<>:"/\|?*`),
 *  - keine führenden Punkte (versteckte Dateien, `.`/`..`), keine Punkte
 *    oder Leerzeichen am Ende (Windows schneidet sie ab),
 *  - keine reservierten Gerätenamen von Windows (CON, NUL, COM1 …, auch mit
 *    Endung wie `con.txt`),
 *  - Länge begrenzt (Endung bleibt erhalten),
 *  - Kollisionen ohne Rücksicht auf Groß-/Kleinschreibung und
 *    Unicode-Normalform (Windows und macOS unterscheiden das nicht) werden
 *    mit „ (2)“, „ (3)“ … aufgelöst.
 * Jeder fertige Pfad läuft zusätzlich durch assertSafeZipPath („Zip Slip“).
 */

/** Höchstlänge eines Pfadteils in Zeichen (Endung eingeschlossen). */
export const MAX_SEGMENT_LENGTH = 100;

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;
// Steuerzeichen (C0, DEL, C1) → Leerzeichen.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
// Unsichtbare Zeichen und Richtungssteuerung (täuschende Endungen wie „gpj.exe“).
const INVISIBLE = /[­​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
// Unter Windows verboten; `/` und `\` sind zugleich Pfadtrenner.
const FORBIDDEN = /[<>:"/\\|?*]/g;
// Endung: kurz, nur Buchstaben/Ziffern (sonst gilt alles als Stamm).
const EXT_RE = /^\.[\p{L}\p{N}_-]{1,16}$/u;

/** Text bereinigen: ohne Steuer-/Sonderzeichen, Leerraum zusammengefasst, ohne führende Punkte und ohne Punkte/Leerzeichen am Ende. */
export function cleanSegment(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(CONTROL, " ")
    .replace(INVISIBLE, "")
    .replace(FORBIDDEN, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "");
}

function truncate(s: string, max: number): string {
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  return chars.slice(0, max).join("").replace(/[.\s]+$/, "");
}

/** Gerätename von Windows? Maßgeblich ist der Teil vor dem ersten Punkt. */
export function isWindowsReserved(name: string): boolean {
  return WINDOWS_RESERVED.test(name.split(".")[0].trim());
}

/** Name in Stamm und (harmlose) Endung zerlegen. */
export function splitName(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return { stem: name, ext: "" };
  const ext = name.slice(dot);
  return EXT_RE.test(ext) ? { stem: name.slice(0, dot), ext } : { stem: name, ext: "" };
}

/**
 * Sicherer Stamm für einen Namen mit gegebener Endung: bereinigt, nie leer
 * (sonst `fallback`), Länge so begrenzt, dass Stamm + Endung + Zusatz
 * „ (nnn)“ in MAX_SEGMENT_LENGTH passen, kein reservierter Name.
 */
export function safeStem(raw: string, fallback: string, ext = ""): string {
  let stem = cleanSegment(raw);
  if (!stem) stem = cleanSegment(fallback) || "unbenannt";
  stem = truncate(stem, MAX_SEGMENT_LENGTH - ext.length - 6) || "unbenannt";
  if (isWindowsReserved(stem)) stem = `_${stem}`;
  return stem;
}

/** Vergleichsschlüssel: ohne Groß-/Kleinschreibung, eine Unicode-Normalform. */
export function nameKey(name: string): string {
  return name.normalize("NFC").toLowerCase();
}

/**
 * Pfade im ZIP vergeben: je Ordner eindeutige Namen (Ordner und Dateien
 * teilen sich einen Namensraum), gleicher Ordner der App → gleicher Ordner
 * im ZIP. Pfade sind POSIX (`/`), ohne führenden Schrägstrich.
 */
export class ZipPathAllocator {
  /** Ordnerpfad → belegte Schlüssel. */
  private readonly taken = new Map<string, Set<string>>();
  /** Ordnerpfad + Rohname → vergebener Ordnerpfad. */
  private readonly dirs = new Map<string, string>();

  private used(parent: string): Set<string> {
    let set = this.taken.get(parent);
    if (!set) {
      set = new Set();
      this.taken.set(parent, set);
    }
    return set;
  }

  private claim(parent: string, stem: string, ext: string): string {
    const used = this.used(parent);
    for (let i = 1; i < 100_000; i++) {
      const name = i === 1 ? `${stem}${ext}` : `${stem} (${i})${ext}`;
      const key = nameKey(name);
      if (used.has(key) || isWindowsReserved(name)) continue;
      used.add(key);
      return parent ? `${parent}/${name}` : name;
    }
    throw new Error("Kein freier Name im Export gefunden.");
  }

  /** Feste Namen (README.md, links.md …) vorab belegen. */
  reserve(parent: string, name: string): string {
    const used = this.used(parent);
    const key = nameKey(name);
    if (used.has(key)) throw new Error(`Name im Export doppelt vergeben: ${name}`);
    used.add(key);
    return parent ? `${parent}/${name}` : name;
  }

  /** Fester Ordnername (notizen, dateien, topics …); mehrfach aufrufbar. */
  reserveDir(parent: string, name: string): string {
    const memo = `${parent}\u0000\u0001${name}`;
    const known = this.dirs.get(memo);
    if (known) return known;
    const path = this.reserve(parent, name);
    this.dirs.set(memo, path);
    return path;
  }

  /** Ordner unter `parent`; derselbe Rohname liefert denselben Ordner. */
  dir(parent: string, raw: string, fallback = "Ordner"): string {
    const memo = `${parent}\u0000${raw}`;
    const known = this.dirs.get(memo);
    if (known) return known;
    const path = this.claim(parent, safeStem(raw, fallback), "");
    this.dirs.set(memo, path);
    return path;
  }

  /** Verschachtelter Ordnerpfad der App („a/b“) unter `parent`. */
  dirPath(parent: string, folder: string): string {
    let current = parent;
    for (const part of folder.split("/").filter(Boolean)) current = this.dir(current, part);
    return current;
  }

  /** Datei mit vorgegebener Endung (z. B. Titel + „.md“). */
  file(parent: string, rawStem: string, ext: string, fallback: string): string {
    return this.claim(parent, safeStem(rawStem, fallback, ext), ext);
  }

  /** Datei mit Namen aus der App (Endung aus dem Namen, falls harmlos). */
  fileFromName(parent: string, rawName: string, fallback = "Datei"): string {
    const { stem, ext } = splitName(cleanSegment(rawName));
    return this.file(parent, stem, ext, fallback);
  }

  /**
   * Gemeinsamer Stamm für mehrere Dateien eines Inhalts (Grafik: Quelltext
   * und Vorschaubild) — alle Endungen sind dann frei.
   */
  stem(parent: string, rawStem: string, exts: string[], fallback: string): { [ext: string]: string } {
    const used = this.used(parent);
    const longest = exts.reduce((n, e) => Math.max(n, e.length), 0);
    const base = safeStem(rawStem, fallback, exts.find((e) => e.length === longest) ?? "");
    for (let i = 1; i < 100_000; i++) {
      const stem = i === 1 ? base : `${base} (${i})`;
      const names = exts.map((e) => `${stem}${e}`);
      if (names.some((n) => used.has(nameKey(n)) || isWindowsReserved(n))) continue;
      const out: { [ext: string]: string } = {};
      for (const [j, e] of exts.entries()) {
        used.add(nameKey(names[j]));
        out[e] = parent ? `${parent}/${names[j]}` : names[j];
      }
      return out;
    }
    throw new Error("Kein freier Name im Export gefunden.");
  }
}

/**
 * Letzte Prüfung jedes Pfads vor dem Schreiben ins ZIP („Zip Slip“): relativ,
 * nur `/` als Trenner, keine leeren, `.`- oder `..`-Teile, keine
 * Laufwerksangabe, keine Steuerzeichen. Wirft bei Verstoß.
 */
export function assertSafeZipPath(p: string): void {
  const bad =
    !p ||
    p.startsWith("/") ||
    p.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(p) ||
    /^[A-Za-z]:/.test(p) ||
    p.split("/").some((s) => s === "" || s === "." || s === ".." || s.includes(":") || s.length > MAX_SEGMENT_LENGTH * 4);
  if (bad) throw new Error(`Unsicherer Pfad im Export: ${JSON.stringify(p)}`);
}

/** Relativer Verweis von einer Datei im ZIP auf eine andere, als Markdown-taugliche Adresse. */
export function relativeHref(fromFile: string, toFile: string): string {
  const from = fromFile.split("/").slice(0, -1);
  const to = toFile.split("/");
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  const parts = [...from.slice(i).map(() => ".."), ...to.slice(i)];
  // Prozent-Kodierung je Teil; Klammern zusätzlich, damit Markdown-Links nicht vorzeitig enden.
  return parts.map((s) => (s === ".." ? s : encodeURIComponent(s).replace(/\(/g, "%28").replace(/\)/g, "%29"))).join("/");
}

/** Externe Adresse so kodieren, dass sie als Markdown-Linkziel nicht vorzeitig endet. */
export function markdownUrl(url: string): string {
  return url.replace(/[\s()<>`]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
}

/** Bereits komprimierte Formate: im ZIP nur speichern (Komprimieren kostet CPU und bringt nichts). */
const STORED_EXTENSIONS = new Set([
  "jpg", "jpeg", "png", "gif", "webp", "avif", "heic", "heif", "jxl",
  "zip", "gz", "tgz", "bz2", "xz", "7z", "rar", "zst", "br", "lz4",
  "mp4", "m4v", "mov", "mkv", "webm", "avi", "wmv", "mp3", "m4a", "aac", "ogg", "oga", "opus", "flac",
  "pdf", "docx", "xlsx", "pptx", "odt", "ods", "odp", "epub", "jar", "apk", "woff", "woff2",
]);

export function isPrecompressed(name: string): boolean {
  const dot = name.lastIndexOf(".");
  return dot >= 0 && STORED_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}
