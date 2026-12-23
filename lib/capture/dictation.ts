/**
 * Live-Diktat der Schnelleingabe (docs/komponenten/schnelleingang.md#diktieren):
 * reine Logik ohne Browser-Abhängigkeit, damit sie aus aufgezeichneten
 * Ereignisfolgen getestet werden kann (tests/misc/dictation.test.ts). Die
 * Erkennung selbst (Web Speech API) steuert components/overview/dictation.tsx.
 *
 * Modell: Der Text der LAUFENDEN Erkennungssitzung steht als ein Abschnitt
 * an der Einfügestelle (`anchor`, Länge `liveLen`) im Feld und wird bei
 * jedem Ergebnis komplett neu eingesetzt — Zwischenergebnisse werden so
 * laufend ersetzt statt angehängt. Endet die Sitzung (Android beendet sie
 * nach jeder Sprechpause, die Komponente startet dann neu), wird der
 * Abschnitt endgültig und die Einfügestelle rückt dahinter.
 *
 * Android-Eigenheiten, gegen die das gebaut ist:
 * - Ergebnisse werden je Index gespeichert und ab `resultIndex` überschrieben,
 *   nie angehängt: ein zweimal gemeldetes Endergebnis ergibt keinen doppelten Text.
 * - Chrome für Android meldet Zwischenstände teils als `isFinal` mit
 *   `confidence` 0 und wiederholt die Phrase danach als echtes Endergebnis
 *   (teils unter neuem Index), im `continuous`-Modus auch kumulativ
 *   („hallo“, „hallo welt“). Benachbarte Ergebnisse, deren eines das andere
 *   wortweise fortsetzt, werden deshalb zusammengefasst (das längere gilt).
 *   Preis: Wer dasselbe Wort zweimal direkt hintereinander sagt, bekommt es
 *   in dieser Sitzung nur einmal — korrigierbar vor dem Sichern.
 * - Bearbeitet die Person das Feld von Hand, gilt ihr Text; alles bis dahin
 *   Gemeldete dieser Sitzung wird nicht mehr angefasst (`floor`), und Neues
 *   kommt an die Stelle ihres Cursors.
 */

/** Ein Ergebnis der Erkennung, wie es im Ereignis steht (erste Alternative). */
export type SpeechResultSnapshot = { transcript: string; isFinal: boolean; confidence?: number };

export type DictationModel = {
  /** Inhalt des Felds. */
  value: string;
  /** Beginn des Abschnitts der laufenden Sitzung. */
  anchor: number;
  /** Länge dieses Abschnitts im Feld (samt eingefügter Leerzeichen). */
  liveLen: number;
  /** Ergebnisse der laufenden Sitzung nach Index; unter `floor` gilt nichts mehr. */
  entries: Array<{ text: string; final: boolean } | undefined>;
  floor: number;
  /** Höchstlänge des Felds (Aufgabe 500 Zeichen); darüber wird gekürzt. */
  maxLength: number | null;
};

export type DictationEvent =
  | { type: "begin"; value: string; caret: number; maxLength?: number | null }
  | { type: "result"; resultIndex: number; results: SpeechResultSnapshot[] }
  | { type: "edit"; value: string; caret: number }
  | { type: "sessionEnd" };

const clamp = (n: number, max: number) => Math.max(0, Math.min(Number.isFinite(n) ? Math.floor(n) : max, max));

function norm(s: string): string {
  return s.toLocaleLowerCase("de-DE").replace(/\s+/g, " ").trim();
}

/** Setzt `b` den Text `a` wortweise fort (oder ist gleich)? */
function continues(b: string, a: string): boolean {
  const nb = norm(b);
  const na = norm(a);
  return na !== "" && (nb === na || nb.startsWith(`${na} `));
}

/**
 * Text der Sitzung aus den Ergebnissen ab `floor`: benachbarte Wiederholungen
 * zusammengefasst, Stücke mit genau einem Leerzeichen verbunden. `pending`:
 * Es steht noch ein Zwischenergebnis darin (Anzeige „erkennt …“).
 */
export function sessionText(entries: DictationModel["entries"], floor = 0): { text: string; pending: boolean } {
  const kept: Array<{ text: string; final: boolean }> = [];
  for (let i = Math.max(0, floor); i < entries.length; i++) {
    const e = entries[i];
    const text = e?.text.replace(/\s+/g, " ").trim();
    if (!e || !text) continue;
    const last = kept[kept.length - 1];
    if (last && continues(text, last.text)) {
      kept[kept.length - 1] = { text, final: e.final };
      continue;
    }
    if (last && continues(last.text, text)) continue;
    kept.push({ text, final: e.final });
  }
  return { text: kept.map((k) => k.text).join(" "), pending: kept.some((k) => !k.final) };
}

/** Steht die Einfügestelle am Satzanfang (leer, nach . ! ? oder Zeilenumbruch)? */
function atSentenceStart(before: string): boolean {
  if (/\n[ \t]*$/.test(before)) return true;
  const t = before.trimEnd();
  return t === "" || /[.!?…]$/.test(t);
}

/**
 * Erkannten Text zwischen `before` und `after` einpassen: Satzanfang groß,
 * davor ein Leerzeichen, wenn nötig, danach eines, wenn direkt ein Wort folgt.
 */
export function fitPiece(text: string, before: string, after: string): string {
  let t = text.replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (atSentenceStart(before)) t = t.charAt(0).toLocaleUpperCase("de-DE") + t.slice(1);
  if (before !== "" && !/\s$/.test(before)) t = ` ${t}`;
  if (after !== "" && !/^[\s.,;:!?…)\]]/.test(after)) t = `${t} `;
  return t;
}

/** Den Abschnitt der Sitzung neu ins Feld setzen. */
function render(m: DictationModel): DictationModel {
  const before = m.value.slice(0, m.anchor);
  const after = m.value.slice(m.anchor + m.liveLen);
  let piece = fitPiece(sessionText(m.entries, m.floor).text, before, after);
  if (m.maxLength !== null) piece = piece.slice(0, Math.max(0, m.maxLength - before.length - after.length));
  return { ...m, value: before + piece + after, liveLen: piece.length };
}

export function startDictation(value: string, caret: number, maxLength: number | null = null): DictationModel {
  return { value, anchor: clamp(caret, value.length), liveLen: 0, entries: [], floor: 0, maxLength };
}

export function dictationReducer(m: DictationModel, e: DictationEvent): DictationModel {
  switch (e.type) {
    case "begin":
      return startDictation(e.value, e.caret, e.maxLength ?? null);
    case "result": {
      const entries = m.entries.slice(0, e.results.length);
      for (let i = Math.max(0, e.resultIndex); i < e.results.length; i++) {
        if (i < m.floor) continue;
        const r = e.results[i];
        // confidence 0 bei isFinal: auf Android ein Zwischenstand (siehe oben).
        entries[i] = { text: r.transcript, final: r.isFinal && r.confidence !== 0 };
      }
      return render({ ...m, entries });
    }
    case "edit": {
      // Von Hand bearbeitet: ihr Text gilt; Gemeldetes dieser Sitzung bleibt, wie es steht.
      return { ...m, value: e.value, anchor: clamp(e.caret, e.value.length), liveLen: 0, floor: Math.max(m.floor, m.entries.length) };
    }
    case "sessionEnd":
      // Auch ein letzter Zwischenstand bleibt stehen — lieber korrigierbar als verloren.
      return { ...m, anchor: m.anchor + m.liveLen, liveLen: 0, entries: [], floor: 0 };
  }
}

/** Was steht gerade als vorläufig im Feld? (für „erkennt …“) */
export function dictationPending(m: DictationModel): boolean {
  return sessionText(m.entries, m.floor).pending;
}

/** Sprache der Erkennung aus `<html lang>`: „de“ → „de-DE“, sonst wie angegeben. */
export function speechLang(htmlLang: string | null | undefined): string {
  const l = (htmlLang ?? "").trim();
  if (!l || l.toLowerCase() === "de") return "de-DE";
  return l;
}

export type DictationProblem = "denied" | "no-mic" | "network" | "language" | "no-speech" | "failed";

/** Fehlercode der Web Speech API → Art des Problems; `null` = kein Problem (abgebrochen). */
export function dictationProblem(code: string): DictationProblem | null {
  switch (code) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "denied";
    case "audio-capture":
      return "no-mic";
    case "network":
      return "network";
    case "language-not-supported":
      return "language";
    case "no-speech":
      return "no-speech";
    default:
      return "failed";
  }
}

/** Verständliche Meldung zum Problem. */
export function dictationMessage(p: DictationProblem): string {
  switch (p) {
    case "denied":
      return "Kein Zugriff aufs Mikrofon. Erlaube es für Digital Brain in den Einstellungen des Browsers bzw. der App und tipp noch einmal auf „Diktieren“.";
    case "no-mic":
      return "Kein Mikrofon gefunden oder es wird gerade von einer anderen App benutzt.";
    case "network":
      return "Die Spracherkennung ist gerade nicht erreichbar (kein Netz?). Der Text bis hierhin bleibt im Feld.";
    case "language":
      return "Die Spracherkennung dieses Browsers kann kein Deutsch.";
    case "no-speech":
      return "Nichts verstanden — das Diktat ist beendet. Tipp noch einmal auf „Diktieren“ und sprich etwas lauter.";
    case "failed":
      return "Das Diktat ließ sich nicht fortsetzen. Der Text bis hierhin bleibt im Feld.";
  }
}

/** Nach so vielen Sitzungen ohne ein einziges Wort hintereinander hört das Diktat auf (sonst piepte Android endlos). */
export const MAX_SILENT_SESSIONS = 3;
