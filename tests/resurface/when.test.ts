/**
 * „Später wieder zeigen“: Schnellwahl und freie Eingabe → Tag, Anzeige,
 * Text der Mitteilung (rein, ohne Datenbank).
 */
import { describe, expect, it } from "vitest";

import { formatIsoDate } from "@/lib/dates/zone";
import { composeResurfaceMessage } from "@/lib/resurface/message";
import { choiceDate, calmSinceLabel, formatResurfaceDate, listLabel, parseResurfaceInput, sinceLabel, RESURFACE_CHOICES } from "@/lib/resurface/when";

/** Berliner Wanduhrzeit → Zeitpunkt (Winter +1 h, Sommer +2 h). */
const at = (s: string, offset = "+01:00") => new Date(`${s.replace(" ", "T")}:00${offset}`);
const NOW = at("2026-12-22 12:00");

function parsed(text: string, now = NOW): string {
  const r = parseResurfaceInput(text, now);
  return r.ok ? formatIsoDate(r.date) : `FEHLER: ${r.error}`;
}

describe("Schnellwahl", () => {
  it("rechnet von heute (Europe/Berlin)", () => {
    const today = { y: 2026, m: 12, d: 22 };
    expect(RESURFACE_CHOICES.map((c) => formatIsoDate(choiceDate(c.key, today)))).toEqual([
      "2026-12-23",
      "2026-12-29",
      "2027-01-22",
      "2027-03-22",
      "2027-06-22",
      "2027-12-22",
    ]);
  });
  it("Monatsende wird begrenzt (31.1. + 1 Monat = 28.2.)", () => {
    expect(formatIsoDate(choiceDate("1m", { y: 2027, m: 1, d: 31 }))).toBe("2027-02-28");
    expect(formatIsoDate(choiceDate("1j", { y: 2028, m: 2, d: 29 }))).toBe("2029-02-28");
  });
});

describe("freie Eingabe", () => {
  it("Angaben der Datumserkennung", () => {
    expect(parsed("in 3 Monaten")).toBe("2027-03-22");
    expect(parsed("In drei Wochen")).toBe("2027-01-12");
    expect(parsed("morgen")).toBe("2026-12-23");
    expect(parsed("heute")).toBe("2026-12-22");
    expect(parsed("nächste Woche")).toBe("2026-12-28");
    expect(parsed("Freitag")).toBe("2026-12-25");
    expect(parsed("15.3.")).toBe("2027-03-15");
    expect(parsed("am 15.3.")).toBe("2027-03-15");
    expect(parsed("ab 15.3.2027")).toBe("2027-03-15");
    expect(parsed("12. März 2027")).toBe("2027-03-12");
    expect(parsed("2027-02-01")).toBe("2027-02-01");
    // Uhrzeit zählt nicht, der Tag schon.
    expect(parsed("morgen 15 Uhr")).toBe("2026-12-23");
  });

  it("ganzer Monat: der 1. des nächsten solchen Monats", () => {
    expect(parsed("ab Februar")).toBe("2027-02-01");
    expect(parsed("Februar")).toBe("2027-02-01");
    expect(parsed("Anfang März")).toBe("2027-03-01");
    expect(parsed("im Mai 2028")).toBe("2028-05-01");
    // Im laufenden Monat (der 1. ist vorbei) → nächstes Jahr.
    expect(parsed("ab Dezember")).toBe("2027-12-01");
    expect(parsed("ab Dezember", at("2026-11-30 12:00"))).toBe("2026-12-01");
    expect(parsed("Februar 2020")).toMatch(/Vergangenheit/);
  });

  it("Jahreszeiten (meteorologisch) und Jahre", () => {
    expect(parsed("nächsten Sommer")).toBe("2027-06-01");
    expect(parsed("im Herbst")).toBe("2027-09-01");
    expect(parsed("Frühling")).toBe("2027-03-01");
    expect(parsed("Winter")).toBe("2027-12-01");
    expect(parsed("Sommer", at("2027-05-10 12:00", "+02:00"))).toBe("2027-06-01");
    expect(parsed("in einem Jahr")).toBe("2027-12-22");
    expect(parsed("in 2 Jahren")).toBe("2028-12-22");
    expect(parsed("in einem halben Jahr")).toBe("2027-06-22");
    expect(parsed("nächstes Jahr")).toBe("2027-01-01");
    expect(parsed("nächsten Monat")).toBe("2027-01-01");
  });

  it("klare Meldung statt geratenem Datum", () => {
    expect(parsed("")).toMatch(/Bitte ein Datum/);
    expect(parsed("irgendwann")).toMatch(/nicht verstanden/);
    expect(parsed("Notiz morgen ansehen")).toMatch(/nicht verstanden/);
    expect(parsed("gestern")).toMatch(/nicht verstanden/);
    expect(parsed("1.1.2020")).toMatch(/Vergangenheit/);
    expect(parsed("2020-01-01")).toMatch(/Vergangenheit/);
    // Ohne Jahr und gerade vorbei: lib/dates erkennt es bewusst nicht.
    expect(parsed("1.12.")).toMatch(/gerade erst zurück/);
    expect(parsed("in 11 Jahren")).toMatch(/nicht verstanden/);
    expect(parsed("2040-01-01")).toMatch(/Höchstens 10 Jahre/);
    expect(parsed("x".repeat(200))).toMatch(/nicht verstanden/);
  });

  it("Tageswechsel nach Berliner Zeit", () => {
    // 23:30 UTC am 22.12. ist in Berlin schon der 23.12.
    expect(parsed("morgen", new Date("2026-12-22T23:30:00Z"))).toBe("2026-12-24");
  });
});

describe("Anzeige und Mitteilung", () => {
  it("Datum und „seit“", () => {
    expect(formatResurfaceDate({ y: 2027, m: 2, d: 1 })).toBe("1.2.2027");
    const today = { y: 2027, m: 2, d: 10 };
    expect(sinceLabel({ y: 2027, m: 2, d: 10 }, today)).toBe("seit heute");
    expect(sinceLabel({ y: 2027, m: 2, d: 9 }, today)).toBe("seit gestern");
    expect(sinceLabel({ y: 2027, m: 2, d: 7 }, today)).toBe("seit 3 Tagen");
    expect(sinceLabel({ y: 2027, m: 2, d: 1 }, today)).toBe("seit 1.2.2027");
  });

  it("„seit“ in der ruhigen Startansicht: Datum statt Anzahl, Jahr nur wenn es ein anderes ist", () => {
    const today = { y: 2027, m: 2, d: 10 };
    expect(calmSinceLabel({ y: 2027, m: 2, d: 10 }, today)).toBe("seit heute");
    expect(calmSinceLabel({ y: 2027, m: 2, d: 9 }, today)).toBe("seit gestern");
    expect(calmSinceLabel({ y: 2027, m: 2, d: 7 }, today)).toBe("seit 7.2.");
    expect(calmSinceLabel({ y: 2026, m: 12, d: 30 }, today)).toBe("seit 30.12.2026");
  });

  it("Etikett in den Listen: knapp, Jahr nur wenn es ein anderes ist", () => {
    const today = { y: 2027, m: 2, d: 10 };
    expect(listLabel({ y: 2027, m: 3, d: 1 }, today)).toBe("ab 1.3.");
    expect(listLabel({ y: 2028, m: 3, d: 1 }, today)).toBe("ab 1.3.2028");
    expect(listLabel({ y: 2027, m: 2, d: 10 }, today)).toBe("wieder da seit 10.2.");
    expect(listLabel({ y: 2026, m: 12, d: 30 }, today)).toBe("wieder da seit 30.12.2026");
  });

  it("Text: einzeln mit Titel und Ort, mehrere gebündelt, ohne Inhalt neutral", () => {
    const a = { type: "NOTE" as const, id: "n1", title: "Kita-Anmeldung", href: "/projekte/f/notizen/n1", placeLabel: "Familie › Kind" };
    const b = { type: "BOOKMARK" as const, id: "b1", title: "Rezept Brei", href: "/projekte/f/links/b1", placeLabel: "Familie" };
    expect(composeResurfaceMessage([], true)).toBeNull();
    expect(composeResurfaceMessage([a], true)).toEqual({ title: "Wieder da: Kita-Anmeldung", body: "Notiz · Familie › Kind", url: a.href, tag: "db-wieder-n1" });
    expect(composeResurfaceMessage([a, b], true)).toEqual({ title: "Wieder da: 2 Einträge", body: "• Kita-Anmeldung\n• Rezept Brei", url: "/#wieder-da", tag: "db-wieder-da" });
    const f = { type: "FILE" as const, id: "f1", title: "Garantie.pdf", href: "/projekte/f/dateien/f1", placeLabel: "Familie" };
    expect(composeResurfaceMessage([f], true)).toEqual({ title: "Wieder da: Garantie.pdf", body: "Datei · Familie", url: f.href, tag: "db-wieder-f1" });
    const neutral = composeResurfaceMessage([a], false)!;
    expect(neutral.title).toBe("Digital Brain");
    expect(JSON.stringify(neutral)).not.toContain("Kita");
  });
});
