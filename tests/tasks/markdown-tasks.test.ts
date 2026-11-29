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
});
