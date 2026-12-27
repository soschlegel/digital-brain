/**
 * Interne Verweise in Markdown erkennen — rein (keine Datenbank, kein
 * next/*), damit Server (Verweistabelle, MCP) und Browser (Darstellung der
 * Notiz, Editor-Vorschau) dieselbe Regel nutzen. Tests:
 * tests/content/reference-parse.test.ts.
 *
 * Erkannte Adressen (relativ oder mit einer der erlaubten Herkünfte, z. B.
 * der öffentlichen Adresse der App):
 *   /verweis/<notiz|datei|link|grafik>/<id>          stabile Adresse (Auswahl-Dialog)
 *   /api/files/<id>/content[?…]                      eingebettete Bilder, Anhänge
 *   /api/grafiken/<id>/vorschau                      Vorschaubild einer Grafik
 *   /projekte/<p>[/topics/<t>]/<notizen|dateien|links|grafiken>/<id>[/…]
 *                                                   Adressen der Detailseiten (ältere Links)
 *
 * Ignoriert werden Codeblöcke (umzäunt und eingerückt), Inline-Code und
 * alles andere (externe Adressen, Ordneransichten, „/notizen/neu“).
 */

export const REFERENCE_TYPES = ["NOTE", "FILE", "BOOKMARK", "DIAGRAM"] as const;
export type ReferenceType = (typeof REFERENCE_TYPES)[number];
export type ContentReference = { type: ReferenceType; id: string };

/** Adress-Segment der stabilen Verweise (deutsch wie die übrigen Seiten). */
export const REFERENCE_SEGMENT: Record<ReferenceType, string> = { NOTE: "notiz", FILE: "datei", BOOKMARK: "link", DIAGRAM: "grafik" };
const SEGMENT_TYPE: Record<string, ReferenceType> = { notiz: "NOTE", datei: "FILE", link: "BOOKMARK", grafik: "DIAGRAM" };
const LIST_TYPE: Record<string, ReferenceType> = { notizen: "NOTE", dateien: "FILE", links: "BOOKMARK", grafiken: "DIAGRAM" };

/** Bezeichnung der Art für die Oberfläche. */
export const REFERENCE_LABEL: Record<ReferenceType, string> = { NOTE: "Notiz", FILE: "Datei", BOOKMARK: "Link", DIAGRAM: "Grafik" };

/** So viele Treffer zeigt „Verweis einfügen“ höchstens (der Dialog sagt es, wenn es so viele sind). */
export const REFERENCE_HITS_MAX = 30;

/** Kleines Art-Symbol (Auswahl-Dialog, gelesene Notiz). */
export const REFERENCE_ICON: Record<ReferenceType, string> = { NOTE: "📝", FILE: "📄", BOOKMARK: "🔗", DIAGRAM: "📐" };

/** Stabile, Id-basierte Adresse — überlebt Umbenennen und Verschieben (Weiterleitung über /verweis/…). */
export function referenceHref(ref: ContentReference): string {
  return `/verweis/${REFERENCE_SEGMENT[ref.type]}/${encodeURIComponent(ref.id)}`;
}

/** Text für eckige Klammern eines Markdown-Links entschärfen (wie im Editor). */
function escapeLabel(text: string): string {
  return text.replace(/[\\[\]]/g, (c) => `\\${c}`).replace(/[\r\n]+/g, " ");
}

/**
 * Fertiger Markdown-Verweis (Auswahl-Dialog, „In Notiz verlinken“): Bilder
 * eingebettet über die Inhaltsroute der Datei, alles andere als Link auf die
 * stabile Adresse /verweis/<art>/<id>.
 */
export function referenceMarkdown(target: ContentReference & { title: string; fileKind?: string }): string {
  const label = escapeLabel(target.title);
  if (target.type === "FILE" && target.fileKind === "image") return `![${label}](/api/files/${encodeURIComponent(target.id)}/content)`;
  return `[${label}](${referenceHref(target)})`;
}

// Ids: cuid (Kleinbuchstaben/Ziffern); großzügig, aber ohne Trennzeichen.
const ID = "[A-Za-z0-9_-]{1,100}";
// Ende einer Adresse bzw. Übergang zu Abfrage/Anker/Pfadrest.
const END = "(?=$|[\\s?#)\\]>\"'<,;!]|/)";
const SLUG = "[^\\s/()?#<>\"'\\]]+";

const PATTERNS: Array<{ re: RegExp; type: (m: RegExpExecArray) => ReferenceType | null; id: (m: RegExpExecArray) => string }> = [
  {
    re: new RegExp(`^/verweis/(notiz|datei|link|grafik)/(${ID})${END}`),
    type: (m) => SEGMENT_TYPE[m[1]] ?? null,
    id: (m) => m[2],
  },
  { re: new RegExp(`^/api/files/(${ID})/content(?=$|[\\s?#)\\]>"'<,;!])`), type: () => "FILE", id: (m) => m[1] },
  { re: new RegExp(`^/api/grafiken/(${ID})/vorschau(?=$|[\\s?#)\\]>"'<,;!])`), type: () => "DIAGRAM", id: (m) => m[1] },
  {
    re: new RegExp(`^/projekte/${SLUG}(?:/topics/${SLUG})?/(notizen|dateien|links|grafiken)/(${ID})${END}`),
    type: (m) => LIST_TYPE[m[1]] ?? null,
    id: (m) => m[2],
  },
];

/** Herkunft (`https://host[:port]`) einer Adresse, kleingeschrieben; null bei Ungültigem. */
function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin.toLowerCase() : null;
  } catch {
    return null;
  }
}

export type ReferenceParseOptions = {
  /** Herkünfte, deren absolute Adressen als intern gelten (z. B. AUTH_URL). */
  origins?: readonly string[];
};

function decodeId(id: string): string {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

/**
 * Verweis einer einzelnen Adresse (Link- oder Bildziel) oder null.
 * Pfade mit `..`, doppeltem Schrägstrich am Anfang oder Backslash zählen nie.
 */
export function referenceOfUrl(raw: string, opts: ReferenceParseOptions = {}): ContentReference | null {
  let url = raw.trim();
  if (/^https?:\/\//i.test(url)) {
    const origin = originOf(url);
    const allowed = (opts.origins ?? []).map((o) => originOf(o)).filter(Boolean);
    if (!origin || !allowed.includes(origin)) return null;
    url = url.slice(url.toLowerCase().indexOf(origin) + origin.length) || "/";
  }
  if (!url.startsWith("/") || url.startsWith("//") || url.includes("\\") || /(^|\/)\.\.?(\/|$)/.test(url.split(/[?#]/)[0])) return null;
  for (const p of PATTERNS) {
    const m = p.re.exec(url);
    if (!m) continue;
    const type = p.type(m);
    const id = decodeId(p.id(m));
    if (!type || id === "neu") return null;
    return { type, id };
  }
  return null;
}

/** Inline-Code (`…`, auch mit mehreren Backticks) durch Leerzeichen ersetzen. */
function stripInlineCode(line: string): string {
  return line.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (m) => " ".repeat(m.length));
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
const LIST_RE = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;

/**
 * Text ohne Codeblöcke und Inline-Code (Zeilen bleiben erhalten, damit
 * Positionen in Fehlermeldungen o. Ä. stimmen würden).
 */
export function stripCode(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let fence: { char: string; len: number } | null = null;
  let prevBlank = true;
  let inIndented = false;
  let inList = false;
  for (const line of lines) {
    if (fence) {
      const m = FENCE_RE.exec(line);
      if (m && m[1][0] === fence.char && m[1].length >= fence.len && line.trim() === m[1]) fence = null;
      out.push("");
      prevBlank = false;
      continue;
    }
    const f = FENCE_RE.exec(line);
    if (f && !(f[1][0] === "`" && line.slice(f[0].length).includes("`"))) {
      fence = { char: f[1][0], len: f[1].length };
      inIndented = false;
      out.push("");
      prevBlank = false;
      continue;
    }
    const blank = line.trim() === "";
    // Eingerückter Codeblock: ≥ 4 Leerzeichen bzw. Tab nach einer Leerzeile,
    // nicht als Fortsetzung eines Listeneintrags.
    const indented = /^(?: {4}|\t)/.test(line);
    if (!blank && indented && (inIndented || (prevBlank && !inList))) {
      inIndented = true;
      out.push("");
      prevBlank = false;
      continue;
    }
    if (!blank) {
      inIndented = false;
      if (LIST_RE.test(line)) inList = true;
      else if (!/^\s/.test(line)) inList = false;
    }
    out.push(stripInlineCode(line));
    prevBlank = blank;
  }
  return out.join("\n");
}

// Kandidaten: interne Pfade bzw. absolute http(s)-Adressen an Wortgrenzen
// (Link-/Bildziele, Referenzdefinitionen, <Autolinks>, nackte Adressen).
const CANDIDATE_RE = /(?:^|[\s(<\["'=])((?:https?:\/\/[^\s/()<>"'\]]+)?\/(?:verweis|api|projekte)\/[^\s()<>"'\]]*)/gi;

export type ReferenceSpan = ContentReference & {
  /** Fundstelle im Text mit `\n`-Zeilenenden: [start, end) der Adresse. */
  start: number;
  end: number;
};

/**
 * Jede Fundstelle eines internen Verweises mit Position (auch Doppelte) —
 * für das Umschreiben der Adressen beim Export (lib/export). Gleiche
 * Erkennung wie extractReferences; Positionen beziehen sich auf den Text
 * mit `\n` als Zeilenende (der Aufrufer normalisiert `\r\n` vorher).
 */
export function findReferenceSpans(markdown: string, opts: ReferenceParseOptions = {}): ReferenceSpan[] {
  const lines = markdown.split("\n");
  // stripCode leert Codezeilen und ersetzt Inline-Code längengleich durch
  // Leerzeichen — übrige Zeilen behalten also ihre Positionen.
  const stripped = stripCode(markdown).split("\n");
  const out: ReferenceSpan[] = [];
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = stripped[i] ?? "";
    if (line.length === lines[i].length) {
      for (const m of line.matchAll(CANDIDATE_RE)) {
        const ref = referenceOfUrl(m[1], opts);
        if (!ref) continue;
        const start = offset + (m.index ?? 0) + m[0].length - m[1].length;
        out.push({ ...ref, start, end: start + m[1].length });
      }
    }
    offset += lines[i].length + 1;
  }
  return out;
}

/**
 * Alle internen Verweise einer Notiz (Markdown), ohne Doppelte, in der
 * Reihenfolge des ersten Auftretens.
 */
export function extractReferences(markdown: string, opts: ReferenceParseOptions = {}): ContentReference[] {
  const text = stripCode(markdown);
  const seen = new Set<string>();
  const out: ContentReference[] = [];
  for (const m of text.matchAll(CANDIDATE_RE)) {
    const ref = referenceOfUrl(m[1], opts);
    if (!ref) continue;
    const key = `${ref.type}:${ref.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ref);
  }
  return out;
}
