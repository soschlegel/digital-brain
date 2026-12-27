import { describe, expect, it } from "vitest";

import { notesBrowserHref, parseNoteBrowserParams } from "@/lib/content/note-browser-url";
import { noteExcerpt } from "@/lib/content/note-browser";

describe("Adresse der Notizen-Ansicht", () => {
  it("liest Ort, Notiz, Sortierung und Seite tolerant", () => {
    expect(parseNoteBrowserParams({})).toEqual({ ort: null, notiz: null, sort: "geaendert", nurNeues: false, seite: 1, badOrt: false });
    expect(parseNoteBrowserParams({ ort: "haus/heizung", notiz: "abc123", sort: "titel", seite: "3" })).toEqual({
      ort: { projectSlug: "haus", topicSlug: "heizung" },
      notiz: "abc123",
      sort: "titel",
      nurNeues: false,
      seite: 3,
      badOrt: false,
    });
    expect(parseNoteBrowserParams({ ort: "haus" }).ort).toEqual({ projectSlug: "haus", topicSlug: null });
    expect(parseNoteBrowserParams({ seite: "-3" }).seite).toBe(1);
    // Alte Adressen („Mehr laden“ bis Dezember 2026) zeigen einfach die erste Seite.
    expect(parseNoteBrowserParams({ anzahl: "150" }).seite).toBe(1);
    expect(parseNoteBrowserParams({ sort: "x" }).sort).toBe("geaendert");
  });

  it("kaputte Angaben melden „nicht gefunden“ statt still etwas anderes zu zeigen", () => {
    for (const ort of ["a/b/c", "../x", "Haus", "a/", "/b", "a b"]) expect(parseNoteBrowserParams({ ort }).badOrt).toBe(true);
    expect(parseNoteBrowserParams({ notiz: "<script>" }).badOrt).toBe(true);
  });

  it("schreibt kurze, teilbare Adressen", () => {
    expect(notesBrowserHref({})).toBe("/notizen");
    expect(notesBrowserHref({ ort: { projectSlug: "haus", topicSlug: "heizung" }, notiz: "n1", sort: "titel", seite: 2 })).toBe(
      "/notizen?ort=haus/heizung&notiz=n1&sort=titel&seite=2",
    );
    expect(notesBrowserHref({ ort: { projectSlug: "haus", topicSlug: null }, sort: "geaendert", seite: 1 })).toBe("/notizen?ort=haus");
    // „Neu“ am Eingang heißt wie in den Listen der Orte; anderes als `neu` gilt als „Alle“.
    expect(notesBrowserHref({ ort: { projectSlug: "haus", topicSlug: null }, nurNeues: true, seite: 2 })).toBe("/notizen?ort=haus&eingang=neu&seite=2");
    expect(parseNoteBrowserParams({ ort: "haus", eingang: "neu" }).nurNeues).toBe(true);
    expect(parseNoteBrowserParams({ ort: "haus", eingang: "alt" }).nurNeues).toBe(false);
    // Rundweg: was geschrieben wird, liest sich gleich zurück.
    const href = notesBrowserHref({ ort: { projectSlug: "a-1", topicSlug: "b-2" }, notiz: "x9" });
    const sp = Object.fromEntries(new URL(href, "http://h").searchParams);
    expect(parseNoteBrowserParams(sp).ort).toEqual({ projectSlug: "a-1", topicSlug: "b-2" });
  });

  it("Auszug: Markdown bereinigt, Überschriften weg, gekürzt", () => {
    expect(noteExcerpt("# Titel\n\n**Fett** `code` [Link](https://x)", false)).toBe("Fett code Link");
    expect(noteExcerpt("kurz", true)).toBe("kurz …");
    const long = noteExcerpt("wort ".repeat(100), false);
    expect(long.length).toBeLessThanOrEqual(182);
    expect(long.endsWith(" …")).toBe(true);
  });
});
