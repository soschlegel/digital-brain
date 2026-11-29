import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Markdown } from "@/components/content/markdown";

describe("Markdown: Aufgaben-Checkboxen", () => {
  const md = "Text\n\n- [ ] eins\n- [x] zwei\n\n```\n- [ ] code\n```\n";

  it("ohne taskBox: deaktiviert wie bisher, ohne Sprungmarken", () => {
    const html = renderToStaticMarkup(createElement(Markdown, { children: md }));
    expect(html.match(/disabled/g)).toHaveLength(2);
    expect(html).not.toContain("aufgabe-z");
  });

  it("mit taskBox: Zeile und Häkchen aus dem Quelltext, Sprungmarke am Listeneintrag", () => {
    const seen: Array<[number, boolean]> = [];
    const html = renderToStaticMarkup(
      createElement(Markdown, {
        children: md,
        taskBox: (line: number, checked: boolean) => {
          seen.push([line, checked]);
          return createElement("button", { "data-line": line }, checked ? "x" : "o");
        },
      }),
    );
    expect(seen).toEqual([
      [3, false],
      [4, true],
    ]);
    expect(html).toContain('id="aufgabe-z3"');
    expect(html).toContain('id="aufgabe-z4"');
    expect(html).not.toContain("disabled");
  });
});
