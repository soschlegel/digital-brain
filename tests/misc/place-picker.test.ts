import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PlacePicker } from "@/components/places/place-picker";
import { movePickerProjects } from "@/lib/content/move-text";
import { findPlace, highlight, pickerRows, placeLabel, placeValue, ROW_LIMIT, searchPlaces, type PickerProject } from "@/lib/places/picker";
import { PUBLIC_TOPIC_TEXT, PUBLIC_TOPIC_TEXT_MANY } from "@/lib/shares/public-topic-text";

const proj = (id: string, name: string, topics: string[], opts: Partial<PickerProject> = {}): PickerProject => ({
  id,
  name,
  color: "blau",
  icon: null,
  hidden: false,
  archived: false,
  direct: placeValue("colon", id, null),
  topics: topics.map((t) => ({ id: `${id}-${t}`, name: t, value: placeValue("colon", id, `${id}-${t}`) })),
  ...opts,
});

const garten = proj("g", "Garten", ["Beete", "Obstbäume"]);
const haus = proj("h", "Haus", ["Keller"]);
const alt = proj("a", "Altes Projekt", ["Archivkram"], { hidden: true });
const solo = proj("s", "Solo", []);
const all = [garten, haus, alt, solo];
const base = { query: "", expanded: new Set<string>(), showHidden: false, level: null, narrow: false };

describe("Ortswahl: Werte und Beschriftung", () => {
  it("Formate wie die bisherigen Formulare", () => {
    expect(placeValue("pipe", "p", null)).toBe("p|");
    expect(placeValue("pipe", "p", "t")).toBe("p|t");
    expect(placeValue("colon", "p", null)).toBe("p");
    expect(placeValue("colon", "p", "t")).toBe("p:t");
  });

  it("findet den Ort zu einem Wert und beschriftet „Projekt › Topic“", () => {
    expect(placeLabel(findPlace(all, "g:g-Beete")!)).toBe("Garten › Beete");
    expect(placeLabel(findPlace(all, "h")!)).toBe("Haus");
    expect(findPlace(all, "unbekannt")).toBeNull();
    expect(findPlace(all, "")).toBeNull();
  });
});

describe("Ortswahl: Suche", () => {
  it("filtert Projekte UND Topics, auch „Projekt Topic“ und ohne Umlaute", () => {
    expect(searchPlaces(all, "beete").map((x) => [x.project.id, x.topics.map((t) => t.name)])).toEqual([["g", ["Beete"]]]);
    expect(searchPlaces(all, "garten obst")[0].topics.map((t) => t.name)).toEqual(["Obstbäume"]);
    expect(searchPlaces(all, "obstbaeume")[0].topics.map((t) => t.name)).toEqual(["Obstbäume"]);
    // Projekttreffer bringt alle Orte des Projekts mit.
    const h = searchPlaces(all, "haus")[0];
    expect(h.direct).toBe(true);
    expect(h.topics.map((t) => t.name)).toEqual(["Keller"]);
  });

  it("ausgeblendete und archivierte nachrangig", () => {
    const list = [proj("x", "Keller alt", [], { archived: true }), proj("y", "Keller neu", [])];
    expect(searchPlaces(list, "keller").map((x) => x.project.id)).toEqual(["y", "x"]);
  });

  it("hebt Treffer hervor, nur als Text", () => {
    expect(highlight("Obstbäume", "bäu")).toEqual([
      { text: "Obst", hit: false },
      { text: "bäu", hit: true },
      { text: "me", hit: false },
    ]);
    expect(highlight("<b>x</b>", "")).toEqual([{ text: "<b>x</b>", hit: false }]);
  });
});

describe("Ortswahl: Zeilen", () => {
  it("Baum: Projekte zugeklappt, ausgeblendete hinter „Alle zeigen“, Projekt ohne Topics direkt wählbar", () => {
    const rows = pickerRows(all, { recent: [], empty: null }, base);
    expect(rows.map((r) => r.kind)).toEqual(["project", "project", "place", "toggle"]);
    expect(rows.some((r) => r.kind === "project" && r.project.id === "a")).toBe(false);
    const shown = pickerRows(all, { recent: [], empty: null }, { ...base, showHidden: true });
    expect(shown.some((r) => r.kind === "project" && r.project.id === "a")).toBe(true);
  });

  it("Aufklappen zeigt „Direkt am Projekt“ und Topics auf Ebene 2", () => {
    const rows = pickerRows(all, { recent: [], empty: null }, { ...base, expanded: new Set(["g"]) });
    const places = rows.filter((r) => r.kind === "place" && r.place.project.id === "g");
    expect(places.map((r) => (r.kind === "place" ? [r.level, r.place.topic?.name ?? null] : null))).toEqual([
      [2, null],
      [2, "Beete"],
      [2, "Obstbäume"],
    ]);
  });

  it("„Zuletzt benutzt“ oben, nur vorhandene Orte; leerer Wert für Filter", () => {
    const rows = pickerRows(all, { recent: ["h/h-Keller", "x/unbekannt", "g/"], empty: { label: "Alle Orte", value: "" } }, base);
    expect(rows[0]).toMatchObject({ kind: "empty", label: "Alle Orte" });
    expect(rows[1]).toMatchObject({ kind: "heading", label: "Zuletzt benutzt" });
    const recent = rows.slice(2, 4);
    expect(recent.map((r) => (r.kind === "place" ? placeLabel(r.place) : r.kind))).toEqual(["Haus › Keller", "Garten"]);
  });

  it("Handy: Ebenen — Projekt antippen zeigt seine Orte mit Zurück", () => {
    const level1 = pickerRows(all, { recent: [], empty: null }, { ...base, narrow: true });
    expect(level1.filter((r) => r.kind === "project").every((r) => r.kind === "project" && !r.expanded)).toBe(true);
    const level2 = pickerRows(all, { recent: [], empty: null }, { ...base, narrow: true, level: "g" });
    expect(level2[0]).toMatchObject({ kind: "back" });
    expect(level2.filter((r) => r.kind === "place").length).toBe(3);
  });

  it("bleibt bei vielen Orten begrenzt", () => {
    const many = Array.from({ length: 600 }, (_, i) => proj(`p${i}`, `Projekt ${i}`, []));
    const rows = pickerRows(many, { recent: [], empty: null }, base);
    expect(rows.length).toBeLessThanOrEqual(ROW_LIMIT + 1);
    expect(rows.at(-1)?.kind).toBe("more");
  });
});

describe("Ortswahl: Hinweis am öffentlich geteilten Topic", () => {
  const [beete, obst] = garten.topics;
  const projects = [{ ...garten, topics: [{ ...beete, shared: true }, obst] }];
  const html = (value: string, publicNotice?: "one" | "many" | "none") =>
    renderToStaticMarkup(createElement(PlacePicker, { id: "x", name: "target", label: "Ort", projects, defaultValue: value, publicNotice }));

  it("nur beim gewählten geteilten Topic, nicht am Nachbarn und nicht direkt am Projekt", () => {
    expect(html(beete.value)).toContain(PUBLIC_TOPIC_TEXT);
    expect(html(beete.value, "many")).toContain(PUBLIC_TOPIC_TEXT_MANY);
    expect(html(beete.value, "none")).not.toContain("öffentlich geteilt");
    expect(html(obst.value)).not.toContain("öffentlich geteilt");
    expect(html(garten.direct!)).not.toContain("öffentlich geteilt");
  });
});

describe("Ortswahl beim Verschieben", () => {
  it("aktuelles Projekt zuerst, aktueller Ort fehlt (außer includeCurrent), Werte wie das <select>", () => {
    const choices = [
      { id: "b", name: "B", slug: "b", places: [{ topicId: null, topicName: null }] },
      { id: "a", name: "A", slug: "a", places: [{ topicId: null, topicName: null }, { topicId: "t", topicName: "T" }] },
    ];
    const out = movePickerProjects(choices, { projectId: "a", topicId: "t" });
    expect(out.map((p) => p.id)).toEqual(["a", "b"]);
    expect(out[0].direct).toBe("a|");
    expect(out[0].topics).toEqual([]);
    expect(movePickerProjects(choices, { projectId: "a", topicId: "t" }, { includeCurrent: true })[0].topics.map((t) => t.value)).toEqual(["a|t"]);
  });
});
