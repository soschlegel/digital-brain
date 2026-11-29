/**
 * Planung der Erinnerungen — rein (ohne Datenbank), damit Zeitpunkte,
 * Ruhezeiten, Zeitumstellung, Bündelung und Idempotenz testbar sind
 * (tests/reminders/plan.test.ts). Aufgerufen je Person und Lauf von
 * lib/reminders/run.ts mit den Aufgaben, die die Person JETZT lesen darf.
 *
 * Anlässe (Schlüssel in ReminderSent, je Person eindeutig):
 *  - AT_TIME `<Task>|<Datum>T<Zeit>`: Aufgabe mit Uhrzeit, Vorlauf vorher.
 *    Nur zugewiesene („meine“) Aufgaben. Verpasst (Worker aus) höchstens
 *    60 Minuten nach der Fälligkeit nachgeholt; fiel der Zeitpunkt in die
 *    Ruhezeit, bis 60 Minuten nach deren Ende.
 *  - SUMMARY `<Datum>`: Zusammenfassung am Morgen zur Erinnerungszeit (fällt
 *    sie in die Ruhezeit: zu deren Ende), höchstens 3 Stunden danach — sonst
 *    entfällt sie für diesen Tag (z. B. erst abends Push eingeschaltet).
 *    Enthält heute Fälliges (meine + nicht zugewiesene, wenn gewünscht) und
 *    NEU Überfälliges; gesendet nur, wenn es davon etwas gibt.
 *  - DAY `<Task>|<Datum>`: meine Aufgabe für heute ohne Uhrzeit. Steckt in
 *    der Zusammenfassung; kommt sie erst danach dazu, einzeln.
 *  - OVERDUE `<Task>|<Datum>`: einmal in der ersten Zusammenfassung nach dem
 *    Fälligkeitstag. Danach nervt die Aufgabe nicht mehr täglich (sie steht
 *    in der App unter „Heute“ und im Zähler).
 * Der Schlüssel enthält die Fälligkeit: Wird sie geändert, gilt die
 * Aufgabe als neu; erledigte Aufgaben kommen gar nicht erst hier an.
 *
 * Ruhezeit: währenddessen nichts; danach holt der erste Lauf alles
 * Angefallene gebündelt nach. Mehr als eine Erinnerung in einem Lauf wird
 * immer EINE Mitteilung.
 */
import { addDays, diffDays, formatIsoDate, parseIsoDate, parseTime, zonedDate, zonedParts, zonedToUtc, DEFAULT_TIME_ZONE } from "@/lib/dates/zone";

export type ReminderKind = "AT_TIME" | "DAY" | "OVERDUE" | "SUMMARY";

export type ReminderPrefs = {
  showContent: boolean;
  leadMinutes: number;
  dailyTime: string;
  quietStart: string;
  quietEnd: string;
  includeUnassigned: boolean;
  appBadge: boolean;
  mutedPlaces: string[];
};

export const DEFAULT_PREFS: ReminderPrefs = {
  showContent: true,
  leadMinutes: 30,
  dailyTime: "08:00",
  quietStart: "22:00",
  quietEnd: "07:00",
  includeUnassigned: true,
  appBadge: false,
  mutedPlaces: [],
};

/** Nachholen verpasster Erinnerungen mit Uhrzeit (Worker kurz weg). */
export const LATE_GRACE_MS = 60 * 60_000;
/** Wie lange nach der Erinnerungszeit die Zusammenfassung noch kommt. */
export const SUMMARY_WINDOW_MS = 3 * 3600_000;

export type PlanTask = {
  id: string;
  text: string;
  /** „YYYY-MM-DD“ (offene Aufgaben mit Fälligkeit). */
  dueDate: string;
  dueTime: string | null;
  /** Der Person zugewiesen (@Name). */
  mine: boolean;
  /** Niemandem zugewiesen (kein `@Name` in der Zeile). */
  unassigned: boolean;
  /** Person darf am Ort bearbeiten (als Mitglied/Eigentümer, nicht nur als Admin). */
  editorHere: boolean;
  /** „p:<Projekt>“ bzw. „t:<Topic>“. */
  placeKey: string;
  placeLabel: string;
  href: string;
  /** Wann die Aufgabe in den Index kam bzw. ihre Fälligkeit entstand. */
  createdAt: Date;
  dueRef: Date | null;
};

export type Relevance = "mine" | "summary";

/** Ob und wie eine Aufgabe die Person angeht (Stummschaltung zählt nur für Erinnerungen). */
export function relevance(t: Pick<PlanTask, "mine" | "unassigned" | "editorHere" | "placeKey">, prefs: ReminderPrefs, opts: { ignoreMute?: boolean } = {}): Relevance | null {
  if (!opts.ignoreMute && prefs.mutedPlaces.includes(t.placeKey)) return null;
  if (t.mine) return "mine";
  if (t.unassigned && prefs.includeUnassigned && t.editorHere) return "summary";
  return null;
}

export function sentKey(kind: ReminderKind, key: string): string {
  return `${kind}|${key}`;
}

function minutesOf(hhmm: string): number {
  const t = parseTime(hhmm);
  return t ? t.h * 60 + t.min : 0;
}

/** Liegt `at` in der Ruhezeit? Gleicher Beginn und Ende = keine Ruhezeit; über Mitternacht erlaubt. */
export function isQuiet(at: Date, prefs: Pick<ReminderPrefs, "quietStart" | "quietEnd">, timeZone = DEFAULT_TIME_ZONE): boolean {
  const s = minutesOf(prefs.quietStart);
  const e = minutesOf(prefs.quietEnd);
  if (s === e) return false;
  const p = zonedParts(at, timeZone);
  const m = p.h * 60 + p.min;
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/** Erstes Ende der Ruhezeit ab `at` (für einen Zeitpunkt in der Ruhezeit). */
export function quietEndAfter(at: Date, prefs: Pick<ReminderPrefs, "quietEnd">, timeZone = DEFAULT_TIME_ZONE): Date {
  const end = parseTime(prefs.quietEnd) ?? { h: 0, min: 0 };
  const day = zonedDate(at, timeZone);
  for (let i = 0; i < 3; i++) {
    const c = zonedToUtc(addDays(day, i), end, timeZone);
    if (c.getTime() > at.getTime()) return c;
  }
  return at;
}

/** Zeitpunkt der Zusammenfassung an einem Tag (in der Ruhezeit verschoben an deren Ende). */
export function summaryTime(day: { y: number; m: number; d: number }, prefs: ReminderPrefs, timeZone = DEFAULT_TIME_ZONE): Date {
  const at = zonedToUtc(day, parseTime(prefs.dailyTime) ?? { h: 8, min: 0 }, timeZone);
  return isQuiet(at, prefs, timeZone) ? quietEndAfter(at, prefs, timeZone) : at;
}

export function dueInstant(t: Pick<PlanTask, "dueDate" | "dueTime">, timeZone = DEFAULT_TIME_ZONE): Date | null {
  const d = parseIsoDate(t.dueDate);
  const time = t.dueTime ? parseTime(t.dueTime) : null;
  return d && time ? zonedToUtc(d, time, timeZone) : null;
}

export type PlannedItem = { kind: "AT_TIME" | "DAY"; task: PlanTask };

export type PlannedSummary = {
  key: string;
  today: PlanTask[];
  newOverdue: PlanTask[];
  overdueTotal: number;
};

export type Plan = {
  /** Gerade Ruhezeit: nichts senden. */
  quiet: boolean;
  /** Einzelne Erinnerungen dieses Laufs (zusätzlich zur Zusammenfassung). */
  items: PlannedItem[];
  summary: PlannedSummary | null;
  /** Diese Schlüssel werden als gesendet vermerkt (vor dem Senden). */
  claims: Array<{ kind: ReminderKind; key: string }>;
};

/**
 * Was jetzt für EINE Person ansteht. `tasks`: offene Aufgaben mit Fälligkeit,
 * die die Person lesen darf (Rechte prüft der Aufrufer über lib/access);
 * `sent`: bereits vermerkte Schlüssel (`sentKey`).
 */
export function planReminders(input: { now: Date; prefs: ReminderPrefs; tasks: readonly PlanTask[]; sent: ReadonlySet<string>; timeZone?: string }): Plan {
  const { now, prefs, sent } = input;
  const tz = input.timeZone ?? DEFAULT_TIME_ZONE;
  const empty: Plan = { quiet: false, items: [], summary: null, claims: [] };
  if (isQuiet(now, prefs, tz)) return { ...empty, quiet: true };

  const todayDate = zonedDate(now, tz);
  const today = formatIsoDate(todayDate);
  const tasks = input.tasks
    .map((t) => ({ t, rel: relevance(t, prefs), due: parseIsoDate(t.dueDate) }))
    .filter((x): x is { t: PlanTask; rel: Relevance; due: { y: number; m: number; d: number } } => x.rel !== null && x.due !== null);

  const items: PlannedItem[] = [];
  const claims: Plan["claims"] = [];
  const claimed = new Set<string>();
  const claim = (kind: ReminderKind, key: string) => {
    const k = sentKey(kind, key);
    if (sent.has(k) || claimed.has(k)) return false;
    claimed.add(k);
    claims.push({ kind, key });
    return true;
  };

  // 1) Aufgaben mit Uhrzeit: zum Zeitpunkt minus Vorlauf.
  for (const { t, rel } of tasks) {
    if (rel !== "mine" || !t.dueTime) continue;
    const dueAt = dueInstant(t, tz);
    if (!dueAt) continue;
    const fireAt = new Date(dueAt.getTime() - prefs.leadMinutes * 60_000);
    if (fireAt.getTime() > now.getTime()) continue;
    // Erst nach der Fälligkeit angelegt (z. B. „heute 9 Uhr“ um 11 Uhr geschrieben): keine Erinnerung an Vergangenes.
    const origin = t.dueRef && t.dueRef.getTime() > t.createdAt.getTime() ? t.dueRef : t.createdAt;
    if (origin.getTime() >= dueAt.getTime()) continue;
    const anchor = isQuiet(fireAt, prefs, tz) ? Math.max(dueAt.getTime(), quietEndAfter(fireAt, prefs, tz).getTime()) : dueAt.getTime();
    if (now.getTime() >= anchor + LATE_GRACE_MS) continue;
    if (claim("AT_TIME", `${t.id}|${t.dueDate}T${t.dueTime}`)) items.push({ kind: "AT_TIME", task: t });
  }

  // 2) Zusammenfassung am Morgen.
  const sumAt = summaryTime(todayDate, prefs, tz);
  const afterSummaryTime = now.getTime() >= sumAt.getTime();
  let summary: PlannedSummary | null = null;
  if (afterSummaryTime && now.getTime() < sumAt.getTime() + SUMMARY_WINDOW_MS && !sent.has(sentKey("SUMMARY", today))) {
    const todays = tasks.filter((x) => x.t.dueDate === today).map((x) => x.t);
    const overdue = tasks.filter((x) => diffDays(x.due, todayDate) > 0);
    const newOverdue = overdue.filter((x) => !sent.has(sentKey("OVERDUE", `${x.t.id}|${x.t.dueDate}`))).map((x) => x.t);
    if (todays.length + newOverdue.length > 0) {
      claim("SUMMARY", today);
      for (const t of newOverdue) claim("OVERDUE", `${t.id}|${t.dueDate}`);
      for (const x of tasks) if (x.rel === "mine" && x.t.dueDate === today && !x.t.dueTime) claim("DAY", `${x.t.id}|${today}`);
      summary = { key: today, today: todays, newOverdue, overdueTotal: overdue.length };
    }
  }

  // 3) Meine Aufgaben für heute ohne Uhrzeit, die nicht in einer Zusammenfassung standen.
  if (afterSummaryTime) {
    for (const { t, rel } of tasks) {
      if (rel !== "mine" || t.dueTime || t.dueDate !== today) continue;
      if (claim("DAY", `${t.id}|${today}`)) items.push({ kind: "DAY", task: t });
    }
  }

  return { quiet: false, items, summary, claims };
}

// ---------------------------------------------------------------------------
// Text der Mitteilung
// ---------------------------------------------------------------------------

export type PushMessage = { title: string; body: string; url: string; tag: string };

const TITLE_MAX = 120;
const BODY_LINES = 4;

function cut(s: string, max: number): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

function dueText(t: Pick<PlanTask, "dueDate" | "dueTime">, now: Date, tz: string): string {
  const d = parseIsoDate(t.dueDate);
  if (!d) return "";
  const diff = diffDays(zonedDate(now, tz), d);
  const day = diff === 0 ? "heute" : diff === 1 ? "morgen" : diff === -1 ? "gestern" : `${d.d}.${d.m}.`;
  return t.dueTime ? `${day} ${t.dueTime} Uhr` : day;
}

/** Die eine Mitteilung eines Laufs (null = nichts zu senden). Datensparsam ohne `showContent`. */
export function composeMessage(plan: Plan, prefs: Pick<ReminderPrefs, "showContent">, now: Date, timeZone = DEFAULT_TIME_ZONE): PushMessage | null {
  const { items, summary } = plan;
  if (!summary && items.length === 0) return null;
  const neutral = "Du hast fällige Aufgaben.";
  if (summary) {
    const parts: string[] = [];
    if (summary.today.length) parts.push(`${summary.today.length} heute fällig`);
    if (summary.overdueTotal) parts.push(`${summary.overdueTotal} überfällig`);
    const extra = items.filter((i) => !summary.today.some((t) => t.id === i.task.id)).map((i) => i.task);
    const listed = [...summary.today, ...extra, ...summary.newOverdue];
    const lines = listed.slice(0, BODY_LINES).map((t) => `• ${cut(t.text, 80)}`);
    if (listed.length > BODY_LINES) lines.push(`… und ${listed.length - BODY_LINES} weitere`);
    return {
      title: prefs.showContent ? `Aufgaben: ${parts.join(", ")}` : "Digital Brain",
      body: prefs.showContent ? lines.join("\n") : neutral,
      url: "/#heute",
      tag: `db-zusammenfassung-${summary.key}`,
    };
  }
  if (items.length === 1) {
    const t = items[0].task;
    return {
      title: prefs.showContent ? cut(t.text, TITLE_MAX) : "Digital Brain",
      body: prefs.showContent ? [dueText(t, now, timeZone), t.placeLabel].filter(Boolean).join(" · ") : neutral,
      url: t.href,
      tag: `db-aufgabe-${t.id}`,
    };
  }
  const lines = items.slice(0, BODY_LINES).map((i) => `• ${cut(i.task.text, 80)}`);
  if (items.length > BODY_LINES) lines.push(`… und ${items.length - BODY_LINES} weitere`);
  return {
    title: prefs.showContent ? `${items.length} Erinnerungen` : "Digital Brain",
    body: prefs.showContent ? lines.join("\n") : neutral,
    url: "/#heute",
    tag: "db-erinnerungen",
  };
}

/** Testmitteilung „Meine Geräte → Testmitteilung senden“. */
export function testMessage(): PushMessage {
  return { title: "Digital Brain", body: "Testmitteilung: Erinnerungen kommen auf diesem Gerät an.", url: "/einstellungen/erinnerungen", tag: "db-test" };
}

/** Kalendertag heute (für Tests und Anzeige). */
export function todayIn(now: Date, timeZone = DEFAULT_TIME_ZONE): string {
  return formatIsoDate(zonedDate(now, timeZone));
}
