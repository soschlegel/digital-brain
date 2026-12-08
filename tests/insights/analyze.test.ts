import { describe, expect, it } from "vitest";

import {
  analyzeText,
  ANALYZE_MAX_CHARS,
  detectLanguage,
  findAmounts,
  findDocumentDates,
  findIbans,
  formatIban,
  isMeaningfulSentence,
  isValidIban,
  keywordsOf,
  leadSummary,
  parseAmount,
  readingMinutes,
  splitSentences,
} from "@/lib/insights/analyze";

const ARTICLE = `# Stadtwerke erhöhen die Preise

Cookies helfen uns bei der Bereitstellung unserer Dienste. Alle akzeptieren?

Die Stadtwerke Musterstadt erhöhen zum 1. März die Preise für Strom und Gas um durchschnittlich zwölf Prozent.
Grund seien die gestiegenen Beschaffungskosten am Großhandelsmarkt, teilte das Unternehmen am Montag mit.
Für einen typischen Haushalt bedeutet das rund 8,50 € mehr im Monat. Kunden können bis zum 28.02.2027 kündigen.

- Strompreis: 0,38 €/kWh
- Grundpreis: 12,90 EUR

Die Stadtwerke verweisen auf die Preisentwicklung bei Strom und Gas in ganz Deutschland.`;

describe("Sätze und Kurzauszug", () => {
  it("trennt Sätze, aber nicht an Abkürzungen und Ordnungszahlen", () => {
    expect(splitSentences("Das gilt z. B. für Herrn Dr. Meier. Am 1. Mai ist frei. Danke!")).toEqual(["Das gilt z. B. für Herrn Dr. Meier.", "Am 1. Mai ist frei.", "Danke!"]);
  });

  it("nimmt die ersten aussagekräftigen Sätze, ohne Überschrift, Listen und Cookie-Hinweis", () => {
    const s = leadSummary(ARTICLE, { title: "Stadtwerke erhöhen die Preise" });
    expect(s).toMatch(/^Die Stadtwerke Musterstadt erhöhen zum 1\. März die Preise/);
    expect(s).toContain("Beschaffungskosten");
    expect(s).not.toMatch(/Cookies|Strompreis|#/);
    expect(s!.length).toBeLessThanOrEqual(450);
  });

  it("verwirft Kopfzeilen, Adressen und Bruchstücke", () => {
    expect(isMeaningfulSentence("RECHNUNG NR. 2026-0815 VOM 03.12.2026 KUNDENNUMMER 4711 SEITE 1.")).toBe(false);
    expect(isMeaningfulSentence("Mehr unter https://example.org/info und bei uns im Laden.")).toBe(false);
    expect(isMeaningfulSentence("Kurz.")).toBe(false);
    expect(isMeaningfulSentence("Wir bedanken uns für Ihren Auftrag und berechnen die folgenden Leistungen.")).toBe(true);
  });

  it("fügt Zeilenumbrüche aus PDFs zusammen, auch mit Silbentrennung", () => {
    const pdf = "Die Verwaltung der Liegenschaft über-\nnimmt ab Januar die neue Hausverwaltung\naus dem Nachbarort im Auftrag der Eigentümer.";
    expect(leadSummary(pdf)).toBe("Die Verwaltung der Liegenschaft übernimmt ab Januar die neue Hausverwaltung aus dem Nachbarort im Auftrag der Eigentümer.");
  });

  it("ohne geeignete Sätze: kein Auszug", () => {
    expect(leadSummary("Rechnung\n4711\n12,00 €\nDanke")).toBeNull();
    expect(leadSummary("")).toBeNull();
  });
});

describe("Stichworte und Sprache", () => {
  it("nennt kennzeichnende Begriffe, keine Funktionswörter, ähnliche Formen zusammen", () => {
    const k = keywordsOf(ARTICLE, { title: "Stadtwerke erhöhen die Preise" });
    expect(k).toContain("Stadtwerke");
    expect(k.map((x) => x.toLowerCase())).toContain("preise");
    expect(k).toContain("Strom");
    expect(k.every((x) => !["die", "und", "der", "für"].includes(x.toLowerCase()))).toBe(true);
    expect(k.length).toBeLessThanOrEqual(6);
  });

  it("erkennt Deutsch und Englisch, sonst nichts", () => {
    expect(detectLanguage(ARTICLE)).toBe("de");
    expect(detectLanguage("The quick brown fox jumps over the lazy dog and then it is gone with the wind for all of us.")).toBe("en");
    expect(detectLanguage("4711 0815 12,00")).toBeNull();
  });

  it("Lesedauer: 200 Wörter je Minute, mindestens eine", () => {
    expect(readingMinutes(0)).toBe(0);
    expect(readingMinutes(50)).toBe(1);
    expect(readingMinutes(1000)).toBe(5);
  });
});

describe("Beträge", () => {
  it("findet Beträge in deutscher und englischer Schreibweise", () => {
    const a = findAmounts("Summe 1.234,56 € zzgl. EUR 19,00 und 12,- € sowie $1,250.00 und 5 CHF; Jahr 2026, Seite 3.");
    expect(a.map((x) => [x.currency, x.value])).toEqual([
      ["EUR", 1234.56],
      ["EUR", 19],
      ["EUR", 12],
      ["USD", 1250],
      ["CHF", 5],
    ]);
  });

  it("liest Zahlen", () => {
    expect(parseAmount("1.234,56")).toBe(1234.56);
    expect(parseAmount("1,234.56")).toBe(1234.56);
    expect(parseAmount("12,50")).toBe(12.5);
    expect(parseAmount("1,250")).toBe(1250);
    expect(parseAmount("1.000")).toBe(1000);
  });

  it("gleiche Beträge nur einmal, keine Zahlen ohne Währung", () => {
    expect(findAmounts("8,50 € und nochmal 8,50 EUR")).toHaveLength(1);
    expect(findAmounts("Artikel 12345 und 12,50 Stück")).toEqual([]);
  });
});

describe("IBAN", () => {
  // Beispiel-IBANs aus öffentlichen Dokumentationen (Prüfziffer gültig).
  const DE = "DE89370400440532013000";
  const AT = "AT611904300234573201";

  it("prüft Länge und Prüfziffer", () => {
    expect(isValidIban(DE)).toBe(true);
    expect(isValidIban(AT)).toBe(true);
    expect(isValidIban("DE89370400440532013001")).toBe(false);
    expect(isValidIban("DE8937040044053201300")).toBe(false);
  });

  it("findet IBANs mit und ohne Leerzeichen, ignoriert falsche", () => {
    const text = `Bitte überweisen auf DE89 3704 0044 0532 0130 00 bis Monatsende.\nOder ${AT}. Falsch: DE89 3704 0044 0532 0130 01.`;
    expect(findIbans(text)).toEqual([DE, AT]);
    expect(formatIban(DE)).toBe("DE89 3704 0044 0532 0130 00");
  });
});

describe("Termine", () => {
  const reference = new Date("2026-11-20T10:00:00Z");

  it("nimmt nur ausdrückliche Daten, mit Titel aus der Zeile", () => {
    const d = findDocumentDates("Die Eigentümerversammlung findet am 12.01.2027 um 18 Uhr statt.\nBitte morgen anrufen.\nZahlbar bis 15. Dezember.", { reference, fallbackTitle: "Einladung.pdf" });
    expect(d.map((x) => [x.date, x.startTime, x.deadline])).toEqual([
      ["2027-01-12", "18:00", false],
      ["2026-12-15", null, true],
    ]);
    expect(d[0].title).toMatch(/Eigentümerversammlung/);
    expect(d[0].key).toMatch(/^text:[0-9a-f]{16}$/);
  });

  it("Schlüssel ist stabil", () => {
    const a = findDocumentDates("Termin am 12.01.2027", { reference, fallbackTitle: "x" });
    const b = findDocumentDates("Termin am 12.01.2027", { reference, fallbackTitle: "x" });
    expect(a[0].key).toBe(b[0].key);
  });
});

describe("Gesamtauswertung", () => {
  it("liefert alles in einem Aufruf", () => {
    const r = analyzeText(`${ARTICLE}\nKonto: DE89 3704 0044 0532 0130 00`, { title: "Stadtwerke", reference: new Date("2026-11-20T10:00:00Z"), fallbackTitle: "Artikel" });
    expect(r.summary).toBeTruthy();
    expect(r.language).toBe("de");
    expect(r.amounts.length).toBeGreaterThanOrEqual(2);
    expect(r.ibans).toEqual(["DE89370400440532013000"]);
    expect(r.dates.some((d) => d.date === "2027-02-28")).toBe(true);
    expect(r.readingMinutes).toBe(1);
  });

  it("bleibt bei sehr langem Text schnell (nur der Anfang wird ausgewertet)", () => {
    const line = "Die Verwaltung prüft den Antrag und meldet sich mit einer Entscheidung zum Vorhaben. ";
    const long = line.repeat(Math.ceil((ANALYZE_MAX_CHARS * 10) / line.length));
    const t0 = performance.now();
    const r = analyzeText(long, { reference: new Date(), fallbackTitle: "lang" });
    const ms = performance.now() - t0;
    expect(r.summary).toBeTruthy();
    expect(r.words).toBeGreaterThan(100_000);
    expect(ms).toBeLessThan(1500);
  });
});
