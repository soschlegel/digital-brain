import { describe, expect, it } from "vitest";

import { NOTE_PAGE_MAX, NOTE_PAGE_SIZE, notesBrowserHref, parseNoteBrowserParams } from "@/lib/content/note-browser-url";
import { noteExcerpt } from "@/lib/content/note-browser";

describe("Adresse der Notizen-Ansicht", () => {
  it("liest Ort, Notiz, Sortierung und Anzahl tolerant", () => {
    expect(parseNoteBrowserParams({})).toEqual({ ort: null, notiz: null, sort: "geaendert", anzahl: NOTE_PAGE_SIZE, badOrt: false });
    expect(parseNoteBrowserParams({ ort: "haus/heizung", notiz: "abc123", sort: "titel", anzahl: "120" })).toEqual({
      ort: { projectSlug: "haus", topicSlug: "heizung" },
      notiz: "abc123",
      sort: "titel",
      anzahl: 150,
      badOrt: false,
    });
    expect(parseNoteBrowserParams({ ort: "haus" }).ort).toEqual({ projectSlug: "haus", topicSlug: null });
    expect(parseNoteBrowserParams({ anzahl: "999999" }).anzahl).toBe(NOTE_PAGE_MAX);
    expect(parseNoteBrowserParams({ anzahl: "-3" }).anzahl).toBe(NOTE_PAGE_SIZE);
    expect(parseNoteBrowserParams({ sort: "x" }).sort).toBe("geaendert");
  });

  it("kaputte Angaben melden „nicht gefunden“ statt still etwas anderes zu zeigen", () => {
    for (const ort of ["a/b/c", "../x", "Haus", "a/", "/b", "a b"]) expect(parseNoteBrowserParams({ ort }).badOrt).toBe(true);
    expect(parseNoteBrowserParams({ notiz: "<script>" }).badOrt).toBe(true);
  });

  it("schreibt kurze, teilbare Adressen", () => {
    expect(notesBrowserHref({})).toBe("/notizen");
    expect(notesBrowserHref({ ort: { projectSlug: "haus", topicSlug: "heizung" }, notiz: "n1", sort: "titel", anzahl: 100 })).toBe(
      "/notizen?ort=haus/heizung&notiz=n1&sort=titel&anzahl=100",
    );
    expect(notesBrowserHref({ ort: { projectSlug: "haus", topicSlug: null }, sort: "geaendert", anzahl: NOTE_PAGE_SIZE })).toBe("/notizen?ort=haus");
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
