/**
 * Fälligkeit einer Aufgabenzeile — rein, auch im Browser (Vorschlag unter
 * den Eingabefeldern). Geprüft in tests/tasks/due.test.ts, Regeln:
 * docs/komponenten/aufgaben.md#fälligkeit.
 *
 * Fällig ist eine Aufgabe nur mit einem markierten Datum: `@` direkt gefolgt
 * von einer Zeitangabe (`@27.12.`, `@morgen um 15 Uhr`). Jedes andere Datum
 * bleibt Text und wird nur vorgeschlagen — aus „Version 3.1.“ oder
 * „Entscheidung vom Montag“ wurden sonst Fälligkeiten.
 *
 * `@Wort` kann Datum oder Person sein (`@Sonntag`, `@August`): Heißt ein
 * Mitglied des Ortes so, ist die Person gemeint. `@` + Ziffer nie.
 */
import { cleanTitle, datePrefixBefore, datePrefixLength, findDateAtStart, findFirstDate, maskCode, type DateHit } from "@/lib/dates/parse";
import { parseIsoDate } from "@/lib/dates/zone";

import { MENTION_RE } from "./parse";

export type DueOptions = {
  /** Bezugszeitpunkt für „morgen“ usw. — wann die Textstelle entstand. */
  reference: Date;
  /** Heißt am Ort jemand so (ohne `@`)? Fehlt = niemand. */
  isMember?: (name: string) => boolean;
};

export type TaskLineDates = {
  /** Markierte Fälligkeit; `text`, `start` und `end` samt `@`. */
  due: DateHit | null;
  /** Unmarkiertes Datum, nur ohne `due`. */
  suggestion: DateHit | null;
  /** `@Name` ohne die Markierungen von Zeitangaben. */
  mentions: string[];
};

/** `@27.12`, `@2026-12-27` … — nie ein Name, auch wenn daraus kein Datum wird. */
const NUMERIC_TOKEN = /^\d+(?:[.:-]\d+)*$/;

/** Liest eine Aufgabenzeile (Text hinter der Checkbox). */
export function readTaskDates(text: string, opts: DueOptions): TaskLineDates {
  const masked = maskCode(text);
  const mentions: string[] = [];
  // Für die Suche nach unmarkierten Daten: Namen („@Sonntag“) sind keine.
  let unnamed = masked;
  let due: DateHit | null = null;
  for (const m of text.matchAll(MENTION_RE)) {
    const name = m[1].replace(/[._-]+$/, "");
    if (!name) continue;
    const digit = /^\d/.test(name);
    const inCode = masked[m.index] !== "@";
    const person = !digit && (opts.isMember?.(name) ?? false);
    if (!person && !inCode) {
      const hit = findDateAtStart(masked.slice(m.index + 1), { reference: opts.reference });
      // „@morgen.muster“ ist ein (unbekannter) Name, kein Datum mit Rest.
      if (hit && (digit || hit.end >= name.length)) {
        if (!due) {
          const end = m.index + 1 + hit.end;
          const before = datePrefixBefore(masked.slice(0, m.index));
          due = {
            ...hit,
            start: m.index,
            end,
            text: text.slice(m.index, end),
            deadline: hit.deadline || before.deadline,
            title: cleanTitle(masked, [{ start: m.index - before.length, end }]),
          };
        }
        continue;
      }
    }
    if (!inCode) unnamed = unnamed.slice(0, m.index) + "_".repeat(1 + name.length) + unnamed.slice(m.index + 1 + name.length);
    if (!NUMERIC_TOKEN.test(name) && !mentions.includes(name)) mentions.push(name);
  }
  if (due) return { due, suggestion: null, mentions };
  const hit = findFirstDate(unnamed, { reference: opts.reference });
  return { due: null, suggestion: hit && { ...hit, text: text.slice(hit.start, hit.end), title: cleanTitle(masked, [hit]) }, mentions };
}

/**
 * Kern der Textstelle ohne `@` und Vorsatzwörter: „bis Freitag“, „@Freitag“
 * und „@bis Freitag“ sind dieselbe Angabe. Bleibt der Kern gleich, bleibt auch
 * der Bezugszeitpunkt — das Markieren eines alten „morgen“ verschiebt nichts.
 */
export function dueCore(hitText: string | null | undefined): string | null {
  if (!hitText) return null;
  const t = hitText.replace(/^@/, "");
  return t.slice(datePrefixLength(t));
}

/** Ausdrückliche Markierung, unabhängig vom Bezugszeitpunkt: `@27.12.2026 14:30`. */
export function dueToken(date: string, time?: string | null): string {
  const d = parseIsoDate(date);
  if (!d) throw new Error("Ungültiges Datum.");
  const two = (n: number) => String(n).padStart(2, "0");
  return `@${two(d.d)}.${two(d.m)}.${d.y}${time ? ` ${time}` : ""}`;
}

function sameMoment(a: DateHit | null, b: Pick<DateHit, "date" | "startTime">): boolean {
  return a !== null && a.date === b.date && (a.startTime ?? null) === (b.startTime ?? null);
}

/**
 * Macht das vorgeschlagene Datum zur Fälligkeit: `@` vor die erkannte Stelle,
 * hinter Wörter wie „bis“ („bis @Freitag“). Ergäbe das etwas anderes — am Ort
 * heißt jemand „Sonntag“ —, steht dort stattdessen das ausdrückliche Datum.
 * null = nichts vorzuschlagen.
 */
export function markSuggestedDue(text: string, opts: DueOptions): string | null {
  const s = readTaskDates(text, opts).suggestion;
  if (!s) return null;
  const core = s.start + datePrefixLength(s.text);
  const rest = text.slice(s.end);
  const candidates = [`${text.slice(0, core)}@${text.slice(core)}`, `${text.slice(0, core)}${dueToken(s.date, s.startTime)}${rest}`];
  return candidates.find((c) => sameMoment(readTaskDates(c, opts).due, s)) ?? null;
}

/**
 * Text einer neuen Aufgabe mit vorgegebener Fälligkeit (MCP, KI-Vorschlag).
 * Nennt der Text denselben Tag schon unmarkiert, wird er dort markiert, sonst
 * „bis @TT.MM.JJJJ“ angehängt. null = der Text markiert schon ein anderes Datum.
 */
export function withDue(text: string, due: { date: string; time?: string | null }, opts: DueOptions): string | null {
  const want = { date: due.date, startTime: due.time ?? undefined };
  const now = readTaskDates(text, opts);
  if (now.due) return sameMoment(now.due, want) ? text : null;
  if (sameMoment(now.suggestion, want)) {
    const marked = markSuggestedDue(text, opts);
    if (marked) return marked;
  }
  return `${text} bis ${dueToken(due.date, due.time)}`;
}
