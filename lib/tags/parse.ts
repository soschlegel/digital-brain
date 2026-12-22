/**
 * Stichworte im Text erkennen (reine Funktion, docs/komponenten/stichworte.md):
 * „#wort“-Angaben und eine Zeile „Stichworte: a, b, c“. Der Text selbst
 * bleibt, wie er ist — die Erkennung liefert nur Namen.
 *
 * „#wort“ zählt, wenn
 *   - vor der Raute der Zeilenanfang, Leerraum, eine öffnende Klammer, ein
 *     Anführungszeichen, Komma oder Semikolon steht (nicht „seite.html#anker“,
 *     „https://x.de/#abschnitt“, „&#38;“, „\#wort“, „C#“),
 *   - direkt danach ein Buchstabe folgt (nicht „#123“, nicht die
 *     Markdown-Überschrift „# Titel“),
 *   - es nicht in einem Code-Block (``` bzw. ~~~), in Inline-Code, im Ziel
 *     eines Markdown-Links „](…)“, in „<…>“ oder in einer Adresse steht,
 *   - es keine Farbangabe wie „#ff0000“ ist (Hex mit Ziffer).
 * Das Wort besteht aus Buchstaben, Ziffern, „-“ und „_“ (Bindestrich und
 * Unterstrich nicht am Ende) und ist höchstens TAG_NAME_MAX Zeichen lang —
 * längere „#…“-Ketten zählen gar nicht (eher Zeichensalat als Stichwort).
 *
 * Die Zeile „Stichworte: …“ (auch „Stichwörter“, „Schlagworte“,
 * „Schlagwörter“, „Tags“, „Keywords“, gern **fett**) zählt nur unter den
 * ersten bzw. letzten drei nicht leeren Zeilen außerhalb von Code und nur,
 * wenn JEDER Eintrag (getrennt durch Komma oder Semikolon) ein gültiges
 * Stichwort aus höchstens vier Wörtern ist — sonst ist es eher ein Satz
 * („Tags: Wir müssen noch klären, ob …“) und die ganze Zeile zählt nicht.
 */
import { TAG_NAME_MAX, TAGS_PER_SOURCE_MAX, cleanTagName, tagNameProblem, type TagName } from "./normalize";

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LABEL_LINE = /^\s*(?:[-*]\s+)?(?:\*\*|__)?(?:stichworte|stichwörter|schlagworte|schlagwörter|tags|keywords)(?:\*\*|__)?\s*:(?:\*\*|__)?\s*(.*)$/iu;
// Davor erlaubt: Zeilenanfang, Leerraum, öffnende Klammern, Anführungszeichen, Komma, Semikolon.
const HASHTAG = /(^|[\s(\[{"'„“‚‘«»,;])#([\p{L}][\p{L}\p{N}_-]*)/gu;
const HEX_COLOR = /^(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Text ohne Code-Blöcke: je Zeile entweder der Text oder null (Zeile gehört zu Code). */
function proseLines(text: string): Array<string | null> {
  const out: Array<string | null> = [];
  let fence: string | null = null;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const m = FENCE.exec(line);
    if (fence) {
      // Schließt nur ein Zaun derselben Art und mindestens derselben Länge.
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
      out.push(null);
      continue;
    }
    if (m) {
      fence = m[1];
      out.push(null);
      continue;
    }
    out.push(line);
  }
  return out;
}

/** Inline-Code, Link-Ziele, spitze Klammern und Adressen durch Leerzeichen ersetzen (Positionen egal). */
function stripNonProse(line: string): string {
  return (
    line
      // Inline-Code mit beliebig vielen Backticks (gleiche Anzahl schließt).
      .replace(/(`+)[\s\S]*?\1/g, " ")
      // Ziel eines Markdown-Links bzw. Bildes: ](…)
      .replace(/\]\([^)]*\)/g, "] ")
      // Autolinks und HTML: <…>
      .replace(/<[^>\n]*>/g, " ")
      // Adressen (mit Schema oder www.)
      .replace(/\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S+/gi, " ")
  );
}

function trimWord(w: string): string {
  return w.replace(/[-_]+$/u, "");
}

/** „#wort“-Angaben einer Zeile (bereits ohne Code). */
function hashtagsOf(line: string): string[] {
  const out: string[] = [];
  for (const m of stripNonProse(line).matchAll(HASHTAG)) {
    const word = trimWord(m[2]);
    if (!word || [...word].length > TAG_NAME_MAX) continue;
    if (HEX_COLOR.test(word) && /\d/.test(word)) continue;
    out.push(word);
  }
  return out;
}

/** Einträge einer Zeile „Stichworte: …“ — oder null, wenn die Zeile nicht als Liste taugt. */
export function labelLineTags(line: string): string[] | null {
  const m = LABEL_LINE.exec(line);
  if (!m) return null;
  const items = m[1]
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (items.length === 0 || items.length > TAGS_PER_SOURCE_MAX) return null;
  const out: string[] = [];
  for (const raw of items) {
    // „#a #b“ in der Zeile: das erledigt die #wort-Erkennung; hier nur einzelne Einträge.
    const item = raw.replace(/^[*_]+|[*_.]+$/g, "").trim();
    if (/\s#/.test(item)) return null;
    if (tagNameProblem(item) !== null) return null;
    if (cleanTagName(item).split(" ").length > 4) return null;
    out.push(cleanTagName(item));
  }
  return out;
}

/**
 * Alle im Text angegebenen Stichworte in der Reihenfolge des Auftretens,
 * ohne Doppelte (Schlüssel), höchstens `max`.
 */
export function extractTextTags(text: string, max = TAGS_PER_SOURCE_MAX): TagName[] {
  if (!text || (!text.includes("#") && !/:/.test(text))) return [];
  const lines = proseLines(text);
  const names: string[] = [];
  // Zeile „Stichworte: …“ unter den ersten/letzten drei nicht leeren Prosazeilen.
  const filled = lines.map((l, i) => ({ l, i })).filter((x): x is { l: string; i: number } => x.l !== null && x.l.trim() !== "");
  const edge = new Set([...filled.slice(0, 3), ...filled.slice(-3)].map((x) => x.i));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === null) continue;
    if (edge.has(i)) {
      const listed = labelLineTags(line);
      if (listed) names.push(...listed);
    }
    if (line.includes("#")) names.push(...hashtagsOf(line));
  }
  const out: TagName[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    if (tagNameProblem(raw) !== null) continue;
    const name = cleanTagName(raw);
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, key });
    if (out.length >= max) break;
  }
  return out;
}
