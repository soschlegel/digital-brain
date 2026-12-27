/**
 * Wächter für `RULES_VERSION`: Das Ergebnis fester Beispieltexte ist je
 * Regelstand in `rules-version/<Stand>.json` festgehalten. Ändert sich die
 * Auswertung — auch durch lib/dates —, ohne dass der Stand steigt, bliebe
 * der gespeicherte Bestand (Dateien, Links) auf den alten Ergebnissen
 * stehen; genau das ist am 22.12.2026 passiert (Issue #123).
 *
 * Schlägt der Vergleich an und ist die Änderung gewollt:
 *   1. `RULES_VERSION` in lib/insights/analyze.ts um 1 erhöhen.
 *   2. Diesen Test zweimal laufen lassen: Der erste Lauf legt die Datei des
 *      neuen Standes an und scheitert, der zweite ist grün. Datei prüfen und
 *      einchecken.
 * Vorhandene Dateien und Beispieltexte nie ändern; neue Texte nur zusammen
 * mit einem neuen Stand ergänzen. (Bewusst kein Vitest-Snapshot: `-u` würde
 * den alten Stand still überschreiben.)
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { analyzeText, RULES_VERSION, type TextAnalysis } from "@/lib/insights/analyze";

const DIR = path.join(__dirname, "rules-version");
const fileOf = (version: number) => path.join(DIR, `${version}.json`);
const load = (version: number) => JSON.parse(readFileSync(fileOf(version), "utf8")) as Record<string, TextAnalysis>;

const SAMPLES: Record<string, { title: string; reference: string; text: string }> = {
  protokoll: {
    title: "Protokoll.pdf",
    reference: "2026-12-18T10:00:00Z",
    text: `# Protokoll der Eigentümerversammlung

Die Eigentümer haben die Sanierung des Daches mit großer Mehrheit beschlossen.
Die Verwaltung holt für die Sanierung drei Angebote ein und berichtet darüber.

Stand vom 2.12.
- Lieferant geklärt (16.12.)
- Angebot vom 1. Oktober liegt vor
- Abnahme erledigt am 12.01.2027
- Unterlagen erledigt bis 20.01.2027
Nächste Versammlung am 12.3. um 18 Uhr
Begehung Freitag, 15.01.2027 von 14 bis 16 Uhr
Zahlbar bis 15. Januar
Vorauszahlung am 24.12.
Vertrag vom 12.03.2020
Morgen anrufen, Version 1.2.30`,
  },
  rechnung: {
    title: "Rechnung",
    reference: "2027-01-03T10:00:00Z",
    text: `Wir bedanken uns für Ihren Auftrag und berechnen die folgenden Leistungen.
Leistung am 28.12.
Summe 1.234,56 € zzgl. EUR 19,00
Zahlbar bis 2027-01-31 auf DE89 3704 0044 0532 0130 00.
Wartung am 1.9. und am 5. Februar`,
  },
  article: {
    title: "Heating prices",
    reference: "2026-11-30T08:00:00Z",
    text: `The city council has approved the new heating prices for all of the households in the region.
The prices for heating will rise by $12.50 for each of the households, and the council expects complaints.
Published 2026-11-30, next meeting 2027-02-10.`,
  },
};

function analyzeAll(): Record<string, TextAnalysis> {
  return Object.fromEntries(Object.entries(SAMPLES).map(([k, s]) => [k, analyzeText(s.text, { title: s.title, reference: new Date(s.reference), fallbackTitle: s.title })]));
}

describe("Regelstand der Erstauswertung", () => {
  it("gleiches Ergebnis wie für diesen Regelstand festgehalten", () => {
    const now = analyzeAll();
    if (!existsSync(fileOf(RULES_VERSION))) {
      if (!process.env.CI) writeFileSync(fileOf(RULES_VERSION), `${JSON.stringify(now, null, 2)}\n`);
      throw new Error(`Ergebnis für Regelstand ${RULES_VERSION} fehlte. Lokal ist tests/insights/rules-version/${RULES_VERSION}.json jetzt angelegt: prüfen, einchecken, Test erneut starten.`);
    }
    expect(now, `Die Auswertung liefert für denselben Text etwas anderes als bisher unter Regelstand ${RULES_VERSION}. Gewollt? Dann RULES_VERSION in lib/insights/analyze.ts erhöhen (Ablauf: Kopf dieser Datei), nicht die JSON-Datei ändern.`).toEqual(load(RULES_VERSION));
  });

  it("jeder Stand unterscheidet sich vom vorigen", () => {
    for (let v = 2; v <= RULES_VERSION; v++) expect(load(v), `Stand ${v} gegen ${v - 1}`).not.toEqual(load(v - 1));
  });

  it("Stand 1 → 2: nur vergangene Daten fallen weg, die übrigen behalten ihren Schlüssel (Merker passen weiter)", () => {
    const [alt, neu] = [load(1), load(2)];
    const gone = Object.keys(alt).flatMap((k) => alt[k].dates.filter((d) => !neu[k].dates.some((n) => n.key === d.key)).map((d) => [d.text, d.date]));
    expect(gone).toEqual([
      ["vom 2.12.", "2027-12-02"],
      ["16.12.", "2027-12-16"],
      ["vom 1. Oktober", "2027-10-01"],
      ["am 12.01.2027", "2027-01-12"],
      ["am 28.12.", "2027-12-28"],
    ]);
    for (const k of Object.keys(neu)) {
      expect(alt[k].dates.filter((d) => neu[k].dates.some((n) => n.key === d.key))).toEqual(neu[k].dates);
      expect({ ...neu[k], dates: [] }).toEqual({ ...alt[k], dates: [] });
    }
  });
});
