/**
 * „Später wieder zeigen“: Schnellwahl und freie Eingabe → Kalendertag
 * (Europe/Berlin). Rein, ohne Datenbank (tests/resurface/when.test.ts).
 *
 * Freie Eingabe: zuerst eigene Muster für Angaben, die nur hier Sinn ergeben
 * (ganzer Monat „ab Februar“, Jahreszeit „nächsten Sommer“, Jahre „in 2
 * Jahren“), danach die vorhandene deutsche Datumserkennung (lib/dates/parse:
 * „morgen“, „in 3 Monaten“, „15.3.“, „12. März 2027“, „nächste Woche“,
 * „Freitag“ …). Die Erkennung muss die GANZE Eingabe abdecken — sonst lieber
 * eine klare Meldung als ein geratenes Datum.
 */
import { findFirstDate } from "@/lib/dates/parse";
import { addDays, addMonths, compareDates, diffDays, formatIsoDate, parseIsoDate, zonedDate, DEFAULT_TIME_ZONE, type LocalDate } from "@/lib/dates/zone";

/** Schnellwahl (Reihenfolge = Anzeige). */
export const RESURFACE_CHOICES = [
  { key: "1t", label: "morgen" },
  { key: "1w", label: "in 1 Woche" },
  { key: "1m", label: "in 1 Monat" },
  { key: "3m", label: "in 3 Monaten" },
  { key: "6m", label: "in 6 Monaten" },
  { key: "1j", label: "in 1 Jahr" },
] as const;

export type ResurfaceChoice = (typeof RESURFACE_CHOICES)[number]["key"];

export const RESURFACE_CHOICE_KEYS = RESURFACE_CHOICES.map((c) => c.key) as [ResurfaceChoice, ...ResurfaceChoice[]];

/** Weiter als so viele Jahre voraus ist sicher ein Tippfehler. */
export const RESURFACE_MAX_YEARS = 10;
export const RESURFACE_INPUT_MAX = 80;

export function choiceDate(choice: ResurfaceChoice, today: LocalDate): LocalDate {
  switch (choice) {
    case "1t":
      return addDays(today, 1);
    case "1w":
      return addDays(today, 7);
    case "1m":
      return addMonths(today, 1);
    case "3m":
      return addMonths(today, 3);
    case "6m":
      return addMonths(today, 6);
    case "1j":
      return addMonths(today, 12);
  }
}

export type ParsedWhen = { ok: true; date: LocalDate } | { ok: false; error: string };

const MONTHS: Record<string, number> = {
  januar: 1,
  jan: 1,
  jänner: 1,
  februar: 2,
  feb: 2,
  märz: 3,
  maerz: 3,
  mär: 3,
  april: 4,
  apr: 4,
  mai: 5,
  juni: 6,
  jun: 6,
  juli: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  oktober: 10,
  okt: 10,
  november: 11,
  nov: 11,
  dezember: 12,
  dez: 12,
};

/** Meteorologischer Beginn der Jahreszeit (Monat). */
const SEASONS: Record<string, number> = {
  frühling: 3,
  fruehling: 3,
  frühjahr: 3,
  fruehjahr: 3,
  sommer: 6,
  herbst: 9,
  winter: 12,
};

const NUMBERS: Record<string, number> = { ein: 1, einem: 1, einen: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5 };

/** Erster Tag des Monats `m`, der NACH heute liegt (heute ist der 1.? → nächstes Jahr). */
function nextFirstOfMonth(m: number, today: LocalDate): LocalDate {
  const thisYear = { y: today.y, m, d: 1 };
  return compareDates(thisYear, today) > 0 ? thisYear : { y: today.y + 1, m, d: 1 };
}

function firstOfMonthIn(m: number, y: number, today: LocalDate): LocalDate | null {
  const c = { y, m, d: 1 };
  return compareDates(c, today) >= 0 ? c : null;
}

/** Eigene Muster (ganze Eingabe, klein geschrieben, ohne Füllwörter am Anfang). */
function ownPattern(s: string, today: LocalDate): LocalDate | null | "past" {
  // „Februar“, „ab Februar“, „Anfang Februar“, „im Februar 2028“
  let m = /^(?:anfang\s+)?([a-zäö]+)\.?(?:\s+(\d{4}))?$/.exec(s);
  if (m && MONTHS[m[1]] !== undefined) {
    const month = MONTHS[m[1]];
    if (m[2]) return firstOfMonthIn(month, Number(m[2]), today) ?? "past";
    return nextFirstOfMonth(month, today);
  }
  // „Sommer“, „nächsten Sommer“, „im Herbst“, „Winter 2027“
  m = /^(?:(?:nächste[nmrs]?|naechste[nmrs]?|kommende[nmrs]?)\s+)?([a-zäöü]+)(?:\s+(\d{4}))?$/.exec(s);
  if (m && SEASONS[m[1]] !== undefined) {
    const month = SEASONS[m[1]];
    if (m[2]) return firstOfMonthIn(month, Number(m[2]), today) ?? "past";
    return nextFirstOfMonth(month, today);
  }
  // „in 2 Jahren“, „in einem Jahr“, „in einem halben Jahr“
  if (/^in\s+(?:einem|1)\s+halben\s+jahr$/.test(s)) return addMonths(today, 6);
  m = /^in\s+(\d{1,2}|ein|einem|einen|eins|zwei|drei|vier|fünf|fuenf)\s+jahr(?:en)?$/.exec(s);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBERS[m[1]];
    if (n >= 1 && n <= RESURFACE_MAX_YEARS) return addMonths(today, 12 * n);
  }
  // „nächstes Jahr“ → 1. Januar
  if (/^(?:nächste[ns]?|naechste[ns]?|kommende[ns]?)\s+jahr$/.test(s)) return { y: today.y + 1, m: 1, d: 1 };
  // „nächsten Monat“ → 1. des nächsten Monats
  if (/^(?:nächste[nm]?|naechste[nm]?|kommende[nm]?)\s+monat$/.test(s)) return addMonths({ ...today, d: 1 }, 1);
  return null;
}

const NOT_UNDERSTOOD =
  "Dieses Datum habe ich nicht verstanden. Beispiele: „in 3 Monaten“, „ab Februar“, „15.3.“, „nächsten Sommer“ — oder tipp auf eine Schnellwahl.";

/**
 * Freie Eingabe → Kalendertag. Heute ist erlaubt (dann gleich „wieder da“),
 * Vergangenes und mehr als `RESURFACE_MAX_YEARS` Jahre voraus nicht.
 */
export function parseResurfaceInput(raw: string, now: Date, timeZone = DEFAULT_TIME_ZONE): ParsedWhen {
  const today = zonedDate(now, timeZone);
  const text = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!text) return { ok: false, error: "Bitte ein Datum angeben oder eine Schnellwahl antippen." };
  if (text.length > RESURFACE_INPUT_MAX) return { ok: false, error: NOT_UNDERSTOOD };

  let date: LocalDate | null = parseIsoDate(text);
  if (!date) {
    // Füllwörter am Anfang: „ab Februar“, „am 15.3.“, „im Sommer“, „ab dem 1.3.“
    const s = text.toLowerCase().replace(/^(?:ab(?:\s+dem)?|am|im|zum|erst|wieder)\s+/, "");
    const own = ownPattern(s, today);
    if (own === "past") return { ok: false, error: "Dieses Datum liegt in der Vergangenheit." };
    date = own;
  }
  if (!date) {
    const hit = findFirstDate(text, { reference: now, timeZone });
    // Rest der Eingabe außer der Fundstelle: nur Füllwörter erlaubt (z. B. „ab“).
    const rest = hit ? (text.slice(0, hit.start) + " " + text.slice(hit.end)).replace(/\b(?:ab|am|im|erst|wieder|dem|den)\b/gi, "").trim() : "x";
    // Eine Uhrzeit („morgen 15 Uhr“) zählt nicht — wiedergezeigt wird tageweise.
    if (!hit || rest !== "") {
      const full = /^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})$/.exec(text);
      if (full) {
        const d = { y: Number(full[3]), m: Number(full[2]), d: Number(full[1]) };
        if (parseIsoDate(formatIsoDate(d)) && compareDates(d, today) < 0) return { ok: false, error: "Dieses Datum liegt in der Vergangenheit." };
      }
      // Ein Datum ohne Jahr, das gerade vorbei ist, erkennt lib/dates bewusst nicht.
      if (/^\d{1,2}\.\s?\d{1,2}\.?$/.test(text)) return { ok: false, error: "Dieses Datum liegt gerade erst zurück. Mit Jahr angeben, z. B. „15.3.2027“." };
      return { ok: false, error: NOT_UNDERSTOOD };
    }
    date = parseIsoDate(hit.date);
  }
  if (!date) return { ok: false, error: NOT_UNDERSTOOD };
  return checkRange(date, today);
}

/** Tag prüfen: nicht vor heute, nicht weiter als `RESURFACE_MAX_YEARS` Jahre. */
export function checkRange(date: LocalDate, today: LocalDate): ParsedWhen {
  if (compareDates(date, today) < 0) return { ok: false, error: "Dieses Datum liegt in der Vergangenheit." };
  if (compareDates(date, addMonths(today, 12 * RESURFACE_MAX_YEARS)) > 0) return { ok: false, error: `Höchstens ${RESURFACE_MAX_YEARS} Jahre im Voraus.` };
  return { ok: true, date };
}

/** „1.2.2027“ — Anzeige am Eintrag (immer mit Jahr, es geht oft um Monate). */
export function formatResurfaceDate(d: LocalDate): string {
  return `${d.d}.${d.m}.${d.y}`;
}

/** Kalendertag aus der DATE-Spalte (Prisma liefert Mitternacht UTC). */
export function localDateOfColumn(d: Date): LocalDate {
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}

/** Kalendertag → Wert für die DATE-Spalte. */
export function columnOfLocalDate(d: LocalDate): Date {
  return new Date(`${formatIsoDate(d)}T00:00:00.000Z`);
}

/**
 * Etikett in den Listen: „ab 1.3.“ bzw. „wieder da seit 1.3.“ — knapp, das
 * Jahr nur, wenn es ein anderes ist.
 */
export function listLabel(showFrom: LocalDate, today: LocalDate): string {
  const day = `${showFrom.d}.${showFrom.m}.${showFrom.y !== today.y ? showFrom.y : ""}`;
  return compareDates(showFrom, today) <= 0 ? `wieder da seit ${day}` : `ab ${day}`;
}

/** „heute“, „seit gestern“, „seit 3 Tagen“, „seit 1.2.2027“ für „Wieder da“. */
export function sinceLabel(showFrom: LocalDate, today: LocalDate): string {
  const days = diffDays(showFrom, today);
  if (days <= 0) return "seit heute";
  if (days === 1) return "seit gestern";
  if (days < 7) return `seit ${days} Tagen`;
  return `seit ${formatResurfaceDate(showFrom)}`;
}

/**
 * Dasselbe für die ruhige Startansicht: Dort stehen keine Zahlen, die etwas
 * zählen — statt „seit 3 Tagen“ also das Datum, geschrieben wie bei den
 * Aufgaben daneben („seit 12.12.“, lib/tasks/calm-due.ts).
 */
export function calmSinceLabel(showFrom: LocalDate, today: LocalDate): string {
  const days = diffDays(showFrom, today);
  if (days <= 0) return "seit heute";
  return days === 1 ? "seit gestern" : `seit ${showFrom.d}.${showFrom.m}.${showFrom.y !== today.y ? showFrom.y : ""}`;
}
