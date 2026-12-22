/**
 * „+ Eintrag“ unter einer Aufgabenliste der gelesenen Notiz — reine
 * Textoperation (ohne Datenbank), geprüft in tests/tasks/list-append.test.ts.
 *
 * Die Oberfläche kennt die Liste nur über ihre erste Zeile im Markdown
 * (Quellposition aus dem Syntaxbaum) und deren Wortlaut (`listAnchor`). Der
 * Server prüft beides gegen den aktuellen Text: Stimmt die Zeile nicht mehr
 * (anderswo geändert), wird die Liste über den Wortlaut gesucht — nur wenn
 * er genau einmal vorkommt. Sonst `null` (Konflikt, nichts wird geschrieben).
 *
 * Angehängt wird ans Ende der obersten Ebene der Liste: nach dem letzten
 * Eintrag samt seinen Unterpunkten, mit Einrückung, Zitat-Präfix und
 * Listenzeichen der Liste (nummerierte Listen zählen weiter). Zeilenenden
 * (LF/CRLF) bleiben, wie sie sind.
 */

const QUOTE_RE = /^((?:[ \t]*>[ \t]?)*)/;
const ITEM_RE = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/;
const HR_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const FENCE_RE = /^[ \t]*(`{3,}|~{3,})/;
const BOX_RE = /^\[[ xX]\](?:[ \t]|$)/;
/** Was einen Absatz beendet (keine Fortsetzungszeile eines Eintrags). */
const BLOCK_START_RE = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|`{3,}|~{3,}|<|\|)/;

/** Wortlaut der ersten Listenzeile zum Wiederfinden; Häkchen zählen nicht (Abhaken ändert sie). */
export function listAnchor(line: string): string {
  return line.replace(/\r$/, "").replace(/\[[xX]\]/, "[ ]").trimEnd();
}

/** Breite des Einzugs in Spalten (Tab bis zur nächsten Vierer-Spalte). */
function columns(ws: string): number {
  let col = 0;
  for (const ch of ws) col = ch === "\t" ? col + 4 - (col % 4) : col + 1;
  return col;
}

function quoteDepth(prefix: string): number {
  return (prefix.match(/>/g) ?? []).length;
}

type Item = { quote: string; indent: string; cols: number; marker: string; contentCols: number; content: string };

function parseItem(raw: string): Item | null {
  const quote = QUOTE_RE.exec(raw)?.[1] ?? "";
  const body = raw.slice(quote.length);
  if (HR_RE.test(body)) return null;
  const m = ITEM_RE.exec(body);
  if (!m) return null;
  const cols = columns(m[1]);
  const spaces = columns(m[3]);
  // CommonMark: mehr als 4 Leerzeichen nach dem Zeichen gehören zum Inhalt (eingerückter Code).
  const gap = spaces === 0 || spaces > 4 ? 1 : spaces;
  return { quote, indent: m[1], cols, marker: m[2], contentCols: cols + m[2].length + gap, content: m[4] };
}

function sameKind(a: string, b: string): boolean {
  const ordered = (x: string) => /^\d/.test(x);
  if (ordered(a) !== ordered(b)) return false;
  return ordered(a) ? a.slice(-1) === b.slice(-1) : a === b;
}

/** Zeilen in Codeblöcken (``` bzw. ~~~ am Zeilenanfang, auch im Zitat). */
function fencedLines(lines: readonly string[]): boolean[] {
  const out: boolean[] = [];
  let fence: string | null = null;
  for (const raw of lines) {
    const body = raw.slice((QUOTE_RE.exec(raw)?.[1] ?? "").length);
    const f = FENCE_RE.exec(body);
    if (fence) {
      out.push(true);
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^[ \t]*[`~]+[ \t]*$/.test(body)) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      out.push(true);
      continue;
    }
    out.push(false);
  }
  return out;
}

export type ListRef = {
  /** Erste Zeile der Liste, 1-basiert (Quellposition wie im Syntaxbaum). */
  line: number;
  /** `listAnchor` dieser Zeile, wie die Oberfläche sie kannte. */
  anchor: string;
};

/** Startzeile (0-basiert) der Liste im aktuellen Text oder null. */
function findStart(lines: readonly string[], fenced: readonly boolean[], ref: ListRef): number | null {
  const strip = (l: string) => l.replace(/\r$/, "");
  const fits = (i: number) => !fenced[i] && parseItem(strip(lines[i])) !== null && listAnchor(lines[i]) === ref.anchor;
  const at = ref.line - 1;
  if (at >= 0 && at < lines.length && fits(at)) return at;
  const hits: number[] = [];
  for (let i = 0; i < lines.length; i++) if (fits(i)) hits.push(i);
  return hits.length === 1 ? hits[0] : null;
}

/**
 * Hängt `- [ ] <text>` ans Ende der obersten Ebene dieser Aufgabenliste.
 * `text` ist bereits eine geprüfte, einzeilige Eingabe. Liefert den neuen
 * Text und die Zeile (0-basiert) des neuen Eintrags — oder null, wenn die
 * Liste nicht (mehr) eindeutig da ist oder keine Aufgabenliste ist.
 */
export function appendToTaskList(markdown: string, ref: ListRef, text: string): { content: string; line: number } | null {
  const lines = markdown.split("\n");
  const raw = (i: number) => lines[i].replace(/\r$/, "");
  const fenced = fencedLines(lines);
  const start = findStart(lines, fenced, ref);
  if (start === null) return null;
  const first = parseItem(raw(start))!;
  const depth = quoteDepth(first.quote);

  const siblings: Array<{ line: number; item: Item }> = [{ line: start, item: first }];
  let content = first.contentCols;
  let last = start;
  let prevBlank = false;
  let fence: string | null = null;
  for (let j = start + 1; j < lines.length; j++) {
    const r = raw(j);
    const quote = QUOTE_RE.exec(r)?.[1] ?? "";
    const body = r.slice(quote.length);
    if (!body.trim()) {
      if (quoteDepth(quote) < depth) break;
      prevBlank = true;
      continue;
    }
    if (quoteDepth(quote) !== depth) break;
    const cols = columns(/^[ \t]*/.exec(body)![0]);
    if (fence) {
      if (cols >= content) {
        last = j;
        if (new RegExp(`^[ \\t]*${fence[0] === "`" ? "`" : "~"}{${fence.length},}[ \\t]*$`).test(body)) fence = null;
        prevBlank = false;
        continue;
      }
      fence = null;
    }
    if (cols >= content) {
      // Unterpunkte, Fortsetzungen und Codeblöcke des Eintrags.
      last = j;
      const f = FENCE_RE.exec(body);
      if (f) fence = f[1];
      prevBlank = false;
      continue;
    }
    const item = parseItem(r);
    if (item && sameKind(item.marker, first.marker) && item.cols >= first.cols) {
      siblings.push({ line: j, item });
      content = item.contentCols;
      last = j;
      prevBlank = false;
      continue;
    }
    // Faule Fortsetzung eines Absatzes (Zeile ohne Einzug direkt darunter).
    if (!prevBlank && !item && !HR_RE.test(body) && !BLOCK_START_RE.test(body)) {
      last = j;
      continue;
    }
    break;
  }

  if (!siblings.some((s) => BOX_RE.test(s.item.content))) return null;

  const tail = siblings[siblings.length - 1];
  const marker = /^\d/.test(first.marker) ? `${Number.parseInt(tail.item.marker, 10) + 1}${tail.item.marker.slice(-1)}` : first.marker;
  const entry = `${first.quote}${first.indent}${marker} [ ] ${text}`;
  // Lockere Liste (Leerzeile zwischen den Einträgen): so weiterführen.
  const before = siblings.length > 1 ? raw(tail.line - 1) : "x";
  const loose = !before.slice((QUOTE_RE.exec(before)?.[1] ?? "").length).trim();
  const crlf = lines[last].endsWith("\r") || (last === lines.length - 1 && markdown.includes("\r\n"));
  const eol = crlf ? "\r" : "";
  const insert = loose ? [first.quote.trimEnd(), entry] : [entry];
  const atEnd = last === lines.length - 1;
  if (atEnd && crlf && !lines[last].endsWith("\r")) lines[last] += "\r";
  const added = insert.map((l, i) => (atEnd && i === insert.length - 1 ? l : l + eol));
  lines.splice(last + 1, 0, ...added);
  return { content: lines.join("\n"), line: last + insert.length };
}
