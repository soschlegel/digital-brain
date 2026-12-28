import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Markdown, type MarkdownProps } from "@/components/content/markdown";

/** Props samt Text (children über eine Variable, nicht als Literal-Prop). */
function propsOf(extra: Partial<MarkdownProps>): MarkdownProps {
  const props = { ...extra } as MarkdownProps;
  props.children = "Text\n\n- [ ] eins\n- [x] zwei\n\n```\n- [ ] code\n```\n";
  return props;
}

describe("Markdown: Aufgaben-Checkboxen", () => {
  it("ohne taskBox: deaktiviert wie bisher, ohne Sprungmarken", () => {
    const html = renderToStaticMarkup(createElement(Markdown, propsOf({})));
    expect(html.match(/disabled/g)).toHaveLength(2);
    expect(html).not.toContain("aufgabe-z");
  });

  it("mit taskBox: Zeile und Häkchen aus dem Quelltext, Sprungmarke am Listeneintrag", () => {
    const seen: Array<[number, boolean]> = [];
    const html = renderToStaticMarkup(
      createElement(Markdown, propsOf({
        taskBox: (line: number, checked: boolean) => {
          seen.push([line, checked]);
          return createElement("button", { "data-line": line }, checked ? "x" : "o");
        },
      })),
    );
    expect(seen).toEqual([
      [3, false],
      [4, true],
    ]);
    expect(html).toContain('id="aufgabe-z3"');
    expect(html).toContain('id="aufgabe-z4"');
    expect(html).not.toContain("disabled");
  });

  it("Leerzeile zwischen Einträgen (Checkbox steckt dann in einem Absatz): bleibt anklickbar", () => {
    const seen: Array<[number, boolean]> = [];
    const props = {
      taskBox: (line: number, checked: boolean) => {
        seen.push([line, checked]);
        return createElement("button", { "data-line": line }, checked ? "x" : "o");
      },
    } as MarkdownProps;
    props.children = "- [x] eins\n- [ ] zwei\n\n- [ ] drei\n  - [ ] vier\n";
    const html = renderToStaticMarkup(createElement(Markdown, props));
    // Der erledigte Eintrag steht im Archiv hinter der Liste, daher zuletzt.
    expect(seen).toEqual([
      [2, false],
      [4, false],
      [5, false],
      [1, true],
    ]);
    expect(html).toContain('id="aufgabe-z4"');
    expect(html).not.toContain("disabled");
  });
});

describe("Markdown: hängender Einzug der Aufgabenzeilen", () => {
  const html = (text: string, extra: Partial<MarkdownProps> = {}) => {
    const props = { ...extra } as MarkdownProps;
    props.children = text;
    return renderToStaticMarkup(createElement(Markdown, props));
  };
  const text = "- [ ] eins\n- ohne Kästchen\n\n1. normal\n";

  it("ohne taskBox: nur Einträge mit Kästchen rücken ein, das Kästchen um dasselbe Maß zurück", () => {
    const out = html(text);
    expect(out.match(/<li class="[^"]*\bpl-6\b/g)).toHaveLength(1);
    expect(out).toMatch(/<li class="[^"]*\bpl-6\b[^"]*"><input class="-ml-6 /);
  });

  it("mit taskBox: ebenso, am Handy um die breitere Checkbox", () => {
    const out = html(text, { taskBox: () => "[ ]" });
    expect(out.match(/<li [^>]*class="[^"]*\bpl-8 sm:pl-6\b/g)).toHaveLength(1);
  });

  it("lockere Liste: auch der Eintrag mit Kästchen im Absatz rückt ein", () => {
    expect(html("- [ ] eins\n\n  Absatz\n\n- [ ] zwei\n").match(/<li class="[^"]*\bpl-6\b/g)).toHaveLength(2);
  });
});

describe("Markdown: Nummern und Punkte in Aufgabenlisten", () => {
  const html = (text: string, extra: Partial<MarkdownProps> = {}) => {
    const props = { ...extra } as MarkdownProps;
    props.children = text;
    return renderToStaticMarkup(createElement(Markdown, props));
  };
  const list = (out: string, tag: "ul" | "ol") => new RegExp(`<${tag}[^>]*class="([^"]*)"`).exec(out)![1].replaceAll("&gt;", ">").replaceAll("&amp;", "&");

  it.each([["ohne taskBox", {}], ["gelesene Notiz", { taskBox: () => "[ ]" }]] as Array<[string, Partial<MarkdownProps>]>)("%s: Nummern sichtbar, Beginn bleibt; Punkt nur ohne Kästchen; gleiche Breite", (_name, extra) => {
    const ol = html("9. [ ] neun\n10. ohne\n", extra);
    expect(ol).toMatch(/<ol[^>]* start="9"|<ol start="9"/);
    expect(list(ol, "ol")).toMatch(/\blist-decimal\b.*\bpl-6\b/);
    const ul = list(html("- [ ] eins\n- ohne\n", extra), "ul");
    expect(ul).toContain("[&>li:not(.task-list-item)]:list-disc");
    expect(ul).not.toMatch(/(^| )list-disc/);
    for (const cls of [ul, list(ol, "ol"), list(html("- normal\n", extra), "ul")]) expect(cls).toContain("max-w-[75ch]");
  });

  it("gewöhnliche Listen unverändert", () => {
    expect(list(html("- a\n", { taskBox: () => "x" }), "ul")).toBe("my-3 max-w-[75ch] list-disc pl-6");
    expect(list(html("1. a\n"), "ol")).toBe("my-3 max-w-[75ch] list-decimal pl-6");
  });
});

/**
 * Gerendert mit einfacher Checkbox (`[x]`/`[ ]` und Zeile als Text), ohne
 * Klassen, Testkennungen und Zeilenumbrüche — so bleibt die Struktur lesbar.
 */
function render(text: string, taskBox = true): string {
  const props = (taskBox ? { taskBox: (line: number, checked: boolean) => `${checked ? "[x]" : "[ ]"}${line}` } : {}) as MarkdownProps;
  props.children = text;
  return renderToStaticMarkup(createElement(Markdown, props))
    .replace(/ (class|data-testid)="[^"]*"/g, "")
    .replace(/\n/g, "")
    .replace(/^<div>|<\/div>$/g, "");
}

const archive = (line: number, n: number, items: string) =>
  `<details data-task-archive="${line}"><summary>Erledigt (${n})</summary><ul>${items}</ul></details>`;

describe("Markdown: Archiv erledigter Aufgaben", () => {
  it("gemischte Liste: Erledigte in „Erledigt (n)“ direkt unter der Liste, eingeklappt, Reihenfolge bleibt", () => {
    const html = render("- [ ] eins\n- [x] zwei\n- Notiz ohne Kästchen\n- [x] drei\n- [ ] vier\n\nDanach");
    expect(html).toBe(
      '<ul><li id="aufgabe-z1">[ ]1 eins</li><li>Notiz ohne Kästchen</li><li id="aufgabe-z5">[ ]5 vier</li></ul>' +
        archive(1, 2, '<li id="aufgabe-z2">[x]2 zwei</li><li id="aufgabe-z4">[x]4 drei</li>') +
        "<p>Danach</p>",
    );
    expect(html).not.toContain("open");
  });

  it("alles abgehakt: keine leere Liste, nur das Archiv", () => {
    expect(render("Vorher\n\n- [x] eins\n- [x] zwei\n")).toBe(
      "<p>Vorher</p>" + archive(3, 2, '<li id="aufgabe-z3">[x]3 eins</li><li id="aufgabe-z4">[x]4 zwei</li>'),
    );
  });

  it("verschachtelt: Erledigtes nimmt Unterpunkte mit, erledigter Unterpunkt eines offenen Eintrags ins Unterarchiv", () => {
    expect(render("- [ ] offen\n  - [x] unten fertig\n  - [ ] unten offen\n- [x] fertig\n  - [ ] mitgenommen\n")).toBe(
      '<ul><li id="aufgabe-z1">[ ]1 offen<ul><li id="aufgabe-z3">[ ]3 unten offen</li></ul>' +
        archive(2, 1, '<li id="aufgabe-z2">[x]2 unten fertig</li>') +
        "</li></ul>" +
        archive(1, 1, '<li id="aufgabe-z4">[x]4 fertig<ul><li id="aufgabe-z5">[ ]5 mitgenommen</li></ul></li>'),
    );
  });

  it("nummerierte Liste bleibt unverändert; Liste ohne Erledigte bekommt kein Archiv", () => {
    expect(render("1. [x] eins\n2. [ ] zwei\n\n- [ ] offen\n- auch offen\n")).toBe(
      '<ol><li id="aufgabe-z1">[x]1 eins</li><li id="aufgabe-z2">[ ]2 zwei</li></ol><ul><li id="aufgabe-z4">[ ]4 offen</li><li>auch offen</li></ul>',
    );
  });

  it("Leerzeilen zwischen Einträgen (Checkbox im Absatz): wandert ebenfalls ins Archiv", () => {
    expect(render("- [x] eins\n\n- [ ] zwei\n\n- [x] drei\n")).toBe(
      '<ul><li id="aufgabe-z3"><p>[ ]3 zwei</p></li></ul>' +
        archive(1, 2, '<li id="aufgabe-z1"><p>[x]1 eins</p></li><li id="aufgabe-z5"><p>[x]5 drei</p></li>'),
    );
  });

  it("ohne taskBox (Editor-Vorschau, Versionen, Teilen-Seite): kein Archiv, Reihenfolge wie im Text", () => {
    const html = render("- [ ] a\n- [x] b\n", false);
    expect(html).not.toContain("<details");
    expect(html.indexOf("a</li>")).toBeLessThan(html.indexOf("b</li>"));
  });
});

/** Wie `render`, dazu das Feld „+ Eintrag“ als `<add N>` (N = erste Zeile der Liste). */
function renderWithAdd(text: string): string {
  const props = {
    taskBox: (line: number, checked: boolean) => `${checked ? "[x]" : "[ ]"}${line}`,
    taskListAdd: (line: number) => `<add ${line}>`,
  } as MarkdownProps;
  props.children = text;
  return renderToStaticMarkup(createElement(Markdown, props))
    .replace(/ (class|data-testid)="[^"]*"/g, "")
    .replace(/\n/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/^<div>|<\/div>$/g, "");
}

describe("Markdown: „+ Eintrag“ unter Aufgabenlisten", () => {
  it("unter den offenen Einträgen, vor dem Archiv; je Aufgabenliste ein Feld", () => {
    expect(renderWithAdd("- [ ] eins\n- [x] zwei\n\nText\n\n- [ ] drei\n")).toBe(
      '<ul><li id="aufgabe-z1">[ ]1 eins</li></ul><add 1>' +
        archive(1, 1, '<li id="aufgabe-z2">[x]2 zwei</li>') +
        '<p>Text</p><ul><li id="aufgabe-z6">[ ]6 drei</li></ul><add 6>',
    );
  });

  it("ganz erledigte Liste: Feld vor dem Archiv", () => {
    expect(renderWithAdd("- [x] eins\n- [x] zwei\n")).toBe(
      "<add 1>" + archive(1, 2, '<li id="aufgabe-z1">[x]1 eins</li><li id="aufgabe-z2">[x]2 zwei</li>'),
    );
  });

  it("verschachtelt: nur die oberste Aufgabenliste; Unterliste in einer normalen Liste bekommt eins", () => {
    expect(renderWithAdd("- [ ] a\n  - [ ] b\n")).toBe('<ul><li id="aufgabe-z1">[ ]1 a<ul><li id="aufgabe-z2">[ ]2 b</li></ul></li></ul><add 1>');
    expect(renderWithAdd("- Einkauf\n  - [ ] Milch\n")).toBe('<ul><li>Einkauf<ul><li id="aufgabe-z2">[ ]2 Milch</li></ul><add 2></li></ul>');
  });

  it("keine Aufgabenliste, kein Feld; ohne Renderer (kein Schreibrecht) auch nicht", () => {
    expect(renderWithAdd("- eins\n- zwei\n\n1. drei\n")).not.toContain("<add");
    expect(render("- [ ] eins\n")).not.toContain("<add");
  });
});

describe("Markdown: Zusatz unter einzelnen Aufgaben (Vorschlag für die Fälligkeit)", () => {
  const withNotes = (text: string, lines: number[]) => {
    const props = { taskBox: (line: number) => `[${line}]`, taskNotes: { lines: new Set(lines), render: (line: number) => `(note ${line})` } } as unknown as MarkdownProps;
    props.children = text;
    return renderToStaticMarkup(createElement(Markdown, props))
      .replace(/ (class|data-testid)="[^"]*"/g, "")
      .replace(/\n/g, "")
      .replace(/^<div>|<\/div>$/g, "");
  };
  it("hinter dem Text, vor Unterpunkten, nur an den genannten Zeilen", () => {
    expect(withNotes("- [ ] a **b**\n  - [ ] c\n- [ ] d\n", [1, 2])).toBe(
      '<ul><li id="aufgabe-z1">[1] a <strong>b</strong>(note 1)<ul><li id="aufgabe-z2">[2] c(note 2)</li></ul></li><li id="aufgabe-z3">[3] d</li></ul>',
    );
  });
  it("lockere Liste: im Absatz; Nutzertext kann den Platzhalter nicht setzen", () => {
    expect(withNotes("- [ ] a\n\n- [ ] b\n", [3])).toBe('<ul><li id="aufgabe-z1"><p>[1] a</p></li><li id="aufgabe-z3"><p>[3] b(note 3)</p></li></ul>');
    expect(withNotes('- [ ] a <span data-task-note="1">x</span>\n', [])).not.toContain("(note");
  });
});
