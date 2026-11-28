import { describe, expect, it } from "vitest";

import { applyChanges, countText, formatCommand, indentList, insertBlock, type Edit, type FormatCommand } from "@/components/content/editor/format";

/** Befehl anwenden; `|` markiert Cursor, `[`…`]` eine Auswahl. */
function run(input: string, cmd: FormatCommand): string {
  return show(input, (doc, sel) => formatCommand(doc, sel, cmd));
}

function show(input: string, fn: (doc: string, sel: { from: number; to: number }) => Edit | null): string {
  let doc = input;
  let from: number;
  let to: number;
  if (doc.includes("|")) {
    from = to = doc.indexOf("|");
    doc = doc.replace("|", "");
  } else {
    from = doc.indexOf("[");
    doc = doc.replace("[", "");
    to = doc.indexOf("]");
    doc = doc.replace("]", "");
  }
  const edit = fn(doc, { from, to });
  if (!edit) return "null";
  const out = applyChanges(doc, edit.changes);
  const a = Math.min(edit.selection.anchor, edit.selection.head);
  const b = Math.max(edit.selection.anchor, edit.selection.head);
  return a === b ? out.slice(0, a) + "|" + out.slice(a) : out.slice(0, a) + "[" + out.slice(a, b) + "]" + out.slice(b);
}

describe("Werkzeugleiste: Hervorhebungen", () => {
  it("umschließt die Auswahl und entfernt es beim zweiten Mal", () => {
    expect(run("ein [Wort] hier", "bold")).toBe("ein **[Wort]** hier");
    expect(run("ein **[Wort]** hier", "bold")).toBe("ein [Wort] hier");
    expect(run("ein [**Wort**] hier", "bold")).toBe("ein [Wort] hier");
    expect(run("x[Wort ]y", "italic")).toBe("x*[Wort]* y");
    expect(run("a|b", "code")).toBe("a`|`b");
    expect(run("[alt]", "strike")).toBe("~~[alt]~~");
  });

  it("kursiv innerhalb von fett wird nicht als „schon kursiv“ erkannt", () => {
    expect(run("**[x]**", "italic")).toBe("***[x]***");
  });
});

describe("Werkzeugleiste: Zeilenpräfixe", () => {
  it("Überschriften setzen und wechseln", () => {
    expect(run("Titel|", "h1")).toBe("# Titel|");
    expect(run("# Titel|", "h2")).toBe("## Titel|");
    expect(run("## Titel|", "h2")).toBe("Titel|");
  });

  it("Listen über mehrere Zeilen, nummeriert fortlaufend", () => {
    expect(run("[a\nb\nc]", "bullet")).toBe("[- a\n- b\n- c]");
    expect(run("[a\nb]", "ordered")).toBe("[1. a\n2. b]");
    expect(run("[- a\n- b]", "bullet")).toBe("[a\nb]");
    expect(run("- a|", "task")).toBe("- [ ] a|");
    expect(run("- [ ] a|", "task")).toBe("a|");
    expect(run("[a\n\nb]", "quote")).toBe("[> a\n\n> b]");
  });

  it("Einrückung bleibt erhalten", () => {
    expect(run("  - a|", "ordered")).toBe("  1. a|");
  });
});

describe("Werkzeugleiste: Blöcke und Links", () => {
  it("Link aus Text oder Adresse", () => {
    expect(run("[Seite]", "link")).toBe("[Seite]([https://])");
    expect(run("[https://example.org]", "link")).toBe("[|](https://example.org)");
    expect(run("|", "link")).toBe("[[Linktext]](https://)");
  });

  it("Codeblock, Tabelle und Trennlinie als eigene Blöcke", () => {
    expect(run("Text|", "codeblock")).toBe("Text\n\n```\n|\n```\n");
    expect(run("a\n[x = 1]\nb", "codeblock")).toBe("a\n\n```|\nx = 1\n```\n\nb");
    expect(run("|", "table")).toBe("| [Spalte 1] | Spalte 2 |\n| --- | --- |\n|  |  |\n");
    expect(run("Absatz|", "hr")).toBe("Absatz\n\n---|\n");
  });

  it("insertBlock hält Leerzeilen ein, ohne sie zu verdoppeln", () => {
    expect(show("a\n\n|\n\nb", (d, s) => insertBlock(d, s, "X"))).toBe("a\n\nX|\n\nb");
  });
});

describe("Tab in Listen", () => {
  it("rückt Listeneinträge um die Markerbreite ein und aus", () => {
    expect(show("- a\n- b|", (d, s) => indentList(d, s, 1))).toBe("- a\n  - b|");
    expect(show("1. a\n1. b|", (d, s) => indentList(d, s, 1))).toBe("1. a\n   1. b|");
    expect(show("- a\n  - b|", (d, s) => indentList(d, s, -1))).toBe("- a\n- b|");
    expect(show("kein Eintrag|", (d, s) => indentList(d, s, 1))).toBe("null");
  });
});

describe("Zählung", () => {
  it("zählt Wörter mit Umlauten und Bindestrichen, Zeichen roh", () => {
    expect(countText("Größe **und** Ober-Grenze, 42 x")).toEqual({ words: 5, chars: 31 });
    expect(countText("")).toEqual({ words: 0, chars: 0 });
  });
});
