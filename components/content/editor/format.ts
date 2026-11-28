/**
 * Markdown-Formatierung für die Werkzeugleiste und Tastenkürzel des
 * Notiz-Editors — rein (Text + Auswahl rein, Änderungen + neue Auswahl
 * raus). So arbeiten CodeMirror und das Ersatz-Textfeld mit denselben
 * Befehlen, und die Logik ist ohne Browser testbar.
 */

export type Selection = { from: number; to: number };
export type Change = { from: number; to: number; insert: string };
/** Ergebnis eines Befehls: Änderungen (Positionen im ALTEN Text) und Auswahl im NEUEN Text. */
export type Edit = { changes: Change[]; selection: { anchor: number; head: number } };

export type WrapKind = "bold" | "italic" | "code" | "strike";
export type LineKind = "h1" | "h2" | "h3" | "bullet" | "ordered" | "task" | "quote";
export type FormatCommand = WrapKind | LineKind | "link" | "codeblock" | "table" | "hr";

const WRAP: Record<WrapKind, string> = { bold: "**", italic: "*", code: "`", strike: "~~" };

/** Präfixe am Zeilenanfang, die beim Umschalten ersetzt werden (Einrückung bleibt). */
const LINE_PREFIX_RE = /^(\s*)(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)?/;

function lineStartsIn(doc: string, sel: Selection): number[] {
  const starts: number[] = [];
  let start = doc.lastIndexOf("\n", sel.from - 1) + 1;
  // Endet die Auswahl direkt am Anfang einer Zeile, gehört diese nicht dazu.
  const end = sel.to > sel.from && doc[sel.to - 1] === "\n" ? sel.to - 1 : sel.to;
  for (;;) {
    starts.push(start);
    const next = doc.indexOf("\n", start);
    if (next < 0 || next >= end) break;
    start = next + 1;
  }
  return starts;
}

function lineAt(doc: string, start: number): string {
  const end = doc.indexOf("\n", start);
  return doc.slice(start, end < 0 ? doc.length : end);
}

/** Auswahl in neuen Positionen nach Anwendung von Änderungen (vor `pos` liegende Änderungen verschieben sie). */
export function mapPos(pos: number, changes: Change[], assoc: -1 | 1 = 1): number {
  let delta = 0;
  for (const c of changes) {
    if (c.to < pos || (c.to === pos && (c.from < pos || assoc > 0))) delta += c.insert.length - (c.to - c.from);
    else if (c.from < pos) return c.from + delta + (assoc > 0 ? c.insert.length : 0);
  }
  return pos + delta;
}

/** Änderungen auf einen Text anwenden (für Ersatz-Textfeld und Tests). */
export function applyChanges(doc: string, changes: Change[]): string {
  let out = "";
  let pos = 0;
  for (const c of [...changes].sort((a, b) => a.from - b.from)) {
    out += doc.slice(pos, c.from) + c.insert;
    pos = c.to;
  }
  return out + doc.slice(pos);
}

function wrap(doc: string, sel: Selection, marker: string): Edit {
  const m = marker.length;
  const before = doc.slice(Math.max(0, sel.from - m), sel.from);
  const after = doc.slice(sel.to, sel.to + m);
  const inner = doc.slice(sel.from, sel.to);
  // Schon umschlossen (außen oder innen in der Auswahl) → entfernen.
  if (before === marker && after === marker && !(marker === "*" && doc.slice(sel.from - 2, sel.from) === "**" && doc.slice(sel.to, sel.to + 2) === "**")) {
    return {
      changes: [
        { from: sel.from - m, to: sel.from, insert: "" },
        { from: sel.to, to: sel.to + m, insert: "" },
      ],
      selection: { anchor: sel.from - m, head: sel.to - m },
    };
  }
  if (inner.length >= 2 * m && inner.startsWith(marker) && inner.endsWith(marker)) {
    return {
      changes: [{ from: sel.from, to: sel.to, insert: inner.slice(m, inner.length - m) }],
      selection: { anchor: sel.from, head: sel.to - 2 * m },
    };
  }
  // Leerraum am Rand bleibt außerhalb der Markierung (sonst gilt sie nicht).
  const lead = inner.length - inner.trimStart().length;
  const trail = inner.length - inner.trimEnd().length;
  const from = sel.from + (inner.trim() ? lead : 0);
  const to = sel.to - (inner.trim() ? trail : 0);
  return {
    changes: [
      { from, to: from, insert: marker },
      { from: to, to, insert: marker },
    ],
    selection: { anchor: from + m, head: to + m },
  };
}

function linePrefix(doc: string, sel: Selection, kind: LineKind): Edit {
  const starts = lineStartsIn(doc, sel);
  const wanted = (i: number): string => {
    switch (kind) {
      case "h1":
        return "# ";
      case "h2":
        return "## ";
      case "h3":
        return "### ";
      case "bullet":
        return "- ";
      case "ordered":
        return `${i + 1}. `;
      case "task":
        return "- [ ] ";
      case "quote":
        return "> ";
    }
  };
  const has = (prefix: string): boolean => {
    switch (kind) {
      case "ordered":
        return /^\d+[.)]\s+/.test(prefix);
      case "bullet":
        return /^[-*+]\s+$/.test(prefix);
      case "task":
        return /^[-*+]\s+\[[ xX]\]\s+$/.test(prefix);
      case "quote":
        return /^>\s?$/.test(prefix);
      default:
        return prefix.trim() === wanted(0).trim();
    }
  };
  const parsed = starts.map((s) => {
    const line = lineAt(doc, s);
    const m = LINE_PREFIX_RE.exec(line)!;
    return { start: s, indent: m[1].length, prefix: m[2] ?? "", empty: line.trim() === "" };
  });
  const relevant = parsed.filter((p) => !p.empty || parsed.length === 1);
  const remove = relevant.length > 0 && relevant.every((p) => has(p.prefix));
  const changes: Change[] = [];
  let n = 0;
  for (const p of relevant) {
    const from = p.start + p.indent;
    const to = from + p.prefix.length;
    changes.push({ from, to, insert: remove ? "" : wanted(n++) });
  }
  // Auswahl: ganze bearbeitete Zeilen bzw. Cursor ans Zeilenende.
  const first = starts[0];
  const lastStart = starts[starts.length - 1];
  const lastEnd = lastStart + lineAt(doc, lastStart).length;
  if (sel.from === sel.to) {
    const pos = mapPos(sel.from, changes, 1);
    return { changes, selection: { anchor: pos, head: pos } };
  }
  return { changes, selection: { anchor: mapPos(first, changes, -1), head: mapPos(lastEnd, changes, 1) } };
}

const URL_RE = /^(https?:\/\/|mailto:|\/)\S+$/i;

function link(doc: string, sel: Selection): Edit {
  const text = doc.slice(sel.from, sel.to);
  if (URL_RE.test(text.trim())) {
    // Adresse markiert → Linktext fehlt noch, Cursor in die eckigen Klammern.
    const insert = `[](${text.trim()})`;
    return { changes: [{ from: sel.from, to: sel.to, insert }], selection: { anchor: sel.from + 1, head: sel.from + 1 } };
  }
  const label = text || "Linktext";
  const insert = `[${label}](https://)`;
  const urlStart = sel.from + label.length + 3;
  return {
    changes: [{ from: sel.from, to: sel.to, insert }],
    selection: text ? { anchor: urlStart, head: urlStart + "https://".length } : { anchor: sel.from + 1, head: sel.from + 1 + label.length },
  };
}

/** Text so einfügen, dass er als eigener Block (Leerzeile davor/danach) steht. */
export function insertBlock(doc: string, sel: Selection, block: string, selectInBlock?: { from: number; to: number }): Edit {
  const before = doc.slice(0, sel.from);
  const after = doc.slice(sel.to);
  const lead = before === "" ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = after === "" ? "\n" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const insert = lead + block + trail;
  const base = sel.from + lead.length;
  const s = selectInBlock ?? { from: block.length, to: block.length };
  return { changes: [{ from: sel.from, to: sel.to, insert }], selection: { anchor: base + s.from, head: base + s.to } };
}

function codeBlock(doc: string, sel: Selection): Edit {
  const inner = doc.slice(sel.from, sel.to).replace(/\n$/, "");
  const block = "```\n" + inner + "\n```";
  // Cursor hinter die öffnenden Backticks (Sprache eintragen) bzw. in den leeren Block.
  return inner ? insertBlock(doc, sel, block, { from: 3, to: 3 }) : insertBlock(doc, sel, block, { from: 4, to: 4 });
}

function table(doc: string, sel: Selection): Edit {
  const block = "| Spalte 1 | Spalte 2 |\n| --- | --- |\n|  |  |";
  return insertBlock(doc, sel, block, { from: 2, to: 10 });
}

function hr(doc: string, sel: Selection): Edit {
  return insertBlock(doc, { from: sel.to, to: sel.to }, "---");
}

/** Führt einen Befehl der Werkzeugleiste aus. */
export function formatCommand(doc: string, sel: Selection, cmd: FormatCommand): Edit {
  switch (cmd) {
    case "bold":
    case "italic":
    case "code":
    case "strike":
      return wrap(doc, sel, WRAP[cmd]);
    case "link":
      return link(doc, sel);
    case "codeblock":
      return codeBlock(doc, sel);
    case "table":
      return table(doc, sel);
    case "hr":
      return hr(doc, sel);
    default:
      return linePrefix(doc, sel, cmd);
  }
}

const LIST_ITEM_RE = /^(\s*)([-*+]|\d+[.)])(\s+)/;

/**
 * Tab / Umschalt+Tab in Listen: markierte Listenzeilen um die Breite ihres
 * Markers (mindestens 2) ein- bzw. ausrücken — so wird ein Eintrag zum
 * Unterpunkt des vorigen. `null`, wenn keine der Zeilen ein Listeneintrag ist
 * (dann entscheidet der Editor selbst, z. B. Fokus weitergeben).
 */
export function indentList(doc: string, sel: Selection, dir: 1 | -1): Edit | null {
  const starts = lineStartsIn(doc, sel);
  const items = starts.map((s) => ({ s, m: LIST_ITEM_RE.exec(lineAt(doc, s)) }));
  if (!items.some((i) => i.m)) return null;
  const changes: Change[] = [];
  for (const { s, m } of items) {
    if (!m) continue;
    const width = Math.max(2, m[2].length + m[3].length);
    if (dir > 0) changes.push({ from: s, to: s, insert: " ".repeat(width) });
    else {
      const remove = Math.min(m[1].length, width);
      if (remove > 0) changes.push({ from: s, to: s + remove, insert: "" });
    }
  }
  if (changes.length === 0) return { changes, selection: { anchor: sel.from, head: sel.to } };
  return { changes, selection: { anchor: mapPos(sel.from, changes, 1), head: mapPos(sel.to, changes, 1) } };
}

/** Wörter und Zeichen (für die Anzeige unter dem Editor). */
export function countText(doc: string): { words: number; chars: number } {
  const words = doc.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
  return { words: words ? words.length : 0, chars: doc.length };
}
