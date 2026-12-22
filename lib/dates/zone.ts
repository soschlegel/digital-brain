/**
 * Kalenderdaten und Zeitzonen ohne Zusatzbibliothek — nur `Intl`.
 *
 * Ein `LocalDate` ist ein Kalendertag ohne Zeitzone ({ y, m, d }, Monat
 * 1–12). Rechnen mit Tagen geschieht über Date.UTC (dort gibt es keine
 * Zeitumstellung). Erst beim Übergang zu einem Zeitpunkt (`zonedToUtc`)
 * kommt die Zeitzone ins Spiel — Sommer-/Winterzeit liefert Intl.
 */

/** Zeitzone der Instanz. Vorbereitet für eine spätere Instanz-Einstellung; heute fest. */
export const DEFAULT_TIME_ZONE = "Europe/Berlin";

export type LocalDate = { y: number; m: number; d: number };
export type LocalTime = { h: number; min: number };

const fmtCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = fmtCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    fmtCache.set(timeZone, f);
  }
  return f;
}

/** Wanduhr-Zeit eines Zeitpunkts in einer Zeitzone. */
export function zonedParts(at: Date, timeZone = DEFAULT_TIME_ZONE): LocalDate & LocalTime & { s: number } {
  const parts: Record<string, number> = {};
  for (const p of formatter(timeZone).formatToParts(at)) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return { y: parts.year, m: parts.month, d: parts.day, h: parts.hour % 24, min: parts.minute, s: parts.second };
}

/** Kalendertag eines Zeitpunkts in der Zeitzone. */
export function zonedDate(at: Date, timeZone = DEFAULT_TIME_ZONE): LocalDate {
  const p = zonedParts(at, timeZone);
  return { y: p.y, m: p.m, d: p.d };
}

/** Versatz der Zeitzone zu UTC in Minuten zum Zeitpunkt `at` (Berlin: +60 bzw. +120). */
export function zoneOffsetMinutes(at: Date, timeZone = DEFAULT_TIME_ZONE): number {
  const p = zonedParts(at, timeZone);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/**
 * Wanduhr-Zeit → Zeitpunkt. Fällt die Zeit in die Lücke der Umstellung auf
 * Sommerzeit (z. B. 02:30), gilt die Zeit danach (03:30); doppelte Zeiten
 * bei der Umstellung auf Winterzeit nehmen das erste Vorkommen (Sommerzeit).
 */
export function zonedToUtc(date: LocalDate, time: LocalTime = { h: 0, min: 0 }, timeZone = DEFAULT_TIME_ZONE): Date {
  const naive = Date.UTC(date.y, date.m - 1, date.d, time.h, time.min);
  // Zwei Versätze ausprobieren: der vor und der nach einer möglichen Umstellung.
  const offA = zoneOffsetMinutes(new Date(naive - 12 * 3600_000), timeZone);
  const offB = zoneOffsetMinutes(new Date(naive + 12 * 3600_000), timeZone);
  const candidates = [...new Set([offA, offB])].map((o) => new Date(naive - o * 60_000));
  const exact = candidates.filter((c) => {
    const p = zonedParts(c, timeZone);
    return p.y === date.y && p.m === date.m && p.d === date.d && p.h === time.h && p.min === time.min;
  });
  if (exact.length > 0) return exact.sort((a, b) => a.getTime() - b.getTime())[0];
  // Lücke: mit dem Versatz VOR der Umstellung rechnen → landet hinter der Lücke.
  return new Date(naive - Math.min(offA, offB) * 60_000);
}

// ---------------------------------------------------------------------------
// Rechnen mit Kalendertagen
// ---------------------------------------------------------------------------

function toUtcMs(d: LocalDate): number {
  return Date.UTC(d.y, d.m - 1, d.d);
}

function fromUtcMs(ms: number): LocalDate {
  const x = new Date(ms);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() };
}

export function addDays(d: LocalDate, days: number): LocalDate {
  return fromUtcMs(toUtcMs(d) + days * 86_400_000);
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Monate addieren; der Tag wird aufs Monatsende begrenzt (31.1. + 1 Monat = 28./29.2.). */
export function addMonths(d: LocalDate, months: number): LocalDate {
  const total = d.y * 12 + (d.m - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return { y, m, d: Math.min(d.d, daysInMonth(y, m)) };
}

/** Wochentag 1 = Montag … 7 = Sonntag (ISO). */
export function isoWeekday(d: LocalDate): number {
  const w = new Date(toUtcMs(d)).getUTCDay();
  return w === 0 ? 7 : w;
}

/** Tage von a nach b (b − a). */
export function diffDays(a: LocalDate, b: LocalDate): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / 86_400_000);
}

export function compareDates(a: LocalDate, b: LocalDate): number {
  return toUtcMs(a) - toUtcMs(b);
}

export function isValidDate(y: number, m: number, d: number): boolean {
  return Number.isInteger(y) && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

/** "2026-11-30" */
export function formatIsoDate(d: LocalDate): string {
  return `${String(d.y).padStart(4, "0")}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
}

/** "22.12.2026" — Datum für Fließtext in der Oberfläche. */
export function formatGermanDate(d: LocalDate): string {
  return `${String(d.d).padStart(2, "0")}.${String(d.m).padStart(2, "0")}.${d.y}`;
}

export function parseIsoDate(s: string): LocalDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return isValidDate(y, mo, d) ? { y, m: mo, d } : null;
}

/** "15:30" */
export function formatTime(t: LocalTime): string {
  return `${String(t.h).padStart(2, "0")}:${String(t.min).padStart(2, "0")}`;
}

export function parseTime(s: string): LocalTime | null {
  const m = /^(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h <= 23 && min <= 59 ? { h, min } : null;
}

const WEEKDAY_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

/** „So, 30.11.“ bzw. mit Jahr, wenn es nicht das Bezugsjahr ist. */
export function formatDateShort(d: LocalDate, refYear?: number): string {
  const base = `${WEEKDAY_SHORT[isoWeekday(d) - 1]}, ${d.d}.${d.m}.`;
  return refYear !== undefined && refYear !== d.y ? `${base}${d.y}` : base;
}
