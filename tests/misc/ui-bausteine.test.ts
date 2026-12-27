import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { jsx } from "react/jsx-runtime";
import { describe, expect, it } from "vitest";

import { ProjectTile } from "@/components/shell/project-color";
import { Badge, badgeClass } from "@/components/ui/badge";
import { RowList } from "@/components/ui/rows";

const html = renderToStaticMarkup;

/** Alle .tsx-Dateien der Oberfläche. */
function sources(): Array<{ file: string; text: string }> {
  return ["app", "components"].flatMap((root) =>
    readdirSync(path.join(process.cwd(), root), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => ({ file: path.join(root, f), text: readFileSync(path.join(process.cwd(), root, f), "utf8") })),
  );
}

describe("Etikett", () => {
  it("reicht Beschreibung und Kennung durch, Größe und Ton aus der Tabelle", () => {
    const out = html(jsx(Badge, { tone: "accent", size: "sm", title: "Hinweis", className: "ml-1", children: "neu" }));
    expect(out).toContain('title="Hinweis"');
    expect(out).toContain("bg-accent-50");
    expect(out).toContain("text-[0.6875rem]");
    expect(out).toContain("ml-1");
    expect(out).toMatch(/>neu<\/span>$/);
  });

  it("Link-Form nur auf Wunsch, Größe abschaltbar", () => {
    expect(badgeClass({ link: true })).toContain("hover:ring-accent-500");
    expect(badgeClass()).not.toContain("hover:");
    expect(badgeClass({ size: null })).not.toContain("px-");
  });
});

describe("Projektkachel", () => {
  it("ohne Symbol der Anfangsbuchstabe — als Attribut, nicht im Text der Zeile", () => {
    const out = html(jsx(ProjectTile, { color: "blau", name: "„überall“" }));
    expect(out).toContain('data-letter="Ü"');
    expect(out).toMatch(/><\/span>$/);
  });

  it("mit Symbol kein Buchstabe, im Punkt keins von beiden", () => {
    const icon = html(jsx(ProjectTile, { color: "blau", icon: "garten", name: "Garten" }));
    expect(icon).toContain("<svg");
    expect(icon).not.toContain("data-letter");
    const dot = html(jsx(ProjectTile, { color: "blau", icon: "garten", size: "dot" }));
    expect(dot).not.toContain("<svg");
    expect(dot).not.toContain("data-letter");
  });
});

describe("Zeilenliste", () => {
  it("geordnet als <ol>, ohne Beschnitt für Menüs", () => {
    expect(html(jsx(RowList, { ordered: true, children: null }))).toMatch(/^<ol /);
    const open = html(jsx(RowList, { clip: false, children: null }));
    expect(open).toMatch(/^<ul /);
    expect(open).not.toContain("overflow-hidden");
  });
});

describe("Symbolsprache", () => {
  it("keine Emojis im Code der Oberfläche", () => {
    const hits = sources().filter((s) => /\p{Extended_Pictographic}/u.test(s.text.replace(/[↔↗©®™]/gu, "")));
    expect(hits.map((s) => s.file)).toEqual([]);
  });
});
