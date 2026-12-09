/**
 * Lesbare Auszüge für die Trefferliste der Suchseite (nur Darstellung — die
 * Such-API und MCP liefern weiter `snippet`/`content` unverändert).
 *
 * Rein und ohne Abhängigkeiten: Markdown-Zeichen entfernen, Code und
 * Diagramme als „[Code]“/„[Diagramm]“ kennzeichnen, Suchwörter für die
 * Hervorhebung markieren, Treffer derselben Quelle bündeln.
 */
import { makeSnippet } from "./query";

/** Inline-Markdown einer Zeile entfernen (Links, Bilder, Betonung, Code). */
function stripInline(line: string): string {
  return (
    line
      // Maskierte Zeichen (\* \_ …) vorab in den Privatbereich verschieben,
      // damit die Regeln unten sie nicht als Markdown lesen; am Ende zurück.
      .replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, (_, c: string) => String.fromCharCode(0xe000 + c.charCodeAt(0)))
      // Bilder ![alt](url) → alt, Links [text](url) → text
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      // Referenz-Links [text][id] → text
      .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
      // Autolinks <https://…> → Adresse, sonstige HTML-Tags weg
      .replace(/<((?:https?|mailto):[^>\s]+)>/gi, "$1")
      .replace(/<\/?[a-z][^>]*>/gi, "")
      // Inline-Code `x` → x
      .replace(/`+([^`]+?)`+/g, "$1")
      // Betonung: **x**, __x__, *x*, _x_, ~~x~~ (nur an Wortgrenzen, damit
      // snake_case und Rechnungen wie 2 * 3 * 4 heil bleiben)
      .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
      .replace(/(^|[^\p{L}\p{N}*])\*(?=\S)([^*]*?\S)\*(?![\p{L}\p{N}*])/gu, "$1$2")
      .replace(/(^|[^\p{L}\p{N}_])_(?=\S)([^_]*?\S)_(?![\p{L}\p{N}_])/gu, "$1$2")
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1")
      .replace(/[-]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xe000))
  );
}

/**
 * Markdown → schlichter Fließtext für einen Auszug. Zeilenweise:
 * Überschriften-, Listen-, Aufgaben- und Zitatzeichen fallen weg, Tabellen
 * werden zu „a · b“, Trennlinien verschwinden, Codeblöcke werden zu
 * „[Code]“ bzw. Mermaid zu „[Diagramm]“.
 */
export function markdownToPlain(markdown: string, opts: { dropHeadings?: boolean } = {}): string {
  const out: string[] = [];
  let fence: { marker: string; lang: string } | null = null;
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})\s*([\w+-]*)/.exec(line);
    if (fence) {
      if (fenceMatch && fenceMatch[1][0] === fence.marker[0] && fenceMatch[1].length >= fence.marker.length && !fenceMatch[2]) fence = null;
      continue;
    }
    if (fenceMatch) {
      fence = { marker: fenceMatch[1], lang: fenceMatch[2].toLowerCase() };
      out.push(fence.lang === "mermaid" ? "[Diagramm]" : "[Code]");
      continue;
    }
    let l = line.trim();
    if (!l) continue;
    // Die Überschrift steht in der Trefferliste schon als Position darüber.
    if (opts.dropHeadings && /^#{1,6}\s/.test(l)) continue;
    // Trennlinien und Tabellen-Trennzeilen
    if (/^([-*_]\s*){3,}$/.test(l) || /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(l)) continue;
    l = l
      .replace(/^(>\s?)+/, "")
      .replace(/^#{1,6}\s+/, "")
      .replace(/\s+#+\s*$/, "")
      .replace(/^([-*+]|\d{1,9}[.)])\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "");
    // Tabellenzeile | a | b | → a · b
    if (/^\|.*\|$/.test(l)) {
      l = l
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean)
        .join(" · ");
    }
    l = stripInline(l).trim();
    if (l) out.push(l);
  }
  // Mehrere Code-Kennzeichen hintereinander nur einmal.
  return out.filter((l, i) => !(l.startsWith("[") && l === out[i - 1])).join(" ");
}

/** Quellarten, deren Text Markdown ist (Code und PDF-Text bleiben, wie sie sind). */
export function isMarkdownSource(sourceType: string, title: string): boolean {
  if (sourceType === "NOTE" || sourceType === "BOOKMARK") return true;
  return sourceType === "FILE" && /\.(md|markdown)$/i.test(title);
}

/**
 * Lesbarer Auszug eines Treffers: bei Markdown bereinigt (Überschriften
 * fallen weg — die Trefferliste nennt sie als Position), dann um das erste
 * Suchwort gekürzt.
 */
export function readableExcerpt(content: string, tokens: readonly string[], opts: { markdown: boolean; max?: number }): string {
  const text = opts.markdown ? markdownToPlain(content, { dropHeadings: true }) : content;
  return makeSnippet(text, tokens, opts.max ?? 280);
}

export type ExcerptPart = { text: string; hit: boolean };

/**
 * Teilt einen Text an den Suchwörtern (Groß-/Kleinschreibung egal, nur am
 * Wortanfang — „Rechnung“ markiert auch den Anfang von „Rechnungen“). Die
 * Darstellung setzt Treffer in <mark>, ohne HTML aus dem Text zu erzeugen.
 */
export function highlightParts(text: string, tokens: readonly string[]): ExcerptPart[] {
  const words = [...new Set(tokens.filter((t) => t.length >= 2))].sort((a, b) => b.length - a.length);
  if (words.length === 0 || !text) return text ? [{ text, hit: false }] : [];
  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join("|")})`, "giu");
  const parts: ExcerptPart[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at), hit: false });
    parts.push({ text: m[0], hit: true });
    last = at + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts;
}

/**
 * Treffer derselben Quelle (gleiche Art, Kennung und Titel — Repo-Dateien
 * zählen also je Datei) zu einer Gruppe; Reihenfolge nach dem besten Treffer,
 * innerhalb der Gruppe in der gelieferten Rangfolge.
 *
 * `secondary` kennzeichnet abgeleitete Abschnitte (die automatische
 * Kurzfassung): Trifft die Suche auch den eigentlichen Text der Quelle, wird
 * dessen beste Stelle zur Hauptfundstelle — sie führt zur Seite, Zeile oder
 * Zeitmarke, die Kurzfassung nur zur Quelle. Die Rangfolge der Gruppen bleibt.
 */
export function groupHits<T extends { sourceType: string; sourceId: string; title: string }>(
  hits: readonly T[],
  secondary?: (hit: T) => boolean,
): Array<{ key: string; best: T; more: T[] }> {
  const groups = new Map<string, { key: string; best: T; more: T[] }>();
  for (const h of hits) {
    const key = `${h.sourceType}:${h.sourceId}:${h.title}`;
    const g = groups.get(key);
    if (g) g.more.push(h);
    else groups.set(key, { key, best: h, more: [] });
  }
  if (secondary) {
    for (const g of groups.values()) {
      if (!secondary(g.best)) continue;
      const i = g.more.findIndex((h) => !secondary(h));
      if (i < 0) continue;
      const [primary] = g.more.splice(i, 1);
      g.more.unshift(g.best);
      g.best = primary;
    }
  }
  return [...groups.values()];
}
