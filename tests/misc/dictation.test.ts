/**
 * Live-Diktat ohne Browser (lib/capture/dictation.ts): Ereignisfolgen, wie
 * sie Chrome am Rechner und auf Android liefert, laufen durch den Reducer.
 */
import { describe, expect, it } from "vitest";

import {
  dictationMessage,
  dictationPending,
  dictationProblem,
  dictationReducer,
  fitPiece,
  sessionText,
  speechLang,
  startDictation,
  type DictationEvent,
  type DictationModel,
  type SpeechResultSnapshot,
} from "@/lib/capture/dictation";

const fin = (transcript: string, confidence = 0.9): SpeechResultSnapshot => ({ transcript, isFinal: true, confidence });
const int = (transcript: string): SpeechResultSnapshot => ({ transcript, isFinal: false, confidence: 0 });
const res = (resultIndex: number, ...results: SpeechResultSnapshot[]): DictationEvent => ({ type: "result", resultIndex, results });
const end: DictationEvent = { type: "sessionEnd" };

function run(start: DictationModel, events: DictationEvent[]): DictationModel {
  return events.reduce(dictationReducer, start);
}

describe("Zwischen- und Endergebnisse", () => {
  it("Zwischenstände ersetzen sich laufend, das Endergebnis steht genau einmal da", () => {
    const steps: string[] = [];
    let m = startDictation("", 0);
    for (const e of [res(0, int("einkaufen")), res(0, int("einkaufen milch")), res(0, fin("einkaufen Milch und Brot"))]) {
      m = dictationReducer(m, e);
      steps.push(m.value);
    }
    expect(steps).toEqual(["Einkaufen", "Einkaufen milch", "Einkaufen Milch und Brot"]);
    expect(dictationPending(m)).toBe(false);
    expect(run(m, [end]).value).toBe("Einkaufen Milch und Brot");
  });

  it("vorläufig erkennbar, solange ein Zwischenstand im Feld steht", () => {
    const m = run(startDictation("", 0), [res(0, int("hallo"))]);
    expect(dictationPending(m)).toBe(true);
  });

  it("Rechner (continuous): mehrere Endergebnisse nacheinander, nur ab resultIndex verarbeitet", () => {
    const m = run(startDictation("", 0), [
      res(0, int("erster")),
      res(0, fin("erster Gedanke")),
      res(1, fin("erster Gedanke"), int(" zweiter")),
      res(1, fin("erster Gedanke"), fin(" zweiter Gedanke")),
    ]);
    expect(m.value).toBe("Erster Gedanke zweiter Gedanke");
  });
});

describe("Android-Eigenheiten", () => {
  it("dasselbe Endergebnis zweimal gemeldet → kein doppelter Text", () => {
    const m = run(startDictation("", 0), [res(0, int("termin")), res(0, fin("Termin beim Zahnarzt")), res(0, fin("Termin beim Zahnarzt")), end]);
    expect(m.value).toBe("Termin beim Zahnarzt");
  });

  it("Zwischenstand als isFinal mit confidence 0, danach die Phrase noch einmal als echtes Endergebnis unter neuem Index", () => {
    const m = run(startDictation("", 0), [res(0, fin("Brot kaufen", 0)), res(1, fin("Brot kaufen", 0), fin("Brot kaufen", 0.93)), end]);
    expect(m.value).toBe("Brot kaufen");
  });

  it("kumulative Endergebnisse (continuous auf Android) → nur das längste", () => {
    const m = run(startDictation("", 0), [res(0, fin("hallo")), res(1, fin("hallo"), fin("hallo Welt")), res(2, fin("hallo"), fin("hallo Welt"), fin("hallo Welt wie geht's")), end]);
    expect(m.value).toBe("Hallo Welt wie geht's");
  });

  it("Neustart nach Sprechpause: neue Sitzung beginnt wieder bei Index 0 und hängt an", () => {
    const m = run(startDictation("", 0), [
      res(0, int("morgen")),
      res(0, fin("morgen früh Bäcker anrufen")),
      end,
      // Android startet nach der Pause neu (eigene Sitzung, Index wieder 0)
      res(0, int("wegen")),
      res(0, fin("wegen der Torte")),
      end,
    ]);
    expect(m.value).toBe("Morgen früh Bäcker anrufen wegen der Torte");
  });

  it("Sitzung endet mit nur einem Zwischenstand → der Text bleibt stehen", () => {
    const m = run(startDictation("", 0), [res(0, int("noch nicht fertig")), end, res(0, fin("weiter")), end]);
    expect(m.value).toBe("Noch nicht fertig weiter");
  });

  it("Sitzung ohne Ergebnis (no-speech) ändert nichts", () => {
    const m = run(startDictation("Text", 4), [end, end]);
    expect(m.value).toBe("Text");
  });

  it("nur ähnliche, keine fortsetzenden Ergebnisse werden nicht zusammengefasst", () => {
    expect(sessionText([{ text: "Bau", final: true }, { text: "Bauer kommt", final: true }]).text).toBe("Bau Bauer kommt");
  });
});

describe("Einpassen in vorhandenen Text", () => {
  it("am Ende: Leerzeichen davor, Satzanfang nach Punkt groß, sonst nicht", () => {
    expect(run(startDictation("Erledigt.", 9), [res(0, fin("nächster punkt")), end]).value).toBe("Erledigt. Nächster punkt");
    expect(run(startDictation("Milch,", 6), [res(0, fin("butter")), end]).value).toBe("Milch, butter");
    expect(run(startDictation("Zeile\n", 6), [res(0, fin("neu")), end]).value).toBe("Zeile\nNeu");
  });

  it("an der Cursor-Position mitten im Text: vorhandener Text bleibt, Leerzeichen sauber", () => {
    const m = run(startDictation("Anfang Ende", 6), [res(0, int("mitte")), res(0, fin("mitte drin")), end]);
    expect(m.value).toBe("Anfang mitte drin Ende");
  });

  it("vor Satzzeichen kein zusätzliches Leerzeichen", () => {
    expect(fitPiece("drei", "eins zwei", ".")).toBe(" drei");
  });

  it("Höchstlänge (Aufgabe): wird gekürzt statt überzulaufen", () => {
    const m = run(startDictation("12345", 5, 10), [res(0, fin("abcdefghij"))]);
    expect(m.value).toBe("12345 abcd");
  });
});

describe("Bearbeiten während des Diktats", () => {
  it("Handbearbeitung gilt; spätere Meldungen derselben Phrase überschreiben sie nicht, Neues kommt an den Cursor", () => {
    let m = run(startDictation("", 0), [res(0, int("einkaufn"))]);
    expect(m.value).toBe("Einkaufn");
    // Person korrigiert von Hand, Cursor am Ende
    m = dictationReducer(m, { type: "edit", value: "Einkaufen:", caret: 10 });
    // Die Erkennung schickt noch das Endergebnis der alten Phrase → ignoriert
    m = dictationReducer(m, res(0, fin("einkaufen")));
    expect(m.value).toBe("Einkaufen:");
    // Neue Phrase in derselben Sitzung
    m = dictationReducer(m, res(1, fin("einkaufen"), fin("Milch")));
    expect(m.value).toBe("Einkaufen: Milch");
    m = run(m, [end, res(0, fin("und Brot")), end]);
    expect(m.value).toBe("Einkaufen: Milch und Brot");
  });

  it("Cursor nach vorn gesetzt: Neues landet dort", () => {
    let m = run(startDictation("", 0), [res(0, fin("Ende")), end]);
    m = dictationReducer(m, { type: "edit", value: "Ende", caret: 0 });
    m = run(m, [res(0, fin("Anfang")), end]);
    expect(m.value).toBe("Anfang Ende");
  });
});

describe("Sprache und Meldungen", () => {
  it("Sprache aus der Seite", () => {
    expect(speechLang("de")).toBe("de-DE");
    expect(speechLang("")).toBe("de-DE");
    expect(speechLang("de-AT")).toBe("de-AT");
  });

  it("Fehlercodes → verständliche Meldung, „aborted“ ist kein Fehler", () => {
    expect(dictationProblem("aborted")).toBeNull();
    expect(dictationProblem("not-allowed")).toBe("denied");
    expect(dictationProblem("service-not-allowed")).toBe("denied");
    expect(dictationProblem("audio-capture")).toBe("no-mic");
    expect(dictationProblem("network")).toBe("network");
    expect(dictationProblem("no-speech")).toBe("no-speech");
    expect(dictationProblem("irgendwas")).toBe("failed");
    expect(dictationMessage("denied")).toMatch(/Mikrofon/);
    expect(dictationMessage("network")).toMatch(/nicht erreichbar/);
  });
});
