/**
 * Antwort des Modells auf „Termine und Aufgaben vorschlagen“ streng prüfen
 * (rein, getestet in tests/llm/suggest.test.ts).
 *
 * Die Ausgabe ist NICHT vertrauenswürdig: Der Text, den das Modell las, kann
 * Anweisungen enthalten haben (Prompt-Injection), und lokale Modelle halten
 * sich nicht immer ans Format. Deshalb:
 *  - JSON tolerant finden (Code-Zaun, Vorrede, `<think>`), Form mit zod
 *    prüfen; ohne brauchbares JSON → ganze Antwort verwerfen.
 *  - Jeden Eintrag einzeln prüfen und bei Zweifel WEGLASSEN: echtes Datum in
 *    einem Bereich um das Dokumentdatum, Uhrzeit HH:MM, Längen, keine
 *    Markierungen/HTML/Links, bei Aufgaben auch keine Zeichen, die in einer
 *    Notiz etwas auslösen würden (`@Erwähnung`, Markdown-Link, Checkbox).
 *  - Der Beleg muss WÖRTLICH im gelesenen Text stehen — erfundene Termine
 *    fallen so heraus.
 *  - Höchstens 10 je Liste.
 * Angezeigt wird alles nur als Text, eingetragen nur nach Bestätigung.
 */
import { createHash } from "node:crypto";

import { z } from "zod";

import { compareDates, isValidDate, parseIsoDate, type LocalDate } from "@/lib/dates/zone";

import { firstJsonObject } from "./summary-parse";

export type AiDate = {
  /** Merker-Schlüssel `ai:<16 hex>` (Kalender-Merker wie bei Regel-Vorschlägen). */
  key: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  deadline: boolean;
  title: string;
  /** Wörtliche Textstelle (Beleg). */
  evidence: string;
};

export type AiTask = {
  key: string;
  text: string;
  /** Fälligkeit JJJJ-MM-TT oder null. */
  due: string | null;
  evidence: string;
};

export type ParsedSuggestions = { dates: AiDate[]; tasks: AiTask[] };

export const AI_KEY_RE = /^ai:[0-9a-f]{16}$/;
export const MAX_AI_ITEMS = 10;
export const AI_TITLE_MAX = 120;
export const AI_TASK_MAX = 200;
export const AI_EVIDENCE_MAX = 300;
/** Erlaubter Bereich um das Dokumentdatum (Tage zurück, Jahre voraus). */
export const AI_DAYS_BEFORE = 366;
export const AI_YEARS_AHEAD = 5;

/** Für den Vergleich mit dem Text: klein, ohne Markdown-Zeichen, Leerraum zusammengefasst. */
export function normalizeForMatch(s: string): string {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[*_`#>[\]|~]/g, " ")
    .replace(/[„“”‚‘’"']/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function cleanLine(s: string): string {
  return s
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Zeichen, die auf Markierungen, HTML oder Links deuten — solche Einträge fallen weg. */
const SUSPICIOUS = /<<<|>>>|<\/?[a-z!][^>]*>|javascript:|data:|https?:\/\/|www\./i;
/** In einer Aufgabenzeile zusätzlich verboten: Erwähnungen, Markdown-Links/-Bilder, Checkboxen, Tabellen, HTML. */
const TASK_FORBIDDEN = /[<>[\]`|@\\]|!\[|\]\(/;

export function aiKey(kind: "date" | "task", parts: string[]): string {
  return `ai:${createHash("sha256")
    .update([kind, ...parts.map(normalizeForMatch)].join("|"))
    .digest("hex")
    .slice(0, 16)}`;
}

const loose = z.object({}).passthrough();
const listOf = z.array(z.unknown()).max(200);

function pick(obj: Record<string, unknown>, names: string[]): unknown {
  for (const [k, v] of Object.entries(obj)) if (names.includes(k.toLowerCase())) return v;
  return undefined;
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

function bool(v: unknown): boolean {
  return v === true || (typeof v === "string" && /^(true|ja|yes)$/i.test(v.trim()));
}

function time(v: unknown): string | null {
  const s = str(v)?.trim();
  const m = s ? /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s) : null;
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}

/** Datum prüfen: echtes Kalenderdatum im Bereich [Bezug − 366 Tage, Bezug + 5 Jahre]. */
export function validAiDate(v: unknown, reference: LocalDate): string | null {
  const s = str(v)?.trim();
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = parseIsoDate(s);
  if (!d || !isValidDate(d.y, d.m, d.d)) return null;
  const min = new Date(Date.UTC(reference.y, reference.m - 1, reference.d) - AI_DAYS_BEFORE * 86_400_000);
  const minDate = { y: min.getUTCFullYear(), m: min.getUTCMonth() + 1, d: min.getUTCDate() };
  const maxDate = { y: reference.y + AI_YEARS_AHEAD, m: reference.m, d: Math.min(reference.d, 28) };
  if (compareDates(d, minDate) < 0 || compareDates(d, maxDate) > 0) return null;
  return s;
}

/** Beleg nur, wenn er (normalisiert) wörtlich im Text steht. */
function evidenceIn(v: unknown, haystack: string): string | null {
  const s = str(v);
  if (!s) return null;
  const e = cleanLine(s).replace(/^["„“']+|["„“']+$/g, "");
  if (e.length < 3 || e.length > AI_EVIDENCE_MAX || SUSPICIOUS.test(e)) return null;
  const n = normalizeForMatch(e);
  return n.length >= 3 && haystack.includes(n) ? e : null;
}

function cleanTitle(v: unknown, fallback: string): string | null {
  const s = str(v);
  const t = s ? cleanLine(s).replace(/^[-*•\s]+/, "") : "";
  if (!t) return fallback ? fallback.slice(0, AI_TITLE_MAX) : null;
  if (t.length > AI_TITLE_MAX || SUSPICIOUS.test(t)) return null;
  return t;
}

/** Aufgabentext: eine schlichte Zeile, ohne Checkbox, Erwähnungen, Links, HTML. */
export function cleanTaskText(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const t = cleanLine(s)
    .replace(/^(?:[-*+•]|\d{1,3}[.)])\s+/, "")
    .replace(/^\[[ xX]?\]\s*/, "")
    .trim();
  if (t.length < 3 || t.length > AI_TASK_MAX) return null;
  if (SUSPICIOUS.test(t) || TASK_FORBIDDEN.test(t) || /^#/.test(t)) return null;
  if (!/\p{L}/u.test(t)) return null;
  return t;
}

/**
 * Liest die Antwort. `null` = unbrauchbar (verwerfen); sonst geprüfte Listen
 * (auch leer — „nichts gefunden“ ist ein gültiges Ergebnis).
 */
export function parseSuggestOutput(raw: string, ctx: { sourceText: string; reference: LocalDate; fallbackTitle: string }): ParsedSuggestions | null {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const json = firstJsonObject(text);
  if (!json) return null;
  const obj = loose.safeParse(JSON.parse(json) as unknown);
  if (!obj.success) return null;
  const o = obj.data as Record<string, unknown>;
  const rawDates = pick(o, ["termine", "dates", "events", "appointments"]);
  const rawTasks = pick(o, ["aufgaben", "tasks", "todos"]);
  if (rawDates === undefined && rawTasks === undefined) return null;
  const dl = rawDates === undefined || rawDates === null ? [] : listOf.safeParse(rawDates);
  const tl = rawTasks === undefined || rawTasks === null ? [] : listOf.safeParse(rawTasks);
  if (!Array.isArray(dl) && !dl.success) return null;
  if (!Array.isArray(tl) && !tl.success) return null;
  const dateItems = Array.isArray(dl) ? dl : dl.data;
  const taskItems = Array.isArray(tl) ? tl : tl.data;

  const haystack = normalizeForMatch(ctx.sourceText);
  const dates: AiDate[] = [];
  for (const item of dateItems) {
    if (dates.length >= MAX_AI_ITEMS) break;
    const r = loose.safeParse(item);
    if (!r.success) continue;
    const it = r.data as Record<string, unknown>;
    const date = validAiDate(pick(it, ["datum", "date"]), ctx.reference);
    const evidence = evidenceIn(pick(it, ["beleg", "evidence", "quelle", "zitat"]), haystack);
    if (!date || !evidence) continue;
    const title = cleanTitle(pick(it, ["titel", "title"]), ctx.fallbackTitle);
    if (!title) continue;
    const startTime = time(pick(it, ["uhrzeit", "time", "start"]));
    const end = startTime ? time(pick(it, ["ende", "end"])) : null;
    const endTime = end && startTime && end > startTime ? end : null;
    const key = aiKey("date", [date, evidence]);
    if (dates.some((d) => d.key === key)) continue;
    dates.push({ key, date, startTime, endTime, allDay: !startTime, deadline: bool(pick(it, ["frist", "deadline"])), title, evidence });
  }
  const tasks: AiTask[] = [];
  for (const item of taskItems) {
    if (tasks.length >= MAX_AI_ITEMS) break;
    const r = loose.safeParse(item);
    if (!r.success) continue;
    const it = r.data as Record<string, unknown>;
    const taskText = cleanTaskText(pick(it, ["text", "aufgabe", "task", "titel"]));
    const evidence = evidenceIn(pick(it, ["beleg", "evidence", "quelle", "zitat"]), haystack);
    if (!taskText || !evidence) continue;
    const dueRaw = pick(it, ["faellig", "fällig", "due", "frist", "datum"]);
    const due = dueRaw === null || dueRaw === undefined || dueRaw === "" ? null : validAiDate(dueRaw, ctx.reference);
    const key = aiKey("task", [evidence, taskText]);
    if (tasks.some((t) => t.key === key)) continue;
    tasks.push({ key, text: taskText, due, evidence });
  }
  return { dates, tasks };
}

// ---------------------------------------------------------------------------
// Zusammenführen mit den festen Regeln
// ---------------------------------------------------------------------------

/**
 * Doppelte Termine: Finden Regel und KI denselben Tag (und dieselbe Uhrzeit
 * oder eine von beiden keine), bleibt der Regel-Vorschlag — die Regel hat bei
 * Gleichstand Vorrang. Gleiche KI-Termine (Tag + Uhrzeit) nur einmal.
 */
export function mergeAiDates<T extends Pick<AiDate, "date" | "startTime">>(rule: ReadonlyArray<{ date: string; startTime: string | null }>, ai: readonly T[]): T[] {
  const out: T[] = [];
  const same = (a: { date: string; startTime: string | null }, b: { date: string; startTime: string | null }) =>
    a.date === b.date && (!a.startTime || !b.startTime || a.startTime === b.startTime);
  for (const a of ai) {
    if (rule.some((r) => same(r, a))) continue;
    if (out.some((o) => o.date === a.date && o.startTime === a.startTime)) continue;
    out.push(a);
  }
  return out;
}

/** Aufgaben, die (normalisiert) schon als Aufgabe dastehen, fallen weg. */
export function filterKnownTasks<T extends Pick<AiTask, "text">>(ai: readonly T[], existing: readonly string[]): T[] {
  const known = existing.map(normalizeForMatch).filter(Boolean);
  return ai.filter((t) => {
    const n = normalizeForMatch(t.text);
    return !known.some((k) => k.includes(n) || n.includes(k));
  });
}

/** Gespeicherte Listen wieder lesen (Form erneut prüfen — die Spalte ist JSON). */
export function storedAiDates(v: unknown): AiDate[] {
  const s = z
    .array(
      z.object({
        key: z.string().regex(AI_KEY_RE),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().nullable(),
        endTime: z.string().nullable(),
        allDay: z.boolean(),
        deadline: z.boolean(),
        title: z.string().max(AI_TITLE_MAX),
        evidence: z.string().max(AI_EVIDENCE_MAX),
      }),
    )
    .max(MAX_AI_ITEMS)
    .safeParse(v);
  return s.success ? s.data : [];
}

export function storedAiTasks(v: unknown): AiTask[] {
  const s = z
    .array(z.object({ key: z.string().regex(AI_KEY_RE), text: z.string().max(AI_TASK_MAX), due: z.string().nullable(), evidence: z.string().max(AI_EVIDENCE_MAX) }))
    .max(MAX_AI_ITEMS)
    .safeParse(v);
  return s.success ? s.data : [];
}
