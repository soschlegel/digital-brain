import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RichLine } from "@/components/release-notes/rich-line";

const html = (text: string) => renderToStaticMarkup(createElement(RichLine, { text }));

describe("Release-Notizen: Zeile darstellen", () => {
  it("setzt **fett** um und lässt keine Sternchen stehen", () => {
    const out = html("**Neu: Projekte archivieren.** Unter **Einstellungen → Profil** mit **Archivieren**.");
    expect(out).not.toContain("**");
    expect(out).toContain("<strong");
    expect(out).toContain("Neu: Projekte archivieren.");
    expect(out.match(/<strong/g)).toHaveLength(3);
  });

  it("stellt Code in Backticks dar, auch innerhalb von Fettschrift", () => {
    const out = html("Werkzeug `move_item` und **der Schalter `topicCreate`**.");
    expect(out.match(/<code/g)).toHaveLength(2);
    expect(out).not.toContain("`");
  });

  it("behandelt ** in Code nicht als Fettschrift und gibt nie HTML aus", () => {
    const out = html("Muster `a ** b ** c` und <b>kein HTML</b>");
    expect(out).not.toContain("<strong");
    expect(out).toContain("&lt;b&gt;kein HTML&lt;/b&gt;");
  });

  it("lässt ein einzelnes ** ohne Gegenstück stehen", () => {
    expect(html("2 ** 3 ist 8")).toContain("2 ** 3 ist 8");
  });
});
