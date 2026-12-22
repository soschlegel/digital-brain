import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HelpBody } from "@/components/help/help-body";
import { getHelpTopic, HELP_DIR, listHelpTopics } from "@/lib/help/content";
import { HELP_LINKS } from "@/lib/help/links";
import { collectLinkTargets, HELP_FILE, headingIds, helpImageSrc, parseHelp, parseHelpRef, rewriteHelpLinks, slugify } from "@/lib/help/markdown";

describe("Anwender-Hilfe: Aufbereitung", () => {
  it("liest Titel, Kurzbeschreibung und Überschriften mit Ankern", () => {
    const doc = parseHelp("# Notizen\n\nErster Absatz\nzweite Zeile mit **fett**.\n\n## Der Editor\n\n- eins\n\n### Versionen\n\ntext\n");
    expect(doc.title).toBe("Notizen");
    expect(doc.summary).toBe("Erster Absatz zweite Zeile mit fett.");
    expect(headingIds(doc)).toEqual(["der-editor", "versionen"]);
    expect(doc.parts.map((p) => p.type)).toEqual(["markdown", "heading", "markdown", "heading", "markdown"]);
  });

  it("Anker: Umlaute, Anführungszeichen, doppelte Überschriften", () => {
    expect(slugify("Was bedeuten „sicher“ und „unklar“?")).toBe("was-bedeuten-sicher-und-unklar");
    expect(slugify("Größe & Straße")).toBe("groesse-strasse");
    expect(headingIds(parseHelp("# T\n\n## Tipp\n\n## Tipp\n"))).toEqual(["tipp", "tipp-2"]);
  });

  it("Überschriften in Codeblöcken zählen nicht (auch bei vier Backticks)", () => {
    const doc = parseHelp("# T\n\n## Echt\n\n````\n```mermaid\n# kein Titel\n```\n````\n\n## Auch echt\n\n```\n## nein\n```\n");
    expect(headingIds(doc)).toEqual(["echt", "auch-echt"]);
  });

  it("Querverweise zwischen Themen werden Adressen der App", () => {
    expect(parseHelpRef("05-notizen.md")).toEqual({ slug: "notizen", hash: null });
    expect(parseHelpRef("./05-notizen.md#der-editor")).toEqual({ slug: "notizen", hash: "der-editor" });
    expect(parseHelpRef("05-notizen.md#\"x")).toBeNull();
    expect(parseHelpRef("javascript:alert(1)")).toBeNull();
    expect(rewriteHelpLinks("Siehe [Notizen](05-notizen.md#versionen) und [Neu](/neuigkeiten).")).toBe(
      "Siehe [Notizen](/hilfe/notizen#versionen) und [Neu](/neuigkeiten).",
    );
    // Unzulässige Anker werden entschärft, Codeblöcke bleiben unberührt.
    expect(rewriteHelpLinks("[x](05-notizen.md#a\"b)")).toBe("[x](#)");
    expect(rewriteHelpLinks("```\n[x](05-notizen.md)\n```")).toBe("```\n[x](05-notizen.md)\n```");
  });
});

describe("Anwender-Hilfe: Darstellung", () => {
  const html = (md: string) => renderToStaticMarkup(createElement(HelpBody, { doc: parseHelp(md) }));

  it("setzt stabile Anker an die Überschriften", () => {
    const out = html("# T\n\nText\n\n## Der Editor\n\nMehr\n");
    expect(out).toContain('id="der-editor"');
    expect(out).toContain('href="#der-editor"');
  });

  it("rohes HTML und gefährliche Links bleiben wirkungslos", () => {
    const out = html('# T\n\n<script>alert(1)</script> <img src=x onerror="alert(1)">\n\n[Klick](javascript:alert(1))');
    expect(out).not.toContain("<script");
    expect(out).not.toContain("<img");
    expect(out).not.toContain("javascript:");
  });

  it("Querverweise zeigen auf /hilfe", () => {
    expect(html("# T\n\n[Notizen](05-notizen.md#versionen)")).toContain('href="/hilfe/notizen#versionen"');
  });

  it("Bilder nur aus public/hilfe-bilder/, ausgeliefert von der App selbst", () => {
    expect(helpImageSrc("../../public/hilfe-bilder/notiz-editor.png")).toBe("/hilfe-bilder/notiz-editor.png");
    for (const bad of [
      "https://example.org/x.png",
      "//example.org/x.png",
      "/hilfe-bilder/x.png",
      "../../public/icons/icon-192.png",
      "../../public/hilfe-bilder/../icons/icon-192.png",
      "../../public/hilfe-bilder/x.svg",
      "../../public/hilfe-bilder/X.png",
      "data:image/png;base64,AAAA",
    ]) {
      expect(helpImageSrc(bad), bad).toBeNull();
    }
    const out = html("# T\n\nText\n\n![Die Übersicht](../../public/hilfe-bilder/uebersicht.png)\n\n![fremd](https://example.org/x.png)");
    expect(out).toContain('src="/hilfe-bilder/uebersicht.png"');
    expect(out).toContain('alt="Die Übersicht"');
    expect(out).not.toContain("example.org");
    expect(out).toContain("[fremd]");
  });
});

describe("Anwender-Hilfe: Inhalte in docs/anwender/", () => {
  const topics = listHelpTopics({ isAdmin: true });

  it("Themen in fester Reihenfolge, jedes mit Titel und Kurzbeschreibung", () => {
    expect(topics.map((t) => t.slug)).toEqual([
      "erste-schritte",
      "zwei-faktor-anmeldung",
      "projekte-und-topics",
      "mitglieder-und-rechte",
      "notizen",
      "dateien",
      "suchen",
      "grafiken",
      "repos-und-git",
      "transfer",
      "am-handy",
      "ki-assistenten-verbinden",
      "einstellungen-und-api-keys",
      "fuer-admins",
      "aufgaben",
      "termine-und-kalender",
      "erinnerungen",
      "ki-auswertung",
      "sicherung-nach-github",
      "posteingang",
      "oeffentlich-teilen",
      "audio-und-video",
      "erstauswertung",
      "stichworte",
      "spaeter-wieder-zeigen",
    ]);
    for (const t of topics) {
      expect(t.title, t.file).not.toBe("Hilfe");
      expect(t.summary.length, t.file).toBeGreaterThan(40);
    }
  });

  it("das Admin-Thema sieht nur, wer Admin ist", () => {
    expect(listHelpTopics({ isAdmin: false }).map((t) => t.slug)).not.toContain("fuer-admins");
    expect(getHelpTopic("fuer-admins")).toBeNull();
    expect(getHelpTopic("fuer-admins", { isAdmin: true })).not.toBeNull();
  });

  it("jeder Querverweis zeigt auf ein vorhandenes Thema und einen vorhandenen Anker", () => {
    const appPages = new Set(["/neuigkeiten", "/teilen"]);
    for (const t of topics) {
      const source = readFileSync(path.join(HELP_DIR, t.file), "utf8");
      const own = getHelpTopic(t.slug, { isAdmin: true })!.doc;
      for (const target of collectLinkTargets(source)) {
        const where = `${t.file} → ${target}`;
        if (/\.md(#|$)/.test(target)) {
          const ref = parseHelpRef(target);
          expect(ref, where).not.toBeNull();
          const found = getHelpTopic(ref!.slug, { isAdmin: true });
          expect(found, where).not.toBeNull();
          if (ref!.hash) expect(headingIds(found!.doc), where).toContain(ref!.hash);
        } else if (target.startsWith("#")) {
          expect(headingIds(own), where).toContain(target.slice(1));
        } else if (target.endsWith(".png")) {
          // Bild: nur aus dem festen Ordner, und die Datei muss es geben.
          const src = helpImageSrc(target);
          expect(src, where).not.toBeNull();
          expect(existsSync(path.join(process.cwd(), "public", src!)), where).toBe(true);
        } else {
          expect(appPages.has(target), where).toBe(true);
        }
      }
    }
  });

  it("jede Kontexthilfe der App zeigt auf ein vorhandenes Thema und einen vorhandenen Anker", () => {
    for (const [key, url] of Object.entries(HELP_LINKS)) {
      const m = /^\/hilfe\/([a-z0-9-]+)(?:#([a-z0-9-]+))?$/.exec(url);
      expect(m, key).not.toBeNull();
      const found = getHelpTopic(m![1], { isAdmin: true });
      expect(found, key).not.toBeNull();
      if (m![2]) expect(headingIds(found!.doc), key).toContain(m![2]);
    }
  });

  it("enthält keine echten Adressen, Hostnamen oder HTML", () => {
    for (const file of readdirSync(HELP_DIR).filter((f) => HELP_FILE.test(f))) {
      const text = readFileSync(path.join(HELP_DIR, file), "utf8");
      expect(text, file).not.toMatch(/<\/?[a-z][^>]*>/i);
      expect(text, file).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
      for (const m of text.matchAll(/https?:\/\/([^\s/`)"']+)/g)) {
        expect(["brain.example.de", "example.org"], `${file}: ${m[1]}`).toContain(m[1]);
      }
    }
  });

  it("nur Dateien NN-thema.md zählen (README und anderes nicht)", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "hilfe-"));
    writeFileSync(path.join(dir, "README.md"), "# Pflege\n\nNicht anzeigen.");
    writeFileSync(path.join(dir, "02-zwei.md"), "# Zwei\n\nZweites Thema.");
    writeFileSync(path.join(dir, "01-eins.md"), "# Eins\n\nErstes Thema.");
    writeFileSync(path.join(dir, "notiz.md"), "# Notiz");
    expect(listHelpTopics({ dir }).map((t) => t.slug)).toEqual(["eins", "zwei"]);
    expect(getHelpTopic("readme", { dir })).toBeNull();
  });
});
