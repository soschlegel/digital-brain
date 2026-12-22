import { describe, expect, it } from "vitest";

import { cleanTitle, findDates, findFirstDate, maskCode } from "@/lib/dates/parse";
import { addMonths, formatDateShort, isoWeekday, zonedDate, zonedParts, zonedToUtc, zoneOffsetMinutes } from "@/lib/dates/zone";

/** Bezug: Mittwoch, 25.11.2026, 10:00 Uhr in Berlin. */
const WED = new Date("2026-11-25T09:00:00Z");

type Expect = string | null | { at: string; deadline?: boolean; title?: string; approximate?: boolean };

/** „YYYY-MM-DD“ (ganztägig), „YYYY-MM-DD HH:MM“ oder „YYYY-MM-DD HH:MM-HH:MM“. */
function describeHit(text: string, ref: Date): string | null {
  const h = findFirstDate(text, { reference: ref });
  if (!h) return null;
  return `${h.date}${h.startTime ? ` ${h.startTime}` : ""}${h.endTime ? `-${h.endTime}` : ""}`;
}

const CASES: Array<[string, Expect, Date?]> = [
  // relative Tage
  ["Morgen Besuch Eltern", { at: "2026-11-26", title: "Besuch Eltern" }],
  ["morgen", "2026-11-26"],
  ["heute Zahnarzt", "2026-11-25"],
  ["Heute", "2026-11-25"],
  ["übermorgen Kino", "2026-11-27"],
  ["uebermorgen Kino", "2026-11-27"],
  ["heute Morgen Bäcker", { at: "2026-11-25", approximate: true, title: "Bäcker" }],
  ["morgen früh Bahnhof", { at: "2026-11-26", title: "Bahnhof" }],
  ["morgen Abend Essen", { at: "2026-11-26", title: "Essen" }],
  // keine Treffer: Nomen, Adverbien, Komposita, Vergangenheit
  ["Guten Morgen zusammen", null],
  ["Ich gehe morgens laufen", null],
  ["Morgenstund hat Gold im Mund", null],
  ["am Morgen Kaffee", null],
  ["Am nächsten Morgen", null],
  ["Der Morgen-Termin", null],
  ["Gestern war Besuch", null],
  ["Heute war ein schöner Tag", null],
  ["Am Montag waren wir im Zoo", null],
  // Wochentage
  ["Freitag Elternabend", "2026-11-27"],
  ["am Montag Arzt", { at: "2026-11-30", title: "Arzt" }],
  ["nächsten Montag Termin", "2026-11-30"],
  ["kommenden Mittwoch", "2026-12-02"],
  ["Mittwoch", "2026-12-02"],
  ["diesen Mittwoch", "2026-11-25"],
  ["diesen Freitag", "2026-11-27"],
  ["übernächsten Montag", "2026-12-07"],
  ["Sonntag Brunch", "2026-11-29"],
  ["Sonnabend Markt", "2026-11-28"],
  ["Freitagabend Party", { at: "2026-11-27", approximate: true }],
  ["letzten Montag beim Arzt", null],
  ["seit Montag krank", null],
  ["montags Sport", null],
  ["Montag-Meeting vorbereiten", null],
  // ausdrückliche Daten
  ["am 12.3. Steuer", { at: "2027-03-12", title: "Steuer" }],
  ["am 12.12. Weihnachtsfeier", "2026-12-12"],
  ["12.03.2027 Vertrag", "2027-03-12"],
  ["Termin 12.3.27", "2027-03-12"],
  ["1.12. Abgabe", "2026-12-01"],
  // gestern ohne Jahr: kürzlich vergangen, nicht in einem Jahr (Wunsch „Vergangenes nicht ins nächste Jahr“)
  ["24.11. vorbei", null],
  ["am 1.9. Gespräch", null],
  ["am 25.8. Treffen", "2027-08-25"],
  ["12.03.2020 alt", null],
  ["31.2. gibt es nicht", null],
  ["29.2. Schalttag", "2028-02-29"],
  ["12.3 ohne Punkt", null],
  ["12. März Geburtstag", { at: "2027-03-12", title: "Geburtstag" }],
  ["3. Dezember Feier", "2026-12-03"],
  ["3 Dez Feier", "2026-12-03"],
  ["12. Okt. 2027 Reise", { at: "2027-10-12", title: "Reise" }],
  ["am 1. Januar Neujahr", "2027-01-01"],
  ["2027-03-12 Deadline", "2027-03-12"],
  ["Freitag, 27.11. Party", { at: "2026-11-27", title: "Party" }],
  ["Freitag, den 27.11. Party", "2026-11-27"],
  ["Fr., 27.11. Party", "2026-11-27"],
  ["Freitag, 28.11. Party", null],
  ["12.3. 15 Uhr Steuerberater", "2027-03-12 15:00"],
  // Zahlen ohne Datumsbezug
  ["Version 1.2.3", null],
  ["Version 1.2.30", null],
  ["v1.2.3 veröffentlicht", null],
  ["Preis 12.30 Euro", null],
  ["Seite 12", null],
  ["3:1 gewonnen", null],
  ["IP 10.0.0.1", null],
  // relative Zeiträume
  ["in 3 Tagen", "2026-11-28"],
  ["in einer Woche", "2026-12-02"],
  ["in 2 Wochen", "2026-12-09"],
  ["in einem Monat", "2026-12-25"],
  ["in zwei Monaten", "2027-01-25"],
  ["vor 3 Tagen", null],
  ["nächste Woche Urlaub planen", { at: "2026-11-30", approximate: true, title: "Urlaub planen" }],
  ["in der nächsten Woche", "2026-11-30"],
  ["übernächste Woche", "2026-12-07"],
  ["Ende des Monats Miete", { at: "2026-11-30", title: "Miete" }],
  ["zum Monatsende", "2026-11-30"],
  ["Ende nächsten Monats", "2026-12-31"],
  // Uhrzeiten
  ["morgen um 15 Uhr Zahnarzt", { at: "2026-11-26", title: "Zahnarzt" }],
  ["morgen um 15 Uhr Zahnarzt", "2026-11-26 15:00"],
  ["morgen 15:30 Friseur", "2026-11-26 15:30"],
  ["Freitag um 9 Uhr", "2026-11-27 09:00"],
  ["Freitag 9.15 Uhr", "2026-11-27 09:15"],
  ["Freitag um 15 Uhr 30", "2026-11-27 15:30"],
  ["Freitag um 3 Uhr", "2026-11-27"],
  ["Freitag um 3 Uhr nachmittags", "2026-11-27 15:00"],
  ["Freitag 8 Uhr abends", "2026-11-27 20:00"],
  ["morgen halb 4", "2026-11-26"],
  ["morgen halb 4 nachmittags", "2026-11-26 15:30"],
  ["morgen Abend halb acht", "2026-11-26 19:30"],
  ["um 10 Uhr am Freitag", "2026-11-27 10:00"],
  ["Termin am 12.3. um 10 Uhr", "2027-03-12 10:00"],
  // Zeiträume
  ["Samstag von 14 bis 16 Uhr Kindergeburtstag", { at: "2026-11-28", title: "Kindergeburtstag" }],
  ["Samstag von 14 bis 16 Uhr Kindergeburtstag", "2026-11-28 14:00-16:00"],
  ["Samstag 14-16 Uhr", "2026-11-28 14:00-16:00"],
  ["Samstag 14:00–16:30", "2026-11-28 14:00-16:30"],
  ["Samstag zwischen 14 und 16 Uhr", "2026-11-28 14:00-16:00"],
  // Uhrzeit ohne Tag: nur heute (Bezugstag) und nur, wenn noch bevorstehend
  ["15 Uhr Telefonat", "2026-11-25 15:00"],
  ["um 15:30 Call", "2026-11-25 15:30"],
  ["Besprechung 10.30 Uhr", "2026-11-25 10:30"],
  ["8 Uhr Telefonat", null],
  ["halb 4 nachmittags", "2026-11-25 15:30"],
  // Fristen
  ["bis Freitag Bericht abgeben", { at: "2026-11-27", deadline: true, title: "Bericht abgeben" }],
  ["spätestens Montag", { at: "2026-11-30", deadline: true }],
  ["bis zum 3.12.", { at: "2026-12-03", deadline: true }],
  ["Bericht bis morgen", { at: "2026-11-26", deadline: true, title: "Bericht" }],
  ["ab Montag Diät", { at: "2026-11-30", deadline: false, title: "Diät" }],
  ["bis 16 Uhr anrufen", { at: "2026-11-25", deadline: true, title: "anrufen" }],
  // Markdown
  ["- [ ] Milch kaufen bis Freitag", { at: "2026-11-27", deadline: true, title: "Milch kaufen" }],
  ["## Morgen Ausflug", { at: "2026-11-26", title: "Ausflug" }],
  ["> **Morgen** Elternabend", { at: "2026-11-26", title: "Elternabend" }],
  ["Siehe `morgen` im Code", null],
  ["```\nmorgen Deploy\n```", null],
  // Jahreswechsel (Bezug: Do, 31.12.2026, 22 Uhr)
  ["morgen Neujahrsbrunch", "2027-01-01", new Date("2026-12-31T21:00:00Z")],
  ["am 2.1. Arzt", "2027-01-02", new Date("2026-12-31T21:00:00Z")],
  ["Montag", "2027-01-04", new Date("2026-12-31T21:00:00Z")],
  ["in 2 Tagen", "2027-01-02", new Date("2026-12-31T21:00:00Z")],
  ["Ende des Monats", "2026-12-31", new Date("2026-12-31T21:00:00Z")],
  ["nächste Woche", "2027-01-04", new Date("2026-12-31T21:00:00Z")],
  ["am 31.12. Silvester", "2026-12-31", new Date("2026-12-31T21:00:00Z")],
  // Schaltjahr
  ["morgen", "2028-02-29", new Date("2028-02-28T11:00:00Z")],
  ["29.2.", "2028-02-29", new Date("2028-02-28T11:00:00Z")],
  ["in einem Monat", "2028-02-29", new Date("2028-01-31T11:00:00Z")],
  ["in einem Monat", "2027-02-28", new Date("2027-01-31T11:00:00Z")],
  // kurz vor/nach Mitternacht (UTC-Datum ≠ Berliner Datum)
  ["morgen", "2026-11-26", new Date("2026-11-25T22:59:00Z")],
  ["morgen", "2026-11-27", new Date("2026-11-25T23:30:00Z")],
  ["heute", "2026-11-26", new Date("2026-11-25T23:30:00Z")],
  ["morgen", "2026-07-02", new Date("2026-06-30T22:30:00Z")],
  // Zeitumstellung
  ["morgen 10 Uhr", "2026-03-29 10:00", new Date("2026-03-28T22:30:00Z")],
  ["heute 15 Uhr", "2026-10-25 15:00", new Date("2026-10-25T00:30:00Z")],
  ["morgen", "2026-10-26", new Date("2026-10-25T22:30:00Z")],
];

describe("Zeit-Erkennung: Tabelle", () => {
  it(`enthält genug Fälle (${CASES.length})`, () => {
    expect(CASES.length).toBeGreaterThanOrEqual(80);
  });
  for (const [text, expected, ref] of CASES) {
    const label = `${JSON.stringify(text)}${ref ? ` @ ${ref.toISOString()}` : ""}`;
    it(label, () => {
      const r = ref ?? WED;
      if (expected === null || typeof expected === "string") {
        expect(describeHit(text, r)).toBe(expected);
        return;
      }
      const h = findFirstDate(text, { reference: r });
      expect(h, label).not.toBeNull();
      expect(h!.date).toBe(expected.at);
      if (expected.deadline !== undefined) expect(h!.deadline).toBe(expected.deadline);
      if (expected.title !== undefined) expect(h!.title).toBe(expected.title);
      if (expected.approximate !== undefined) expect(h!.approximate).toBe(expected.approximate);
    });
  }
});

describe("Zeit-Erkennung: Vergangenes ohne Jahr rollt nicht ins nächste Jahr", () => {
  /** Mitte Dezember 2026, wie in den gemeldeten Notizen. */
  const DEC18 = new Date("2026-12-18T10:00:00Z");
  const DEC22 = new Date("2026-12-22T10:00:00Z");
  const first = (text: string, ref: Date) => findFirstDate(text, { reference: ref })?.date ?? null;

  it("„geklärt (16.12.)“ in der Projekt-Übersicht → kein Termin", () => {
    expect(first("- Lieferant geklärt (16.12.)", DEC18)).toBeNull();
    expect(findDates("## Projekt-Übersicht\n\n- Lieferant geklärt (16.12.)\n- Angebot liegt vor", { reference: DEC18 })).toEqual([]);
    // Auch ohne das Signalwort: zwei Tage zurück ist vergangen.
    expect(first("Lieferant (16.12.)", DEC18)).toBeNull();
  });

  it("„Stand vom 2.12.“ in Erkenntnisse → kein Termin", () => {
    expect(first("Stand vom 2.12.", DEC22)).toBeNull();
    expect(first("Stand: 2.12.", DEC22)).toBeNull();
    expect(findDates("# Erkenntnisse\n\nStand vom 2.12.\n\nWir wissen jetzt mehr.", { reference: DEC22 })).toEqual([]);
  });

  it("Vergangenheits-Signale direkt davor; als Frist bleibt es erkannt", () => {
    expect(first("erledigt am 3.1.", new Date("2026-11-25T10:00:00Z"))).toBeNull();
    expect(first("abgeschlossen Freitag", WED)).toBeNull();
    expect(first("erledigt bis Freitag", WED)).toBe("2026-11-27");
    expect(first("seit 1.12. krank", DEC22)).toBeNull();
    expect(first("war am 20.12. beim Arzt", DEC22)).toBeNull();
  });

  it("„am 12.3.“ in einer Aufgabe meint weiter den nächsten 12. März", () => {
    expect(first("- [ ] Steuer abgeben am 12.3.", DEC22)).toBe("2027-03-12");
    expect(first("Steuer am 12. März", DEC22)).toBe("2027-03-12");
  });

  it("Jahreswechsel: Notiz vom 28.12. mit „am 3.1.“ → nächstes Jahr", () => {
    expect(first("am 3.1. Zahnarzt", new Date("2026-12-28T10:00:00Z"))).toBe("2027-01-03");
  });

  it("Jahreswechsel: Notiz vom 3.1. mit „Stand vom 28.12.“ → kein Termin", () => {
    expect(first("Stand vom 28.12.", new Date("2027-01-03T10:00:00Z"))).toBeNull();
    expect(first("28.12. Weihnachtsbesuch", new Date("2027-01-03T10:00:00Z"))).toBeNull();
  });

  it("gestern ohne Jahr ist auch in einer Aufgabenzeile keine Fälligkeit in einem Jahr", () => {
    expect(first("- [ ] Rechnung vom 21.12. bezahlen", DEC22)).toBeNull();
  });

  it("die Grenze liegt bei 90 Tagen vor dem Bezugstag", () => {
    // 22.12. − 90 Tage = 23.9.
    expect(first("am 23.9.", DEC22)).toBeNull();
    expect(first("am 22.9.", DEC22)).toBe("2027-09-22");
  });

  it("mit Jahr bleibt es wie bisher: ausdrücklich vergangen → nichts", () => {
    expect(first("16.12.2026", DEC18)).toBeNull();
    expect(first("16.12.2027", DEC18)).toBe("2027-12-16");
  });
});

describe("Zeit-Erkennung: mehrere Treffer, Positionen", () => {
  it("findet mehrere Angaben in mehreren Zeilen mit Position", () => {
    const text = "# Woche\n\nMorgen Besuch Eltern\nFreitag 18 Uhr Kino\nnichts hier";
    const hits = findDates(text, { reference: WED });
    expect(hits.map((h) => [h.date, h.startTime ?? null, h.title])).toEqual([
      ["2026-11-26", null, "Besuch Eltern"],
      ["2026-11-27", "18:00", "Kino"],
    ]);
    expect(text.slice(hits[0].start, hits[0].end)).toBe("Morgen");
    expect(hits[1].text).toBe("Freitag 18 Uhr");
  });

  it("begrenzt die Zahl der Treffer", () => {
    const text = Array.from({ length: 30 }, (_, i) => `${i + 1}.12. Termin`).join("\n");
    expect(findDates(text, { reference: WED, max: 5 })).toHaveLength(5);
  });

  it("Code wird maskiert, Positionen bleiben erhalten", () => {
    const src = "a `morgen` b\n```\nheute\n```\nc";
    const m = maskCode(src);
    expect(m.length).toBe(src.length);
    expect(m).not.toContain("morgen");
    expect(m).not.toContain("heute");
    expect(m.endsWith("c")).toBe(true);
  });

  it("Titel ohne Füllwörter und Listenzeichen", () => {
    expect(cleanTitle("- [ ] am Freitag: Steuer machen", [{ start: 6, end: 16 }])).toBe("Steuer machen");
  });
});

describe("Zeitzone Europe/Berlin", () => {
  it("Wanduhr → UTC im Winter und im Sommer", () => {
    expect(zonedToUtc({ y: 2026, m: 1, d: 15 }, { h: 12, min: 0 }).toISOString()).toBe("2026-01-15T11:00:00.000Z");
    expect(zonedToUtc({ y: 2026, m: 7, d: 1 }, { h: 12, min: 0 }).toISOString()).toBe("2026-07-01T10:00:00.000Z");
  });

  it("Lücke bei der Umstellung auf Sommerzeit: 02:30 → 03:30", () => {
    const at = zonedToUtc({ y: 2026, m: 3, d: 29 }, { h: 2, min: 30 });
    expect(at.toISOString()).toBe("2026-03-29T01:30:00.000Z");
    expect(zonedParts(at).h).toBe(3);
  });

  it("doppelte Stunde bei der Umstellung auf Winterzeit: erstes Vorkommen", () => {
    expect(zonedToUtc({ y: 2026, m: 10, d: 25 }, { h: 2, min: 30 }).toISOString()).toBe("2026-10-25T00:30:00.000Z");
    expect(zonedToUtc({ y: 2026, m: 10, d: 25 }, { h: 3, min: 30 }).toISOString()).toBe("2026-10-25T02:30:00.000Z");
  });

  it("Versatz und Tag", () => {
    expect(zoneOffsetMinutes(new Date("2026-01-01T00:00:00Z"))).toBe(60);
    expect(zoneOffsetMinutes(new Date("2026-08-01T00:00:00Z"))).toBe(120);
    expect(zonedDate(new Date("2026-11-25T23:30:00Z"))).toEqual({ y: 2026, m: 11, d: 26 });
  });

  it("Kalenderrechnen", () => {
    expect(isoWeekday({ y: 2026, m: 11, d: 29 })).toBe(7);
    expect(addMonths({ y: 2026, m: 1, d: 31 }, 1)).toEqual({ y: 2026, m: 2, d: 28 });
    expect(addMonths({ y: 2026, m: 11, d: 30 }, 3)).toEqual({ y: 2027, m: 2, d: 28 });
    expect(formatDateShort({ y: 2026, m: 11, d: 30 }, 2026)).toBe("Mo, 30.11.");
    expect(formatDateShort({ y: 2027, m: 1, d: 2 }, 2026)).toBe("Sa, 2.1.2027");
  });
});
