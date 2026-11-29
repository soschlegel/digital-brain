/**
 * Termin als neutrale Beschreibung und die beiden Wege ohne Berechtigung:
 * vorausgefüllter Google-Kalender-Link und .ics-Datei — reine Funktionen
 * OHNE zod (der Bestätigungsdialog läuft im Browser; zods eval-Probe würde
 * dort die CSP auslösen). Das zod-Schema für die Server-Grenzen steht in
 * ./event.ts. Geprüft in tests/calendar/event.test.ts.
 *
 * Zeiten sind Ortszeit der Zeitzone (Standard Europe/Berlin): Der Link
 * übergibt sie ohne „Z“ samt `ctz`, die .ics-Datei rechnet sie über die
 * Zeitzone in UTC um (Sommer-/Winterzeit richtig, kein VTIMEZONE nötig).
 * Ganztägige Termine haben ein exklusives Ende (Folgetag).
 */
import { addDays, DEFAULT_TIME_ZONE, formatIsoDate, parseIsoDate, parseTime, zonedToUtc, type LocalDate, type LocalTime } from "@/lib/dates/zone";

export const EVENT_TITLE_MAX = 200;
export const EVENT_DESCRIPTION_MAX = 4000;
export const DEFAULT_DURATION_MINUTES = 60;
export const DURATION_MAX_MINUTES = 24 * 60 * 14;

export type CalendarEvent = {
  title: string;
  /** YYYY-MM-DD */
  date: string;
  allDay: boolean;
  /** „HH:MM“, nur ohne `allDay`. */
  startTime?: string;
  durationMinutes: number;
  description: string;
};

/** Prüfung wie das zod-Schema in ./event.ts — für den Browser. */
export function checkEvent(input: { title: string; date: string; allDay: boolean; startTime?: string; durationMinutes?: number; description?: string }): { ok: true; event: CalendarEvent } | { ok: false; error: string } {
  const title = input.title.trim();
  if (!title) return { ok: false, error: "Titel fehlt." };
  if (title.length > EVENT_TITLE_MAX) return { ok: false, error: "Titel ist zu lang." };
  if (!parseIsoDate(input.date)) return { ok: false, error: "Datum fehlt oder ist ungültig." };
  if (!input.allDay && (!input.startTime || !parseTime(input.startTime))) return { ok: false, error: "Uhrzeit fehlt (oder ganztägig wählen)." };
  const d = input.durationMinutes ?? DEFAULT_DURATION_MINUTES;
  if (!Number.isInteger(d) || d < 5 || d > DURATION_MAX_MINUTES) return { ok: false, error: "Dauer ist ungültig." };
  const description = input.description ?? "";
  if (description.length > EVENT_DESCRIPTION_MAX) return { ok: false, error: "Beschreibung ist zu lang." };
  return { ok: true, event: { title, date: input.date, allDay: input.allDay, ...(input.allDay ? {} : { startTime: input.startTime }), durationMinutes: d, description } };
}

type LocalDateTime = { date: LocalDate; time: LocalTime };

/** Beginn und Ende in Ortszeit (ganztägig: Ende = Folgetag, exklusiv). */
export function eventBounds(ev: CalendarEvent): { allDay: true; start: LocalDate; end: LocalDate } | { allDay: false; start: LocalDateTime; end: LocalDateTime } {
  const date = parseIsoDate(ev.date)!;
  if (ev.allDay) return { allDay: true, start: date, end: addDays(date, Math.max(1, Math.round(ev.durationMinutes / 1440)) || 1) };
  const t = parseTime(ev.startTime!)!;
  const total = t.h * 60 + t.min + ev.durationMinutes;
  return {
    allDay: false,
    start: { date, time: t },
    end: { date: addDays(date, Math.floor(total / 1440)), time: { h: Math.floor((total % 1440) / 60), min: total % 60 } },
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
const compactDate = (d: LocalDate) => formatIsoDate(d).replace(/-/g, "");
const compactLocal = (x: LocalDateTime) => `${compactDate(x.date)}T${pad(x.time.h)}${pad(x.time.min)}00`;
const compactUtc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export const GOOGLE_CALENDAR_RENDER = "https://calendar.google.com/calendar/render";

/**
 * Vorausgefüllter Link „Termin anlegen“ im Google Kalender. Öffnet nur eine
 * Seite bei Google (Navigation, kein Abruf durch den Server); angelegt wird
 * erst, wenn die Person dort speichert.
 */
export function googleCalendarUrl(ev: CalendarEvent, timeZone = DEFAULT_TIME_ZONE): string {
  const b = eventBounds(ev);
  const dates = b.allDay ? `${compactDate(b.start)}/${compactDate(b.end)}` : `${compactLocal(b.start)}/${compactLocal(b.end)}`;
  const q = new URLSearchParams({ action: "TEMPLATE", text: ev.title, dates });
  if (ev.description) q.set("details", ev.description);
  if (!b.allDay) q.set("ctz", timeZone);
  return `${GOOGLE_CALENDAR_RENDER}?${q.toString()}`;
}

function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Zeilen nach RFC 5545 auf höchstens 75 Bytes falten (UTF-8, ohne Zeichen zu zerteilen). */
function fold(line: string): string {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  const enc = new TextEncoder(); // auch im Browser (kein Buffer)
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > (out.length === 0 ? 75 : 74)) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** .ics-Datei (ein VEVENT) für beliebige Kalender-Apps. */
export function icsFile(ev: CalendarEvent, opts: { uid: string; now?: Date; url?: string; timeZone?: string }): string {
  const tz = opts.timeZone ?? DEFAULT_TIME_ZONE;
  const b = eventBounds(ev);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Digital Brain//Termine//DE",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${opts.uid.replace(/[^\w.@-]/g, "")}`,
    `DTSTAMP:${compactUtc(opts.now ?? new Date())}`,
    ...(b.allDay
      ? [`DTSTART;VALUE=DATE:${compactDate(b.start)}`, `DTEND;VALUE=DATE:${compactDate(b.end)}`]
      : [`DTSTART:${compactUtc(zonedToUtc(b.start.date, b.start.time, tz))}`, `DTEND:${compactUtc(zonedToUtc(b.end.date, b.end.time, tz))}`]),
    `SUMMARY:${icsEscape(ev.title)}`,
    ...(ev.description ? [`DESCRIPTION:${icsEscape(ev.description)}`] : []),
    ...(opts.url ? [`URL:${opts.url.replace(/[\r\n]/g, "")}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** Dateiname für den Download („2026-11-30 Besuch Eltern.ics“), ohne problematische Zeichen. */
export function icsFileName(ev: Pick<CalendarEvent, "title" | "date">): string {
  const t = ev.title.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Termin";
  return `${ev.date} ${t}.ics`;
}

/** Beginn/Ende als Zeitpunkte bzw. Tage — für die Calendar-API (Weg 2). */
export function eventApiTimes(ev: CalendarEvent, timeZone = DEFAULT_TIME_ZONE) {
  const b = eventBounds(ev);
  if (b.allDay) return { start: { date: formatIsoDate(b.start) }, end: { date: formatIsoDate(b.end) } };
  const iso = (x: LocalDateTime) => `${formatIsoDate(x.date)}T${pad(x.time.h)}:${pad(x.time.min)}:00`;
  return { start: { dateTime: iso(b.start), timeZone }, end: { dateTime: iso(b.end), timeZone } };
}
