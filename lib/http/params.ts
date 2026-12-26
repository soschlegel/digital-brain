/** Angaben aus Kopfzeilen und Adresse lesen (Range, Zahlen). */
export type ByteRange = { start: number; end: number };

/**
 * Range-Kopfzeile (`bytes=a-b`, `bytes=a-`, `bytes=-n`) für eine Datei der
 * Größe `size`: Bereich (Ende einschließlich), `null` = ohne/ignorieren
 * (ganze Datei, z. B. bei mehreren Bereichen oder anderer Einheit) oder
 * `"unsatisfiable"` (416). Genutzt vom PDF-Betrachter (pdf.js lädt große
 * Dateien in Stücken).
 */
export function parseByteRange(header: string | null, size: number): ByteRange | null | "unsatisfiable" {
  if (!header) return null;
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(header);
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (!Number.isSafeInteger(n) || n === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return "unsatisfiable";
  return { start, end };
}

/** Ganzzahliger, positiver Query-Parameter oder undefined. */
export function intParam(v: string | null): number | undefined {
  if (v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}
