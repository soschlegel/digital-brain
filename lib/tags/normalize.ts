/**
 * Regeln für Stichworte (reine Funktionen, docs/komponenten/stichworte.md):
 * Schreibweise säubern, Vergleichsschlüssel bilden, Gültigkeit prüfen.
 *
 * Zwei Stichworte sind dasselbe, wenn ihr Schlüssel gleich ist: Unicode-NFC,
 * getrimmt, Leerraum zu einem Leerzeichen zusammengefasst, kleingeschrieben.
 * „Beikost“, „ beikost “ und „BEIKOST“ landen so beim selben Stichwort.
 */
import { ValidationError } from "@/lib/errors";

/** Höchstlänge eines Stichworts (Zeichen nach dem Säubern). */
export const TAG_NAME_MAX = 40;
/** Höchstens so viele Stichworte je Notiz, Link oder Datei. */
export const TAGS_PER_SOURCE_MAX = 20;

/** Quellarten mit Stichworten (Grafiken und Repos bewusst nicht). */
export const TAG_SOURCE_TYPES = ["NOTE", "BOOKMARK", "FILE"] as const;
export type TagSourceType = (typeof TAG_SOURCE_TYPES)[number];

// Steuerzeichen (auch Zeilenumbrüche, Tabs), Komma, Semikolon und Raute
// sind ausgeschlossen: Komma/Semikolon trennen Stichworte in Eingaben und in
// der Zeile „Stichworte: …“, die Raute leitet „#wort“ ein.
const FORBIDDEN = /[\p{Cc}\p{Cf}\u2028\u2029,;#]/u;

/** Schreibweise säubern: NFC, Leerraum zusammengefasst, führende „#“ weg. Prüft nichts. */
export function cleanTagName(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/^[\s#]+/u, "")
    .replace(/[\s\u00a0]+/gu, " ")
    .trim();
}

/** Vergleichsschlüssel einer (gesäuberten oder rohen) Schreibweise. */
export function tagKey(raw: string): string {
  return cleanTagName(raw).toLowerCase();
}

/** Grund, warum eine Schreibweise kein gültiges Stichwort ist — oder null. */
export function tagNameProblem(raw: string): string | null {
  // Zeilenumbrüche und Tabs vor dem Säubern prüfen (das Säubern machte daraus Leerzeichen).
  if (/[\r\n\t\u2028\u2029]/u.test(raw)) return "Ein Stichwort darf keinen Zeilenumbruch enthalten.";
  const name = cleanTagName(raw);
  if (!name) return "Stichwort fehlt.";
  if ([...name].length > TAG_NAME_MAX) return `Stichwort ist zu lang (höchstens ${TAG_NAME_MAX} Zeichen).`;
  if (FORBIDDEN.test(name)) return "Ein Stichwort darf kein Komma, Semikolon, # oder Steuerzeichen enthalten.";
  if (!/[\p{L}\p{N}]/u.test(name)) return "Ein Stichwort braucht mindestens einen Buchstaben oder eine Ziffer.";
  return null;
}

export type TagName = { name: string; key: string };

/** Gültiges Stichwort aus einer Eingabe — sonst ValidationError mit deutscher Meldung. */
export function parseTagName(raw: string): TagName {
  const problem = tagNameProblem(raw);
  if (problem) throw new ValidationError(problem);
  const name = cleanTagName(raw);
  return { name, key: name.toLowerCase() };
}

/**
 * Liste von Stichworten (Eingabe von MCP oder Formular): säubern, prüfen,
 * Doppelte (gleicher Schlüssel) zusammenfassen — die erste Schreibweise
 * gewinnt. Mehr als `max` → ValidationError.
 */
export function parseTagList(raw: readonly string[], max = TAGS_PER_SOURCE_MAX): TagName[] {
  const out: TagName[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const t = parseTagName(r);
    if (seen.has(t.key)) continue;
    seen.add(t.key);
    out.push(t);
  }
  if (out.length > max) throw new ValidationError(`Höchstens ${max} Stichworte je Eintrag.`);
  return out;
}

/** Adresse der Seite „alles zu diesem Stichwort“. */
export function tagHref(key: string): string {
  return `/stichworte/${encodeURIComponent(key)}`;
}
