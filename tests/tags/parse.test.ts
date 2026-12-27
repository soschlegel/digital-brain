/**
 * Stichworte: Regeln für Namen (lib/tags/normalize.ts) und Erkennung im
 * Text (lib/tags/parse.ts) mit Grenzfällen.
 */
import { describe, expect, it } from "vitest";

import { ValidationError } from "@/lib/errors";
import { cleanTagName, parseTagList, parseTagName, tagHref, tagKey, tagNameProblem, TAG_NAME_MAX } from "@/lib/tags/normalize";
import { extractTextTags, labelLineTags } from "@/lib/tags/parse";

const names = (text: string) => extractTextTags(text).map((t) => t.name);

describe("Stichwort-Namen", () => {
  it("säubert und bildet den Schlüssel ohne Groß-/Kleinschreibung", () => {
    expect(cleanTagName("  Beikost  ")).toBe("Beikost");
    expect(cleanTagName("#Beikost")).toBe("Beikost");
    expect(cleanTagName("Kita   Anmeldung")).toBe("Kita Anmeldung");
    expect(tagKey("BEIKOST")).toBe("beikost");
    expect(tagKey(" Beikost ")).toBe(tagKey("beikost"));
    // NFC: „ä“ als a + Trema ist dasselbe wie „ä“.
    expect(tagKey("Spa\u0308tzle")).toBe("spätzle");
  });

  it("prüft Länge, Steuerzeichen, Komma, Raute und Inhalt", () => {
    expect(tagNameProblem("Beikost")).toBeNull();
    expect(tagNameProblem("")).toMatch(/fehlt/);
    expect(tagNameProblem("   ")).toMatch(/fehlt/);
    expect(tagNameProblem("#")).toMatch(/fehlt/);
    expect(tagNameProblem("a".repeat(TAG_NAME_MAX))).toBeNull();
    expect(tagNameProblem("a".repeat(TAG_NAME_MAX + 1))).toMatch(/zu lang/);
    expect(tagNameProblem("a,b")).toMatch(/Komma/);
    expect(tagNameProblem("a;b")).toMatch(/Komma/);
    expect(tagNameProblem("a#b")).toMatch(/#/);
    expect(tagNameProblem("a\nb")).toMatch(/Zeilenumbruch/);
    expect(tagNameProblem("a\u0007b")).toMatch(/Steuerzeichen/);
    expect(tagNameProblem("---")).toMatch(/Buchstaben/);
    expect(tagNameProblem("2027")).toBeNull();
  });

  it("parseTagName wirft ValidationError, parseTagList fasst Doppelte zusammen", () => {
    expect(parseTagName(" Beikost ")).toEqual({ name: "Beikost", key: "beikost" });
    expect(() => parseTagName("a,b")).toThrow(ValidationError);
    expect(parseTagList(["Beikost", "beikost", "BREI"])).toEqual([
      { name: "Beikost", key: "beikost" },
      { name: "BREI", key: "brei" },
    ]);
    expect(() => parseTagList(Array.from({ length: 21 }, (_, i) => `t${i}`))).toThrow(/Höchstens 20/);
  });

  it("Adresse der Stichwort-Seite ist kodiert", () => {
    expect(tagHref("kita anmeldung")).toBe("/stichworte/kita%20anmeldung");
    expect(tagHref("ä/ö")).toBe("/stichworte/%C3%A4%2F%C3%B6");
  });
});

describe("#wort im Text", () => {
  it("erkennt einfache Angaben, auch mehrere und am Zeilenanfang", () => {
    expect(names("Heute #Beikost probiert")).toEqual(["Beikost"]);
    expect(names("#Beikost am Anfang")).toEqual(["Beikost"]);
    expect(names("#Beikost #Brei und #Kürbis")).toEqual(["Beikost", "Brei", "Kürbis"]);
    expect(names("Ende #Beikost")).toEqual(["Beikost"]);
  });

  it("Satzzeichen danach gehören nicht dazu, Bindestrich innen schon", () => {
    expect(names("Lecker #Beikost. Und #Brei!")).toEqual(["Beikost", "Brei"]);
    expect(names("(#Beikost)")).toEqual(["Beikost"]);
    expect(names("„#Beikost“")).toEqual(["Beikost"]);
    expect(names("#Kita-Anmeldung, bitte")).toEqual(["Kita-Anmeldung"]);
    expect(names("#Kita- ")).toEqual(["Kita"]);
    expect(names("#U3_Betreuung")).toEqual(["U3_Betreuung"]);
    expect(names("#a,#b")).toEqual(["a", "b"]);
  });

  it("keine Überschriften, Zahlen, Anker, Adressen, Entitäten", () => {
    expect(names("# Titel\n## Abschnitt\n### Noch einer")).toEqual([]);
    expect(names("Issue #123 und PR #45")).toEqual([]);
    expect(names("siehe seite.html#anker")).toEqual([]);
    expect(names("https://example.org/#abschnitt")).toEqual([]);
    expect(names("https://example.org/pfad #Beikost")).toEqual(["Beikost"]);
    expect(names("www.example.org/#x")).toEqual([]);
    expect(names("[Link](#abschnitt) und [x](https://a.de/#b)")).toEqual([]);
    expect(names("<https://a.de/#b>")).toEqual([]);
    expect(names("&#38; und \\#kein")).toEqual([]);
    expect(names("C# und F#")).toEqual([]);
    expect(names("wort#wort")).toEqual([]);
  });

  it("nicht in Code-Blöcken und Inline-Code", () => {
    expect(names("```\n#Beikost\n```\nDanach #Brei")).toEqual(["Brei"]);
    expect(names("~~~python\n# Kommentar\n#Beikost\n~~~")).toEqual([]);
    expect(names("Text `#Beikost` und ``#x`` und #echt")).toEqual(["echt"]);
    // Nicht geschlossener Zaun: Rest ist Code.
    expect(names("```\n#Beikost")).toEqual([]);
    // Kürzerer Zaun schließt nicht.
    expect(names("````\n```\n#Beikost\n````\n#Brei")).toEqual(["Brei"]);
  });

  it("nicht in eingerückten Code-Blöcken (vier Leerzeichen bzw. Tab)", () => {
    expect(names("Text\n\n    #kommentar\n    echo #zwei\n\nDanach #Brei")).toEqual(["Brei"]);
    expect(names("Text\n\n\t#kommentar\n\nDanach #Brei")).toEqual(["Brei"]);
    // Leerzeile innerhalb des Blocks beendet ihn nicht; am Textanfang ist er auch Code.
    expect(names("    #eins\n\n    #zwei\n#Brei")).toEqual(["Brei"]);
    expect(names("Text\n\n    Tags: Beikost")).toEqual([]);
  });

  it("Einrückung ohne Code: Fortsetzung von Listen und Absätzen", () => {
    expect(names("- Punkt\n\n    Absatz dazu #Beikost\n    - Unterpunkt #Brei")).toEqual(["Beikost", "Brei"]);
    expect(names("1. Punkt\n\n\tAbsatz dazu #Beikost")).toEqual(["Beikost"]);
    // Ohne Leerzeile davor gehört die Zeile zum Absatz.
    expect(names("Absatz\n    geht weiter #Beikost")).toEqual(["Beikost"]);
    // Nach dem Ende der Liste ist Eingerücktes wieder Code.
    expect(names("- Punkt\n\nAbsatz\n\n    #kommentar")).toEqual([]);
  });

  it("keine Farben mit Ziffern, Wörter aus Hex-Buchstaben schon", () => {
    expect(names("Farbe #ff0000 und #fff3")).toEqual([]);
    expect(names("#Cafe und #bad")).toEqual(["Cafe", "bad"]);
  });

  it("zu lange Ketten zählen nicht, Doppelte nur einmal (erste Schreibweise)", () => {
    expect(names(`#${"a".repeat(41)}`)).toEqual([]);
    expect(names(`#${"a".repeat(40)}`)).toHaveLength(1);
    expect(names("#Beikost und #beikost und #BEIKOST")).toEqual(["Beikost"]);
  });

  it("höchstens 20 Stichworte", () => {
    const text = Array.from({ length: 30 }, (_, i) => `#t${i}`).join(" ");
    expect(extractTextTags(text)).toHaveLength(20);
  });

  it("Unicode-Buchstaben", () => {
    expect(names("#Ernährung #Straße #ÄrztIn")).toEqual(["Ernährung", "Straße", "ÄrztIn"]);
  });

  it("in Listen, Zitaten und Aufgaben", () => {
    expect(names("- [ ] Brei kochen #Beikost\n> Zitat #Zitat\n* Punkt #Liste")).toEqual(["Beikost", "Zitat", "Liste"]);
  });
});

describe("Zeile „Stichworte: …“", () => {
  it("erkennt die Zeile am Anfang oder Ende", () => {
    expect(names("Stichworte: Beikost, Brei, Kita Anmeldung\n\nText")).toEqual(["Beikost", "Brei", "Kita Anmeldung"]);
    expect(names("Text\n\nTags: Beikost; Brei")).toEqual(["Beikost", "Brei"]);
    expect(names("**Stichworte:** Beikost, Brei")).toEqual(["Beikost", "Brei"]);
    expect(names("Schlagwörter: Beikost")).toEqual(["Beikost"]);
    expect(names("- Stichworte: Beikost")).toEqual(["Beikost"]);
  });

  it("nur unter den ersten/letzten drei nicht leeren Zeilen", () => {
    const middle = ["a", "b", "c", "d", "Stichworte: Beikost", "e", "f", "g", "h"].join("\n");
    expect(names(middle)).toEqual([]);
  });

  it("Sätze zählen nicht (ganze Zeile verworfen)", () => {
    expect(labelLineTags("Tags: Wir müssen noch klären, ob das so passt und wer das macht")).toBeNull();
    expect(labelLineTags("Stichworte: a#b")).toBeNull();
    expect(labelLineTags("Stichworte:")).toBeNull();
    expect(labelLineTags("Stichworte")).toBeNull();
    expect(labelLineTags("Kein Label: Beikost")).toBeNull();
  });

  it("zusammen mit #wort und ohne Doppelte", () => {
    expect(names("Stichworte: Beikost, Brei\n\nHeute #beikost und #Kürbis")).toEqual(["Beikost", "Brei", "Kürbis"]);
    expect(names("Tags: #Beikost #Brei")).toEqual(["Beikost", "Brei"]);
  });

  it("nicht in Code", () => {
    expect(names("```\nTags: Beikost\n```")).toEqual([]);
  });
});
