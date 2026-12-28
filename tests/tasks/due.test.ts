import { describe, expect, it } from "vitest";

import { dueCore, dueToken, markSuggestedDue, readTaskDates, withDue } from "@/lib/tasks/due";
import { isMemberName } from "@/lib/tasks/parse";

/** Montag, 28.12.2026, 11 Uhr in Berlin. */
const REF = new Date("2026-12-28T10:00:00Z");
const members = [
  { id: "1", name: "Anna Muster", email: "anna@example.org" },
  { id: "2", name: "Sonntag", email: "s.sonntag@example.org" },
  { id: "3", name: "August Eins", email: "a1@example.org" },
  { id: "4", name: "August Zwei", email: "a2@example.org" },
];
const isMember = (name: string) => isMemberName(name, members);
const read = (text: string, reference = REF) => readTaskDates(text, { reference, isMember });
/** Kurzform: [Fälligkeit, Vorschlag] als „Tag[ Zeit] «Textstelle»“. */
const short = (text: string, reference = REF) => {
  const r = read(text, reference);
  const s = (h: typeof r.due) => (h ? `${h.date}${h.startTime ? ` ${h.startTime}` : ""} «${h.text}»` : null);
  return [s(r.due), s(r.suggestion)];
};

describe("Fälligkeit nur aus @Datum", () => {
  it.each([
    ["Milch @morgen", "2026-12-29 «@morgen»"],
    ["@morgen Milch", "2026-12-29 «@morgen»"],
    ["Besuch @übermorgen um 15 Uhr bei Oma", "2026-12-30 15:00 «@übermorgen um 15 Uhr»"],
    ["Milch @31.12. kaufen", "2026-12-31 «@31.12.»"],
    ["Milch @31.12", "2026-12-31 «@31.12»"],
    ["Zahlen (@15.1.2027)", "2027-01-15 «@15.1.2027»"],
    ["Zahlen @2027-01-15", "2027-01-15 «@2027-01-15»"],
    ["Zahlen @15. Januar", "2027-01-15 «@15. Januar»"],
    ["Zahlen @nächsten Freitag", "2027-01-01 «@nächsten Freitag»"],
    ["Zahlen @in 3 Tagen", "2026-12-31 «@in 3 Tagen»"],
    ["Zahlen @Ende des Monats", "2026-12-31 «@Ende des Monats»"],
    ["Zahlen bis @Freitag", "2027-01-01 «@Freitag»"],
    ["Zahlen @bis Freitag", "2027-01-01 «@bis Freitag»"],
    ["Zahlen @31.12.2026 14:30", "2026-12-31 14:30 «@31.12.2026 14:30»"],
    ["Zahlen @31.12.2026 03:30", "2026-12-31 03:30 «@31.12.2026 03:30»"],
    ["Zahlen @heute 15 Uhr", "2026-12-28 15:00 «@heute 15 Uhr»"],
    // Bloßer Monat: sein Erster, im laufenden Monat dessen letzter Tag.
    ["Zahlen @Mai", "2027-05-01 «@Mai»"],
    ["Zahlen @Mai 2028", "2028-05-01 «@Mai 2028»"],
    ["Zahlen @Dezember", "2026-12-31 «@Dezember»"],
  ])("%s", (text, due) => expect(short(text)).toEqual([due, null]));

  it("ausdrücklich markiert darf auch vorbei sein (überfällig statt nichts)", () => {
    expect(short("Zahlen @27.12.")[0]).toBe("2026-12-27 «@27.12.»");
    expect(short("Zahlen @1.3.2026")[0]).toBe("2026-03-01 «@1.3.2026»");
    expect(short("War schon da @morgen")[0]).toBe("2026-12-29 «@morgen»");
    // Unmarkiert bleibt es bei der vorsichtigen Regel.
    expect(short("Rechnung vom 27.12.")).toEqual([null, null]);
  });

  it("nur die markierte Stelle zählt, bei mehreren die erste", () => {
    expect(short("Angebot vom 3.1. prüfen @5.1. oder @7.1.")).toEqual(["2027-01-05 «@5.1.»", null]);
    expect(read("Angebot vom 3.1. prüfen @5.1. oder @7.1.").mentions).toEqual([]);
  });

  it("unmarkiert: Vorschlag, keine Fälligkeit", () => {
    expect(short("Geschenk bis Freitag kaufen")).toEqual([null, "2027-01-01 «bis Freitag»"]);
    expect(short("Release 3.1. ausrollen")).toEqual([null, "2027-01-03 «3.1.»"]);
    expect(short("Milch kaufen")).toEqual([null, null]);
  });

  it("@ in E-Mail-Adressen und Code markiert nichts", () => {
    expect(short("Mail an info@morgen.example")[0]).toBeNull();
    expect(short("Mail an x+1@27.12.de")[0]).toBeNull();
    expect(short("Doku zu `@morgen` schreiben")).toEqual([null, null]);
    expect(short("Doku zu `@morgen` schreiben @31.12.")[0]).toBe("2026-12-31 «@31.12.»");
    expect(short("Milch @ morgen")).toEqual([null, "2026-12-29 «morgen»"]);
  });

  it("Mitglied gewinnt gegen das Datum, auch mehrdeutig; Ziffern sind nie ein Name", () => {
    expect(short("Putzen @Sonntag")).toEqual([null, null]);
    expect(read("Putzen @Sonntag").mentions).toEqual(["Sonntag"]);
    expect(short("Putzen @August")).toEqual([null, null]);
    expect(short("Putzen @Sonntag am Dienstag")).toEqual([null, "2026-12-29 «am Dienstag»"]);
    expect(short("Putzen @Sonntag @Dienstag")).toEqual(["2026-12-29 «@Dienstag»", null]);
    // Ohne ein solches Mitglied ist es ein Datum.
    const free = readTaskDates("Putzen @Sonntag", { reference: REF });
    expect([free.due?.date, free.mentions]).toEqual(["2027-01-03", []]);
    expect(readTaskDates("Putzen @3.1.", { reference: REF, isMember: () => true }).due?.date).toBe("2027-01-03");
  });

  it("Namen bleiben Namen; ungültige Zahlen werden keine", () => {
    expect(read("Geschenk @Anna @morgen und @Unbekannt")).toMatchObject({ mentions: ["Anna", "Unbekannt"], due: { date: "2026-12-29" } });
    expect(short("Frage an @morgen.muster")).toEqual([null, null]);
    expect(read("Frage an @morgen.muster").mentions).toEqual(["morgen.muster"]);
    expect(read("Zahlen @31.2.")).toEqual({ due: null, suggestion: null, mentions: [] });
    // „@Jan“ ist eher eine Person als der Januar.
    expect(readTaskDates("Frag @Jan", { reference: REF })).toMatchObject({ due: null, mentions: ["Jan"] });
  });

  it("Titel und Frist für den Kalender", () => {
    expect(read("**Steuer** bis @Freitag abgeben").due).toMatchObject({ title: "Steuer abgeben", deadline: true });
    expect(read("Besuch @morgen").due).toMatchObject({ title: "Besuch", deadline: false });
    expect(read("Besuch @Anna morgen").suggestion).toMatchObject({ title: "Besuch @Anna" });
  });
});

describe("Vorschlag übernehmen", () => {
  const mark = (text: string, reference = REF) => markSuggestedDue(text, { reference, isMember });
  it.each([
    ["Milch morgen kaufen", "Milch @morgen kaufen"],
    ["Geschenk bis Freitag @Anna", "Geschenk bis @Freitag @Anna"],
    ["Steuer (bis zum 31.12.) abgeben", "Steuer (bis zum @31.12.) abgeben"],
    ["Termin am 12.3. um 15 Uhr", "Termin am @12.3. um 15 Uhr"],
    ["Termin um 15 Uhr am Freitag", "Termin um @15 Uhr am Freitag"],
    ["Anruf von 14 bis 16 Uhr morgen", "Anruf @von 14 bis 16 Uhr morgen"],
    ["`morgen` testen übermorgen", "`morgen` testen @übermorgen"],
  ])("%s", (text, want) => {
    const next = mark(text)!;
    expect(next).toBe(want);
    const [s, due] = [read(text).suggestion!, read(next).due!];
    expect([due.date, due.startTime]).toEqual([s.date, s.startTime]);
  });
  it("heißt ein Mitglied wie der Tag, steht das ausdrückliche Datum da", () => {
    expect(mark("Putzen bis Sonntag")).toBe("Putzen bis @03.01.2027");
  });
  it("nichts vorzuschlagen", () => {
    expect(mark("Milch")).toBeNull();
    expect(mark("Milch @morgen")).toBeNull();
  });
  it("Kern der Textstelle bleibt beim Markieren gleich", () => {
    for (const t of ["bis Freitag", "@Freitag", "@bis Freitag", "Freitag"]) expect(dueCore(t)).toBe("Freitag");
    expect(dueCore(null)).toBeNull();
  });
});

describe("Fälligkeit vorgeben (MCP, KI)", () => {
  const w = (text: string, date: string, time?: string) => withDue(text, { date, time }, { reference: REF, isMember });
  it("hängt an, markiert vorhandenes Datum, lehnt Widerspruch ab", () => {
    expect(w("Geschenk", "2027-01-01")).toBe("Geschenk bis @01.01.2027");
    expect(w("Geschenk", "2027-01-01", "09:15")).toBe("Geschenk bis @01.01.2027 09:15");
    expect(w("Geschenk bis Freitag", "2027-01-01")).toBe("Geschenk bis @Freitag");
    expect(w("Geschenk bis Freitag", "2027-01-05")).toBe("Geschenk bis Freitag bis @05.01.2027");
    expect(w("Geschenk @Freitag", "2027-01-01")).toBe("Geschenk @Freitag");
    expect(w("Geschenk @Freitag", "2027-01-05")).toBeNull();
    // Vergangenes ist erlaubt und wird überfällig.
    expect(read(w("Geschenk", "2026-12-01", "03:30")!).due).toMatchObject({ date: "2026-12-01", startTime: "03:30" });
    expect(dueToken("2027-03-05")).toBe("@05.03.2027");
  });
});
