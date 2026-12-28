/**
 * Filter der Sammelseite „Aufgaben“: Adresse lesen (tolerant) und bauen
 * (Standardwerte weglassen, Filteränderung → Seite 1).
 */
import { describe, expect, it } from "vitest";

import { activeFilterCount, DEFAULT_TASK_FILTER, hasNarrowingFilter, parseTaskFilter, taskFilterHref, taskFilterQuery } from "@/lib/tasks/collection-filter";

describe("Sammelseite Aufgaben: Filter in der Adresse", () => {
  it("leere Adresse = Standard, Standard ergibt leere Adresse", () => {
    expect(parseTaskFilter({})).toEqual(DEFAULT_TASK_FILTER);
    expect(taskFilterQuery(DEFAULT_TASK_FILTER)).toBe("");
    expect(taskFilterHref(DEFAULT_TASK_FILTER)).toBe("/aufgaben");
  });

  it("liest alle Filter und baut dieselbe Adresse wieder", () => {
    const q = "projekt=haus-garten&topic=beete&status=alle&wer=meine&faellig=ueberfaellig&gruppe=projekt&seite=3";
    const f = parseTaskFilter(new URLSearchParams(q));
    expect(f).toEqual({ project: "haus-garten", topic: "beete", status: "all", mine: true, due: "overdue", group: "project", quiet: false, checklists: false, suggestions: false, page: 3 });
    expect(taskFilterQuery(f)).toBe(q);
    expect(parseTaskFilter({ faellig: "woche", status: "erledigt" })).toMatchObject({ due: "week", status: "done" });
    expect(parseTaskFilter({ faellig: "heute" }).due).toBe("today");
    expect(parseTaskFilter({ faellig: "ohne" }).due).toBe("none");
    expect(parseTaskFilter({ "alle-projekte": "1" }).quiet).toBe(true);
  });

  it("Checklisten einblenden: in der Adresse, kein einschränkender Filter", () => {
    expect(parseTaskFilter({ checklisten: "1" }).checklists).toBe(true);
    expect(parseTaskFilter({ checklisten: "ja" }).checklists).toBe(false);
    expect(taskFilterHref({ ...DEFAULT_TASK_FILTER, checklists: true })).toBe("/aufgaben?checklisten=1");
    expect(taskFilterHref({ ...DEFAULT_TASK_FILTER, checklists: true }, { checklists: false })).toBe("/aufgaben");
    expect(activeFilterCount({ ...DEFAULT_TASK_FILTER, checklists: true })).toBe(0);
    expect(hasNarrowingFilter({ ...DEFAULT_TASK_FILTER, checklists: true })).toBe(false);
  });

  it("Vorschläge: offene Aufgaben ohne Fälligkeit, Status und Fälligkeit gelten nicht", () => {
    const f = parseTaskFilter({ vorschlaege: "1", status: "erledigt", faellig: "heute", wer: "meine" });
    expect(f).toMatchObject({ suggestions: true, status: "open", due: "all", mine: true });
    expect(taskFilterHref(f)).toBe("/aufgaben?wer=meine&vorschlaege=1");
    expect(taskFilterHref({ ...DEFAULT_TASK_FILTER, status: "done", due: "week" }, { suggestions: true })).toBe("/aufgaben?vorschlaege=1");
    expect(taskFilterHref(f, { status: "all" })).toBe("/aufgaben?status=alle&wer=meine");
    expect(taskFilterHref(f, { due: "today" })).toBe("/aufgaben?wer=meine&faellig=heute");
    expect(taskFilterHref(f, { page: 2 })).toBe("/aufgaben?wer=meine&vorschlaege=1&seite=2");
    expect(taskFilterHref(f, { suggestions: false })).toBe("/aufgaben?wer=meine");
  });

  it("Kaputtes fällt still auf den Standard zurück", () => {
    const f = parseTaskFilter({ projekt: "../x", topic: "t", status: "done", faellig: "gestern", seite: "-2", gruppe: "zufall", wer: "alle" });
    expect(f).toEqual(DEFAULT_TASK_FILTER);
    // Zu hoch ist nicht kaputt: gezeigt wird die letzte Seite (readPage, tests/misc/pages.test.ts).
    expect(parseTaskFilter({ seite: "99999" }).page).toBe(99999);
    expect(parseTaskFilter({ seite: "2.5" }).page).toBe(1);
    // Topic nur mit Projekt (Kurznamen gelten je Projekt).
    expect(parseTaskFilter({ topic: "beete" }).topic).toBeNull();
    // Mehrfach angegeben: der erste Wert gilt.
    expect(parseTaskFilter({ projekt: ["a", "b"] }).project).toBe("a");
    expect(parseTaskFilter({ faellig: "" }).due).toBe("all");
  });

  it("Filteränderung führt auf Seite 1, Projektwechsel verwirft das Topic", () => {
    const f = parseTaskFilter({ projekt: "haus", topic: "keller", seite: "4" });
    expect(taskFilterHref(f, { mine: true })).toBe("/aufgaben?projekt=haus&topic=keller&wer=meine");
    expect(taskFilterHref(f, { page: 5 })).toBe("/aufgaben?projekt=haus&topic=keller&seite=5");
    expect(taskFilterHref(f, { project: "auto" })).toBe("/aufgaben?projekt=auto");
    expect(taskFilterHref(f, { project: null })).toBe("/aufgaben");
    // „Alle Projekte einbeziehen“ gilt nur ohne gewähltes Projekt.
    expect(taskFilterHref({ ...f, quiet: true })).toBe("/aufgaben?projekt=haus&topic=keller");
    expect(taskFilterHref({ ...DEFAULT_TASK_FILTER, quiet: true })).toBe("/aufgaben?alle-projekte=1");
  });

  it("einschränkende Filter erkennen (Leerzustand)", () => {
    expect(hasNarrowingFilter(DEFAULT_TASK_FILTER)).toBe(false);
    expect(hasNarrowingFilter({ ...DEFAULT_TASK_FILTER, group: "project", status: "all" })).toBe(false);
    expect(hasNarrowingFilter({ ...DEFAULT_TASK_FILTER, mine: true })).toBe(true);
    expect(hasNarrowingFilter({ ...DEFAULT_TASK_FILTER, due: "none" })).toBe(true);
    expect(hasNarrowingFilter({ ...DEFAULT_TASK_FILTER, project: "x" })).toBe(true);
  });

  it("zählt aktive Filter für den Knopf „Filter“ am Handy (Gruppierung zählt nicht)", () => {
    expect(activeFilterCount(DEFAULT_TASK_FILTER)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_TASK_FILTER, group: "project", quiet: true, page: 4 })).toBe(0);
    expect(activeFilterCount(parseTaskFilter(new URLSearchParams("projekt=haus&topic=beete&status=alle&wer=meine&faellig=heute")))).toBe(5);
    // Topic ohne Projekt gibt es nicht.
    expect(activeFilterCount({ ...DEFAULT_TASK_FILTER, topic: "beete" })).toBe(0);
  });
});
