/**
 * Zeitangaben in deutschem Text erkennen — regelbasiert, ohne Sprachmodell,
 * relativ zu einem Bezugszeitpunkt in einer Zeitzone (Standard
 * Europe/Berlin). Grundsatz: **lieber nichts erkennen als falsch.**
 * Regeln und bewusste Lücken: docs/komponenten/kalender.md.
 *
 * Ablauf je Zeile:
 *  1. Bausteine finden: Tagesangaben (heute, morgen, Wochentage, 12.3.,
 *     12. März, 2027-03-12, in 3 Tagen, nächste Woche, Ende des Monats) und
 *     Uhrzeiten (15 Uhr, 15:30, halb 4 nachmittags, von 14 bis 16 Uhr).
 *     Davor stehende Wörter wie „am“, „um“, „bis“, „spätestens“ gehören
 *     dazu („bis …“ = Frist).
 *  2. Benachbarte Bausteine verbinden (Tag + Uhrzeit, Wochentag + Datum).
 *  3. Verwerfen, was nach Vergangenheit klingt („war“, „letzten Montag“,
 *     „Stand vom“), was vor dem Bezugstag liegt (ohne Jahr: bis zu
 *     `RECENT_PAST_DAYS` davor, statt ins nächste Jahr zu rollen) und was mehrdeutig ist (3 Uhr ohne
 *     „nachmittags“, halb 4 ohne Tageszeit, Uhrzeit ohne Tag, die am
 *     Bezugstag schon vorbei ist).
 *  4. Titel bilden: die Zeile ohne die Zeitangabe(n) und ohne Markdown-
 *     Listenzeichen („Morgen Besuch Eltern“ → „Besuch Eltern“).
 *
 * Codeblöcke und Inline-Code werden übergangen.
 *
 * **Regel geändert?** Notizen rechnen bei jedem Aufruf neu, Fälligkeiten
 * zieht `tasks.backfill` nach. Dateien und Links aber speichern ihre Termine:
 * Dafür `RULES_VERSION` in lib/insights/analyze.ts erhöhen, sonst bleiben die
 * alten Ergebnisse stehen (Wächter: tests/insights/rules-version.test.ts).
 */
import {
  addDays,
  addMonths,
  compareDates,
  daysInMonth,
  DEFAULT_TIME_ZONE,
  diffDays,
  formatIsoDate,
  formatTime,
  isoWeekday,
  isValidDate,
  zonedParts,
  type LocalDate,
  type LocalTime,
} from "./zone";

export type DateHit = {
  /** Position der Textstelle im übergebenen Text (für Hervorhebung). */
  start: number;
  end: number;
  /** Erkannte Textstelle wie geschrieben, z. B. „Morgen“, „am 12.3. um 15 Uhr“. */
  text: string;
  /** Kalendertag (YYYY-MM-DD, Ortszeit der Zeitzone). */
  date: string;
  /** Uhrzeit „HH:MM“, falls angegeben. */
  startTime?: string;
  /** Endzeit bei Zeiträumen („von 14 bis 16 Uhr“). */
  endTime?: string;
  /** Ganztägig (keine Uhrzeit erkannt). */
  allDay: boolean;
  /** Frist („bis Freitag“, „spätestens am 3.12.“). */
  deadline: boolean;
  /** Ungefähre Angabe: „nächste Woche“ (= deren Montag), Tageszeit ohne Uhrzeit („morgen Abend“). */
  approximate: boolean;
  /** Rest der Zeile ohne die Zeitangabe(n) — Vorschlag für den Termintitel. */
  title: string;
};

export type FindDatesOptions = {
  /** Bezugszeitpunkt für „heute“, „morgen“ usw. — wann der Text entstand. */
  reference: Date;
  timeZone?: string;
  /** Höchstzahl der Treffer (Standard 20). */
  max?: number;
};

// ---------------------------------------------------------------------------
// Wörter
// ---------------------------------------------------------------------------

const L = "(?<![\\p{L}\\p{N}_])";
/** Wortende; auch kein Bindestrich-Kompositum („Montag-Meeting“, „morgen-Routine“). */
const R = "(?![\\p{L}\\p{N}_]|-\\p{L})";

const WEEKDAYS: Record<string, number> = {
  montag: 1,
  dienstag: 2,
  mittwoch: 3,
  donnerstag: 4,
  freitag: 5,
  samstag: 6,
  sonnabend: 6,
  sonntag: 7,
  mo: 1,
  di: 2,
  mi: 3,
  do: 4,
  fr: 5,
  sa: 6,
  so: 7,
};
const WD_LONG = "montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag";
const WD_ANY = `${WD_LONG}|mo|di|mi|do|fr|sa|so`;

const MONTHS: Array<[string, number]> = [
  ["januar", 1],
  ["jänner", 1],
  ["jaenner", 1],
  ["februar", 2],
  ["märz", 3],
  ["maerz", 3],
  ["april", 4],
  ["mai", 5],
  ["juni", 6],
  ["juli", 7],
  ["august", 8],
  ["september", 9],
  ["oktober", 10],
  ["november", 11],
  ["dezember", 12],
  ["jan", 1],
  ["feb", 2],
  ["mär", 3],
  ["mrz", 3],
  ["apr", 4],
  ["jun", 6],
  ["jul", 7],
  ["aug", 8],
  ["sept", 9],
  ["sep", 9],
  ["okt", 10],
  ["nov", 11],
  ["dez", 12],
];
const MONTH_MAP = new Map(MONTHS);
const MONTH_ALT = MONTHS.map(([n]) => n).join("|");

const NUMBER_WORDS: Record<string, number> = {
  ein: 1,
  eine: 1,
  einem: 1,
  einer: 1,
  eins: 1,
  zwei: 2,
  drei: 3,
  vier: 4,
  fünf: 5,
  fuenf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
  elf: 11,
  zwölf: 12,
  zwoelf: 12,
  vierzehn: 14,
};
const NUM_ALT = "\\d{1,3}|einem|einer|ein|eine|zwei|drei|vier|fünf|fuenf|sechs|sieben|acht|neun|zehn|elf|zwölf|zwoelf|vierzehn";
const HALB_ALT = "\\d{1,2}|eins|zwei|drei|vier|fünf|fuenf|sechs|sieben|acht|neun|zehn|elf|zwölf|zwoelf";

/** Tageszeit-Wörter: vormittags (am) bzw. nachmittags/abends (pm). */
type Daytime = "am" | "noon" | "pm" | "night";
const DAYTIME_WORD = "früh|frueh|morgen|vormittag|mittag|nachmittag|abend|nacht";
const DAYTIME_ADV = "morgens|früh|frueh|vormittags|mittags|nachmittags|abends|nachts";

function daytimeOf(word: string | undefined): Daytime | null {
  if (!word) return null;
  const w = word.toLowerCase();
  if (/^(früh|frueh|morgen|morgens|vormittag|vormittags)$/.test(w)) return "am";
  if (/^(mittag|mittags)$/.test(w)) return "noon";
  if (/^(nacht|nachts)$/.test(w)) return "night";
  return "pm";
}

/** Wörter vor „morgen“, die es zum Nomen machen („Guten Morgen“, „am Morgen“). */
const MORGEN_NOUN_BEFORE = new Set([
  "guten",
  "schönen",
  "schoenen",
  "am",
  "jeden",
  "den",
  "der",
  "dem",
  "des",
  "ein",
  "einen",
  "einem",
  "eines",
  "frühen",
  "fruehen",
  "nächsten",
  "naechsten",
  "diesen",
  "dieser",
  "diesem",
  "heute",
  "gestern",
  "vorgestern",
]);

/** Wörter direkt davor, die auf Vergangenheit oder „seit“ deuten. */
const PAST_BEFORE = new Set([
  "letzten",
  "letzte",
  "letzter",
  "letztes",
  "vorigen",
  "vorige",
  "voriger",
  "vergangenen",
  "vergangene",
  "vergangener",
  "seit",
  "vor",
  "gestern",
  "vorgestern",
]);

/**
 * Wörter direkt vor einer Angabe ohne „bis“/„spätestens“, die einen
 * zurückliegenden Stand nennen: „Stand vom 2.12.“, „geklärt (16.12.)“,
 * „erledigt am 3.1.“. Als Frist bleiben sie erkannt („erledigt bis Freitag“).
 */
const PAST_SIGNAL_BEFORE = new Set(["stand", "geklärt", "geklaert", "erledigt", "abgeschlossen", "abgehakt"]);

/** Vergangenheitsformen im selben Satz → keine Treffer in diesem Satz. */
const PAST_WORDS =
  /(?<![\p{L}])(war|waren|warst|wart|hatte|hatten|hattest|gewesen|wurde|wurden|ging|gingen|kam|kamen|gestern|vorgestern)(?![\p{L}])/iu;

// ---------------------------------------------------------------------------
// Bausteine
// ---------------------------------------------------------------------------

type DayAtom = {
  kind: "day";
  start: number;
  end: number;
  date: LocalDate;
  approximate: boolean;
  daytime: Daytime | null;
  /** Nur Wochentag ohne Zusatz — darf sich mit einem folgenden Datum verbinden. */
  weekdayOnly?: number;
  /** Ausdrückliches Datum (Zahlen/Monatsname). */
  explicit?: boolean;
  deadline: boolean;
};

type TimeAtom = {
  kind: "time";
  start: number;
  end: number;
  /** Stunde, wie geschrieben (0–23). */
  h: number;
  min: number;
  endH?: number;
  endMin?: number;
  /** Stunde 1–6 bzw. „halb …“: ohne Tageszeit mehrdeutig. */
  needsDaytime: boolean;
  daytime: Daytime | null;
  deadline: boolean;
};

/** Widersprüchliche Angabe („Freitag, 28.11.“ an einem Samstag): blockiert alles, was sie überlappt. */
type VetoAtom = { kind: "veto"; start: number; end: number; deadline: boolean };

type Atom = DayAtom | TimeAtom | VetoAtom;

type Ctx = {
  ref: LocalDate;
  refTime: LocalTime;
  /** Text direkt hinter einem `@` (`findDateAtStart`): ausdrücklich gemeint, darf auch vorbei sein. */
  marked?: boolean;
};

function lastWordBefore(line: string, index: number): string {
  const m = /([\p{L}]+)[^\p{L}\p{N}]*$/u.exec(line.slice(Math.max(0, index - 40), index));
  return m ? m[1].toLowerCase() : "";
}

function nextWeekday(ref: LocalDate, target: number, mode: "next" | "this" | "afterNext"): LocalDate {
  const delta = (target - isoWeekday(ref) + 7) % 7;
  if (mode === "this") return addDays(ref, delta);
  const d = delta === 0 ? 7 : delta;
  return addDays(ref, mode === "afterNext" ? d + 7 : d);
}

/**
 * Ein Datum ohne Jahr, dessen letztes Vorkommen höchstens so viele Tage vor
 * dem Bezugstag liegt, ist **kürzlich vergangen** — kein Treffer statt eines
 * Termins in einem Jahr. „geklärt (16.12.)“ am 18.12. geschrieben meint den
 * 16.12. dieses Jahres, nicht den des nächsten; „am 12.3.“ im Dezember
 * geschrieben (über 9 Monate zurück) meint weiter den nächsten 12. März.
 * Ein Vierteljahr: Rückblicke ohne Jahr („Gespräch am 1.10.“) reichen selten
 * weiter zurück, Planungen ohne Jahr selten weiter als neun Monate voraus.
 */
export const RECENT_PAST_DAYS = 90;

/**
 * Datum ohne Jahr: das nächste Vorkommen ab dem Bezugstag (29.2.: im
 * nächsten Schaltjahr) — außer es lag kurz zuvor (`RECENT_PAST_DAYS`), dann
 * null. Gilt über den Jahreswechsel: Bezug 3.1. und „28.12.“ → vor 6 Tagen.
 */
function rollYear({ ref, marked }: Ctx, m: number, d: number): LocalDate | null {
  for (let y = ref.y; y >= ref.y - 8; y--) {
    if (!isValidDate(y, m, d)) continue;
    const c = { y, m, d };
    if (compareDates(c, ref) >= 0) continue;
    if (diffDays(c, ref) <= RECENT_PAST_DAYS) return marked ? c : null;
    break;
  }
  for (let y = ref.y; y <= ref.y + 8; y++) {
    if (!isValidDate(y, m, d)) continue;
    const c = { y, m, d };
    if (compareDates(c, ref) >= 0) return c;
  }
  return null;
}

function explicitDate(ctx: Ctx, d: number, m: number, yearText: string | undefined): LocalDate | null {
  if (yearText === undefined) return rollYear(ctx, m, d);
  const y = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
  if (!isValidDate(y, m, d)) return null;
  const c = { y, m, d };
  return ctx.marked || compareDates(c, ctx.ref) >= 0 ? c : null; // ausdrücklich vergangen → nichts
}

function numberWord(s: string): number {
  return /^\d+$/.test(s) ? Number(s) : (NUMBER_WORDS[s.toLowerCase()] ?? NaN);
}

function re(src: string): RegExp {
  return new RegExp(src, "giu");
}

const P = {
  rel: re(`${L}(übermorgen|uebermorgen|morgen|heute)(?:\\s*(${DAYTIME_WORD})(?![\\p{L}]))?${R}`),
  weekday: re(
    `${L}(?:(nächsten|nächster|nächste|naechsten|naechster|naechste|kommenden|kommender|kommende|diesen|dieser|diese|übernächsten|uebernaechsten)\\s+)?(${WD_LONG})(${DAYTIME_WORD})?(?:\\s+(${DAYTIME_WORD})(?![\\p{L}]))?${R}`,
  ),
  numeric: re(`(?<![\\p{L}\\p{N}.,:/-])(?:(${WD_ANY})\\.?,?\\s+)?(\\d{1,2})\\.\\s?(\\d{1,2})\\.(?:(\\d{4}|\\d{2})|\\s(\\d{4}))?(?![\\p{N}]|[.,:/-]\\p{N})`),
  iso: re(`(?<![\\p{L}\\p{N}.:/-])(\\d{4})-(\\d{2})-(\\d{2})(?![\\p{N}]|-\\p{N})`),
  monthName: re(`(?<![\\p{L}\\p{N}.,])(?:(${WD_ANY})\\.?,?\\s+)?(\\d{1,2})\\.?\\s*(${MONTH_ALT})\\.?(?:\\s+(\\d{4}))?${R}`),
  relative: re(`${L}in\\s+(${NUM_ALT})\\s+(tag|tagen|woche|wochen|monat|monaten)${R}`),
  week: re(`${L}(nächste|nächsten|nächster|naechste|naechsten|naechster|kommende|kommenden|kommender|übernächste|übernächsten|uebernaechste|uebernaechsten)\\s+woche${R}`),
  monthEnd: re(`${L}(?:ende\\s+(?:des|dieses|diesen)\\s+monats|monatsende|ende\\s+(?:des\\s+)?(nächsten|naechsten|kommenden)\\s+monats)${R}`),
  rangeUhr: re(`(?<![\\p{L}\\p{N}.:,])(?:(von|zwischen)\\s+)?([01]?\\d|2[0-3])(?:[:.]([0-5]\\d))?\\s*(?:uhr\\s*)?(bis|-|–|—|und)\\s*([01]?\\d|2[0-3])(?:[:.]([0-5]\\d))?\\s*uhr${R}`),
  rangeColon: re(`(?<![\\p{L}\\p{N}.:,])(?:(von|zwischen)\\s+)?([01]?\\d|2[0-3]):([0-5]\\d)\\s*(?:uhr\\s*)?(bis|-|–|—|und)\\s*([01]?\\d|2[0-3]):([0-5]\\d)(?:\\s*uhr)?(?![\\p{L}\\p{N}]|:\\d)`),
  timeUhr: re(`(?<![\\p{L}\\p{N}.:,])([01]?\\d|2[0-3])(?:[:.]([0-5]\\d))?\\s*uhr(?:\\s+([0-5]\\d)(?![\\p{N}]))?(?:\\s+(${DAYTIME_ADV}))?${R}`),
  timeColon: re(`(?<![\\p{L}\\p{N}.:,])([01]?\\d|2[0-3]):([0-5]\\d)(?![\\p{N}]|:\\d)(?:\\s+(${DAYTIME_ADV})${R})?`),
  halb: re(`${L}halb\\s+(${HALB_ALT})(?:\\s+uhr)?(?:\\s+(${DAYTIME_ADV}))?${R}`),
};

/** „am“, „um“, „bis“, „spätestens“ … unmittelbar davor gehören zur Angabe. */
const PREFIX_WORDS =
  "bis\\s+spätestens(?:\\s+(?:zum|zur|am))?|bis\\s+spaetestens(?:\\s+(?:zum|zur|am))?|bis(?:\\s+(?:zum|zur|am))?|spätestens(?:\\s+(?:am|bis(?:\\s+zum)?))?|spaetestens(?:\\s+(?:am|bis(?:\\s+zum)?))?|ab(?:\\s+dem)?|am|vom|zum|den|in\\s+der|um|gegen";
const PREFIX = new RegExp(`(?<![\\p{L}\\p{N}])(${PREFIX_WORDS})\\s+$`, "iu");
const LEADING_PREFIX = new RegExp(`^(?:${PREFIX_WORDS})\\s+`, "iu");

/** Länge der Vorsatzwörter am Anfang einer erkannten Textstelle („bis zum 3.1.“ → 8), sonst 0. */
export function datePrefixLength(hitText: string): number {
  return LEADING_PREFIX.exec(hitText)?.[0].length ?? 0;
}

/** Vorsatzwörter am Ende von `before` (direkt vor einer Zeitangabe): Länge samt Leerraum und ob sie eine Frist meinen. */
export function datePrefixBefore(before: string): { length: number; deadline: boolean } {
  const m = PREFIX.exec(before.slice(-40));
  if (!m) return { length: 0, deadline: false };
  const word = m[1].toLowerCase();
  return { length: m[0].length, deadline: word.startsWith("bis") || word.startsWith("spät") || word.startsWith("spaet") };
}

function applyPrefix(line: string, atom: Atom): Atom {
  const p = datePrefixBefore(line.slice(Math.max(0, atom.start - 40), atom.start));
  return p.length ? { ...atom, start: atom.start - p.length, deadline: atom.deadline || p.deadline } : atom;
}

/**
 * Nur hinter einem `@`, am Anfang: Schreibweisen, die ohne Markierung zu
 * unsicher wären. „@27.12“ ohne Schlusspunkt (sonst eine Dezimalzahl) und der
 * bloße Monat („@August“): sein Erster, im laufenden Monat dessen letzter Tag.
 */
function collectMarkedDays(line: string, ctx: Ctx, day: (start: number, end: number, date: LocalDate | null, extra?: Partial<DayAtom>) => void): void {
  const short = /^(\d{1,2})\.(\d{1,2})(?![\p{L}\p{N}.]|[,:/-]\p{N})/u.exec(line);
  if (short) day(0, short[0].length, explicitDate(ctx, Number(short[1]), Number(short[2]), undefined), { explicit: true });
  const month = MARKED_MONTH.exec(line);
  if (month) {
    const m = MONTH_MAP.get(month[1].toLowerCase())!;
    const y = month[2] ? Number(month[2]) : m < ctx.ref.m ? ctx.ref.y + 1 : ctx.ref.y;
    const running = y === ctx.ref.y && m === ctx.ref.m;
    day(0, month[0].length, { y, m, d: running ? daysInMonth(y, m) : 1 }, { approximate: true });
  }
}

/** Nur ausgeschriebene Monate: „@Jan“ ist eher eine Person. */
const MARKED_MONTH = new RegExp(`^(${MONTHS.map(([n]) => n).filter((n) => n.length > 4 || n === "märz" || n === "juni" || n === "juli" || n === "mai").join("|")})(?:\\s+(\\d{4}))?${R}`, "iu");

function collectAtoms(line: string, ctx: Ctx): Atom[] {
  const atoms: Atom[] = [];
  const day = (start: number, end: number, date: LocalDate | null, extra: Partial<DayAtom> = {}) => {
    if (date) atoms.push({ kind: "day", start, end, date, approximate: false, daytime: null, deadline: false, ...extra });
  };

  for (const m of line.matchAll(P.rel)) {
    const word = m[1].toLowerCase();
    if (word === "morgen" && MORGEN_NOUN_BEFORE.has(lastWordBefore(line, m.index))) continue;
    const offset = word === "heute" ? 0 : word === "morgen" ? 1 : 2;
    const dt = daytimeOf(m[2]);
    day(m.index, m.index + m[0].length, addDays(ctx.ref, offset), { daytime: dt, approximate: dt !== null });
  }
  for (const m of line.matchAll(P.weekday)) {
    const mod = (m[1] ?? "").toLowerCase();
    const wd = WEEKDAYS[m[2].toLowerCase()];
    const mode = mod.startsWith("dies") ? "this" : mod.startsWith("über") || mod.startsWith("ueber") ? "afterNext" : "next";
    const dt = daytimeOf(m[3] ?? m[4]);
    day(m.index, m.index + m[0].length, nextWeekday(ctx.ref, wd, mode), {
      daytime: dt,
      approximate: dt !== null,
      weekdayOnly: !mod && !dt ? wd : undefined,
    });
  }
  const withWeekday = (wdText: string | undefined, date: LocalDate | null): LocalDate | null => {
    if (!date || !wdText) return date;
    return WEEKDAYS[wdText.toLowerCase()] === isoWeekday(date) ? date : null; // Widerspruch → nichts
  };
  for (const m of line.matchAll(P.numeric)) {
    const d = Number(m[2]);
    const mo = Number(m[3]);
    const year = m[4] ?? m[5];
    // Zweistellige „Jahre“ nach „Version“ o. ä. sind Versionsnummern (1.2.30).
    if (year?.length === 2 && /^(version|v|release|update|stand)$/.test(lastWordBefore(line, m.index))) continue;
    const date = explicitDate(ctx, d, mo, year);
    if (date && m[1] && !withWeekday(m[1], date)) atoms.push({ kind: "veto", start: m.index, end: m.index + m[0].length, deadline: false });
    day(m.index, m.index + m[0].length, withWeekday(m[1], date), { explicit: true });
  }
  for (const m of line.matchAll(P.iso)) {
    const date = explicitDate(ctx, Number(m[3]), Number(m[2]), m[1]);
    day(m.index, m.index + m[0].length, date, { explicit: true });
  }
  for (const m of line.matchAll(P.monthName)) {
    const mo = MONTH_MAP.get(m[3].toLowerCase());
    if (!mo) continue;
    const date = explicitDate(ctx, Number(m[2]), mo, m[4]);
    if (date && m[1] && !withWeekday(m[1], date)) atoms.push({ kind: "veto", start: m.index, end: m.index + m[0].length, deadline: false });
    day(m.index, m.index + m[0].length, withWeekday(m[1], date), { explicit: true });
  }
  for (const m of line.matchAll(P.relative)) {
    const n = numberWord(m[1]);
    if (!Number.isFinite(n) || n < 1 || n > 366) continue;
    const unit = m[2].toLowerCase();
    const date = unit.startsWith("tag") ? addDays(ctx.ref, n) : unit.startsWith("woche") ? addDays(ctx.ref, 7 * n) : addMonths(ctx.ref, n);
    day(m.index, m.index + m[0].length, date);
  }
  for (const m of line.matchAll(P.week)) {
    const afterNext = /^(über|ueber)/i.test(m[1]);
    const monday = addDays(ctx.ref, 8 - isoWeekday(ctx.ref) + (afterNext ? 7 : 0));
    day(m.index, m.index + m[0].length, monday, { approximate: true });
  }
  for (const m of line.matchAll(P.monthEnd)) {
    const base = m[1] ? addMonths({ ...ctx.ref, d: 1 }, 1) : ctx.ref;
    day(m.index, m.index + m[0].length, { y: base.y, m: base.m, d: daysInMonth(base.y, base.m) });
  }

  if (ctx.marked) collectMarkedDays(line, ctx, day);

  const time = (start: number, end: number, t: Omit<TimeAtom, "kind" | "start" | "end" | "deadline">) => {
    // „03:30“ hinter einem `@` ist die 24-Stunden-Schreibweise, nicht mehrdeutig.
    const needsDaytime = t.needsDaytime && !(ctx.marked && /^0\d/.test(line.slice(start, end)));
    atoms.push({ kind: "time", start, end, deadline: false, ...t, needsDaytime });
  };
  for (const pattern of [P.rangeUhr, P.rangeColon]) {
    for (const m of line.matchAll(pattern)) {
      const conj = m[4].toLowerCase();
      const opener = (m[1] ?? "").toLowerCase();
      if (conj === "und" && opener !== "zwischen") continue;
      if (opener === "zwischen" && conj !== "und") continue;
      const h = Number(m[2]);
      const min = Number(m[3] ?? 0);
      const endH = Number(m[5]);
      const endMin = Number(m[6] ?? 0);
      if (endH * 60 + endMin <= h * 60 + min) continue;
      time(m.index, m.index + m[0].length, { h, min, endH, endMin, needsDaytime: h >= 1 && h <= 6, daytime: null });
    }
  }
  for (const m of line.matchAll(P.timeUhr)) {
    const h = Number(m[1]);
    const min = Number(m[2] ?? m[3] ?? 0);
    time(m.index, m.index + m[0].length, { h, min, needsDaytime: h >= 1 && h <= 6, daytime: daytimeOf(m[4]) });
  }
  for (const m of line.matchAll(P.timeColon)) {
    const h = Number(m[1]);
    time(m.index, m.index + m[0].length, { h, min: Number(m[2]), needsDaytime: h >= 1 && h <= 6, daytime: daytimeOf(m[3]) });
  }
  for (const m of line.matchAll(P.halb)) {
    const n = numberWord(m[1]);
    if (!Number.isFinite(n) || n < 1 || n > 12) continue;
    // „halb 4“ = 3:30 — ohne Tageszeit nie eindeutig.
    time(m.index, m.index + m[0].length, { h: n - 1 === 0 ? 12 : n - 1, min: 30, needsDaytime: true, daytime: daytimeOf(m[2]) });
  }
  return atoms.map((a) => applyPrefix(line, a));
}

/** Überlappungen auflösen: längere zuerst, bei Gleichstand die frühere. */
function dropOverlaps(atoms: Atom[]): Atom[] {
  const sorted = [...atoms].sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: Atom[] = [];
  for (const a of sorted) if (!kept.some((k) => a.start < k.end && k.start < a.end)) kept.push(a);
  return kept.sort((a, b) => a.start - b.start);
}

/** Uhrzeit mit Tageszeit auflösen; null = mehrdeutig. */
function resolveHour(h: number, daytime: Daytime | null, needsDaytime: boolean): number | null {
  if (!daytime) return needsDaytime ? null : h;
  if (h > 12) return h; // 24-Stunden-Angabe ist eindeutig
  if (daytime === "am") return h === 12 ? 0 : h;
  if (daytime === "noon") return h === 12 ? 12 : h <= 3 ? h + 12 : needsDaytime ? null : h;
  if (daytime === "night") return h === 12 ? 0 : h <= 5 ? h : h + 12;
  return h === 12 ? 12 : h + 12;
}

type Combined = { start: number; end: number; day: DayAtom | null; time: TimeAtom | null };

function combine(line: string, atoms: Array<DayAtom | TimeAtom>): Combined[] {
  const out: Combined[] = [];
  const gapOk = (a: { end: number }, b: { start: number }, extra?: RegExp) => {
    const gap = line.slice(a.end, b.start);
    return /^[\s,]*$/.test(gap) || (extra?.test(gap) ?? false);
  };
  for (let i = 0; i < atoms.length; i++) {
    const a = atoms[i];
    const b = atoms[i + 1];
    if (a.kind === "day" && b?.kind === "day" && gapOk(a, b, /^[\s,]*den\s+$/i)) {
      // „Freitag, 12.3.“ / „Freitag, den 12.3.“ — Wochentag muss passen.
      const wd = a.weekdayOnly ?? b.weekdayOnly;
      const exp = a.explicit ? a : b.explicit ? b : null;
      if (wd !== undefined && exp) {
        i++;
        if (isoWeekday(exp.date) !== wd) continue; // Widerspruch → beides verwerfen
        const merged: DayAtom = { ...exp, start: a.start, end: b.end, deadline: a.deadline || b.deadline };
        const c = atoms[i + 1];
        if (c?.kind === "time" && gapOk(merged, c)) {
          out.push({ start: merged.start, end: c.end, day: merged, time: c });
          i++;
        } else out.push({ start: merged.start, end: merged.end, day: merged, time: null });
        continue;
      }
    }
    if (a.kind === "day" && b?.kind === "time" && gapOk(a, b)) {
      out.push({ start: a.start, end: b.end, day: a, time: b });
      i++;
    } else if (a.kind === "time" && b?.kind === "day" && gapOk(a, b)) {
      out.push({ start: a.start, end: b.end, day: b, time: a });
      i++;
    } else if (a.kind === "day") out.push({ start: a.start, end: a.end, day: a, time: null });
    else out.push({ start: a.start, end: a.end, day: null, time: a });
  }
  return out;
}

/** Satzgrenzen der Zeile (für die Prüfung auf Vergangenheit). */
function clauseOf(line: string, start: number, end: number): string {
  const bounds: number[] = [];
  for (const m of line.matchAll(/[!?;]|(?<=\p{L}{3})\.(?=\s|$)/gu)) bounds.push(m.index);
  let from = 0;
  let to = line.length;
  for (const b of bounds) {
    if (b < start) from = b + 1;
    else if (b >= end) {
      to = b;
      break;
    }
  }
  return line.slice(from, start) + " " + line.slice(end, to);
}

const LINE_PREFIX = /^\s*(?:>\s*)*(?:#{1,6}\s+)?(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?/;
const EDGE_WORDS = /^(?:am|um|ab|bis|von|vom|und|zum|den|dann|noch)$/i;

/** Titel: Zeile ohne Zeitangaben, Listenzeichen, Hervorhebungen und Füllwörter am Rand. */
export function cleanTitle(line: string, spans: ReadonlyArray<{ start: number; end: number }>): string {
  let s = "";
  let pos = 0;
  for (const sp of [...spans].sort((a, b) => a.start - b.start)) {
    s += line.slice(pos, Math.max(pos, sp.start)) + " ";
    pos = Math.max(pos, sp.end);
  }
  s += line.slice(pos);
  s = s.replace(LINE_PREFIX, "").replace(/\*\*|__|~~|`/g, "").replace(/(^|\s)@(?=\s|$)/g, "$1").replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").trim();
  for (let guard = 0; guard < 10; guard++) {
    const before = s;
    s = s.replace(/^[\s,;:–—\-/.]+|[\s,;:–—\-/]+$/g, "");
    const words = s.split(" ");
    if (words.length > 1 && EDGE_WORDS.test(words[0])) words.shift();
    if (words.length > 1 && EDGE_WORDS.test(words[words.length - 1])) words.pop();
    s = words.join(" ");
    if (s === before) break;
  }
  return s.slice(0, 200);
}

/** Codeblöcke (```/~~~) und Inline-Code durch Leerzeichen ersetzen — Positionen bleiben gleich. */
export function maskCode(text: string): string {
  const lines = text.split("\n");
  let fence: string | null = null;
  const out = lines.map((line) => {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^\s{0,3}[`~]+\s*$/.test(line)) fence = null;
      return " ".repeat(line.length);
    }
    if (f) {
      fence = f[1];
      return " ".repeat(line.length);
    }
    return line.replace(/(`+)[^`]*?\1/g, (m) => " ".repeat(m.length));
  });
  return out.join("\n");
}

function lineHits(line: string, offset: number, ctx: Ctx): DateHit[] {
  const all = collectAtoms(line, ctx);
  const vetoes = all.filter((a) => a.kind === "veto");
  const atoms = dropOverlaps(all.filter((a) => a.kind !== "veto" && !vetoes.some((v) => a.start < v.end && v.start < a.end))).filter(
    (a): a is DayAtom | TimeAtom => {
      if (a.kind === "veto") return false;
      const before = lastWordBefore(line, a.start);
      return !PAST_BEFORE.has(before) && (a.deadline || !PAST_SIGNAL_BEFORE.has(before));
    },
  );
  const combined = combine(line, atoms);
  const accepted: Array<Combined & { date: LocalDate; startT?: LocalTime; endT?: LocalTime; approximate: boolean; deadline: boolean }> = [];
  for (const c of combined) {
    if (!ctx.marked && PAST_WORDS.test(clauseOf(line, c.start, c.end))) continue;
    let date: LocalDate;
    let startT: LocalTime | undefined;
    let endT: LocalTime | undefined;
    let approximate = c.day?.approximate ?? false;
    if (c.time) {
      const dt = c.time.daytime ?? c.day?.daytime ?? null;
      const h = resolveHour(c.time.h, dt, c.time.needsDaytime);
      if (h !== null) {
        startT = { h, min: c.time.min };
        if (c.time.endH !== undefined) {
          const eh = c.time.endH < h && c.time.endH + 12 <= 23 ? c.time.endH + 12 : c.time.endH; // „von 3 bis 5 Uhr nachmittags“
          if (eh * 60 + (c.time.endMin ?? 0) > h * 60 + c.time.min) endT = { h: eh, min: c.time.endMin ?? 0 };
        }
        approximate = false;
      }
    }
    if (c.day) date = c.day.date;
    else {
      // Uhrzeit ohne Tag: nur als „heute“ des Bezugstags und nur, wenn sie noch bevorsteht.
      if (!startT) continue;
      if (!ctx.marked && startT.h * 60 + startT.min <= ctx.refTime.h * 60 + ctx.refTime.min) continue;
      date = ctx.ref;
    }
    if (!ctx.marked && compareDates(date, ctx.ref) < 0) continue;
    accepted.push({ ...c, date, startT, endT, approximate, deadline: Boolean(c.day?.deadline || c.time?.deadline) });
  }
  const spans = accepted.map((a) => ({ start: a.start, end: a.end }));
  const title = cleanTitle(line, spans);
  return accepted.map((a) => ({
    start: offset + a.start,
    end: offset + a.end,
    text: line.slice(a.start, a.end),
    date: formatIsoDate(a.date),
    ...(a.startT ? { startTime: formatTime(a.startT) } : {}),
    ...(a.endT ? { endTime: formatTime(a.endT) } : {}),
    allDay: !a.startT,
    deadline: a.deadline,
    approximate: a.approximate,
    title,
  }));
}

function contextOf(opts: FindDatesOptions): Ctx {
  const p = zonedParts(opts.reference, opts.timeZone ?? DEFAULT_TIME_ZONE);
  return { ref: { y: p.y, m: p.m, d: p.d }, refTime: { h: p.h, min: p.min } };
}

/**
 * Alle erkannten Zeitangaben eines Textes (mehrzeilig, Markdown), in
 * Textreihenfolge. Vergangenes (vor dem Bezugstag) und Mehrdeutiges fehlt.
 */
export function findDates(text: string, opts: FindDatesOptions): DateHit[] {
  const ctx = contextOf(opts);
  const masked = maskCode(text);
  const out: DateHit[] = [];
  let offset = 0;
  for (const line of masked.split("\n")) {
    if (line.trim()) {
      for (const h of lineHits(line, offset, ctx)) {
        // Text aus dem Original (Maskierung betrifft nur Code).
        out.push({ ...h, text: text.slice(h.start, h.end) });
      }
    }
    offset += line.length + 1;
    if (out.length >= (opts.max ?? 20)) break;
  }
  return out.slice(0, opts.max ?? 20);
}

/** Erste Zeitangabe einer einzelnen Zeile (z. B. Fälligkeit einer Aufgabe) oder null. */
export function findFirstDate(line: string, opts: FindDatesOptions): DateHit | null {
  return findDates(line.replace(/\n/g, " "), { ...opts, max: 1 })[0] ?? null;
}

/**
 * Zeitangabe, die genau am Anfang von `text` steht — für den Text hinter
 * einem `@` (Fälligkeit einer Aufgabe, lib/tasks/due.ts). Versteht alles, was
 * `findDates` versteht. Weil sie ausdrücklich markiert ist, gelten die
 * Vorsichtsregeln gegen Rückblicke nicht: „@27.12.“ am 28.12. ist gestern
 * (nicht „kein Datum“) und wird überfällig. Code vorher ausblenden (`maskCode`).
 */
export function findDateAtStart(text: string, opts: Omit<FindDatesOptions, "max">): DateHit | null {
  if (!/^[\p{L}\p{N}]/u.test(text)) return null;
  return lineHits(text.replace(/\n/g, " "), 0, { ...contextOf(opts), marked: true }).find((h) => h.start === 0) ?? null;
}
