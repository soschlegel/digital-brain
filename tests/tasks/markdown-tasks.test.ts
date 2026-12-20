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
