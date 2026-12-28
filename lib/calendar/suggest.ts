/**
 * Terminvorschläge einer Notiz: erkannte Zeitangaben in Titel und Text
 * (lib/dates), jede relativ zum Bezugszeitpunkt ihrer Zeile, samt Merker
 * (CalendarEntry), ob schon eingetragen oder als „Kein Termin“ ausgeblendet.
 * Eingetragen wird nie hier — nur nach Bestätigung im Dialog.
 *
 * Bezugszeitpunkt einer Zeile: älteste Version einer ununterbrochenen Reihe,
 * die die Zeile enthält (`lineOrigin`); Aufgabenzeilen nutzen den im
 * Aufgaben-Index gemerkten Bezug der Fälligkeit.
 */
import { createHash } from "node:crypto";

import type { CalendarWay } from "@/lib/generated/prisma/client";

import type { Actor } from "@/lib/access";
import { noteHref } from "@/lib/content/links";
import { getNote } from "@/lib/content/notes";
import { findDates, maskCode, type DateHit } from "@/lib/dates/parse";
import { compareDates, parseIsoDate, parseTime, zonedDate } from "@/lib/dates/zone";
import { prisma } from "@/lib/prisma";
import { isPlaceArchived } from "@/lib/projects/archive";
import { readTaskDates } from "@/lib/tasks/due";
import { lineOrigin, normalizeTaskText, parseTasks, versionLines } from "@/lib/tasks/parse";
import { publicBaseUrl } from "@/mcp/context";

import { DEFAULT_DURATION_MINUTES } from "./event";

export type CalendarMark = { way: CalendarWay; who: string | null; at: Date; eventUrl: string | null; date: string | null; startTime: string | null };

export type DateSuggestion = {
  /** Schlüssel des Merkers: `task:<id>` bzw. `text:<Hash>` (KI-Vorschläge: `ai:<Hash>`, lib/llm/suggest.ts). */
  key: string;
  source: "title" | "text" | "task";
  taskId: string | null;
  date: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  deadline: boolean;
  approximate: boolean;
  /** Vorschlag für den Titel (Zeile ohne Zeitangabe; sonst Notiztitel). */
  title: string;
  /** Erkannte Textstelle. */
  text: string;
  /** Die Zeile (gekürzt) — Auszug für die Beschreibung. */
  excerpt: string;
  reference: Date;
  durationMinutes: number;
  mark: CalendarMark | null;
};

/** `ai:<16 hex>`: Terminvorschlag eines KI-Endpunkts (lib/llm/suggest.ts) — gleiche Merker, gleicher Dialog. */
export const SUGGESTION_KEY_RE = /^(?:task:[a-z0-9]{1,40}|text:[0-9a-f]{16}|ai:[0-9a-f]{16})$/;
const MAX_LINES = 3000;
const ORIGIN_VERSIONS = 200;

export function textKey(line: string, hitText: string): string {
  return `text:${createHash("sha256").update(`${normalizeTaskText(line)}|${normalizeTaskText(hitText)}`).digest("hex").slice(0, 16)}`;
}

function duration(hit: Pick<DateHit, "startTime" | "endTime" | "allDay">): number {
  if (hit.allDay) return 24 * 60;
  const s = hit.startTime ? parseTime(hit.startTime) : null;
  const e = hit.endTime ? parseTime(hit.endTime) : null;
  return s && e ? e.h * 60 + e.min - (s.h * 60 + s.min) : DEFAULT_DURATION_MINUTES;
}

function excerptOf(line: string): string {
  const s = line.replace(/^\s*(?:>\s*)*(?:#{1,6}\s+)?(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?/, "").trim();
  return s.length > 300 ? `${s.slice(0, 299)}…` : s;
}

/** Öffentliche Adresse der Notiz (für die Terminbeschreibung). */
export async function noteAbsoluteUrl(note: { id: string; projectId: string; topicId: string | null }): Promise<string> {
  const [p, t] = await Promise.all([
    prisma.project.findUnique({ where: { id: note.projectId }, select: { slug: true } }),
    note.topicId ? prisma.topic.findUnique({ where: { id: note.topicId }, select: { slug: true } }) : null,
  ]);
  const href = noteHref({ projectSlug: p?.slug ?? "", topicSlug: t?.slug ?? null }, note.id);
  return `${publicBaseUrl() ?? ""}${href}`;
}

export async function loadMarks(noteIds: string[]): Promise<Map<string, CalendarMark>> {
  if (noteIds.length === 0) return new Map();
  const rows = await prisma.calendarEntry.findMany({ where: { noteId: { in: noteIds } }, include: { user: { select: { name: true, email: true } } } });
  return new Map(
    rows.map((r) => [
      `${r.noteId}|${r.key}`,
      { way: r.way, who: r.user ? (r.user.name ?? r.user.email) : null, at: r.createdAt, eventUrl: r.eventUrl, date: r.date, startTime: r.startTime },
    ]),
  );
}

/**
 * Vorschläge einer Notiz (Leserecht nötig). Nur Termine ab heute; erledigte
 * Aufgaben fallen weg; gleiche Termine (Tag, Zeit, Titel) nur einmal.
 * `includeDismissed` zeigt auch ausgeblendete.
 */
export async function noteDateSuggestions(actor: Actor, noteId: string, opts: { now?: Date; max?: number; includeDismissed?: boolean } = {}): Promise<DateSuggestion[]> {
  const now = opts.now ?? new Date();
  const note = await getNote(actor, noteId);
  const today = zonedDate(now);
  const versions = (
    await prisma.noteVersion.findMany({ where: { noteId: note.id }, orderBy: { version: "desc" }, take: ORIGIN_VERSIONS, select: { createdAt: true, content: true, title: true } })
  ).map((v) => ({ createdAt: v.createdAt, lines: versionLines(v.content, v.title) }));
  const fallback = note.updatedAt;
  const tasks = await prisma.task.findMany({ where: { noteId: note.id }, select: { id: true, line: true, normText: true, done: true, dueRef: true, mentions: true } });
  const taskByLine = new Map(parseTasks(note.content).map((p) => [p.line, p]));
  const marks = await loadMarks([note.id]);

  const out: DateSuggestion[] = [];
  const push = (hit: DateHit, source: DateSuggestion["source"], key: string, taskId: string | null, line: string, reference: Date) => {
    const d = parseIsoDate(hit.date);
    if (!d || compareDates(d, today) < 0) return;
    const mark = marks.get(`${note.id}|${key}`) ?? null;
    if (mark?.way === "DISMISSED" && !opts.includeDismissed) return;
    const title = hit.title || note.title;
    if (out.some((o) => o.date === hit.date && o.startTime === (hit.startTime ?? null) && o.title === title)) return;
    out.push({
      key,
      source,
      taskId,
      date: hit.date,
      startTime: hit.startTime ?? null,
      endTime: hit.endTime ?? null,
      allDay: hit.allDay,
      deadline: hit.deadline,
      approximate: hit.approximate,
      title,
      text: hit.text,
      excerpt: excerptOf(line),
      reference,
      durationMinutes: duration(hit),
      mark,
    });
  };

  const titleRef = lineOrigin(versions, note.title, fallback);
  for (const h of findDates(note.title, { reference: titleRef, max: 3 })) push(h, "title", textKey(note.title, h.text), null, note.title, titleRef);

  const lines = maskCode(note.content).split("\n");
  const original = note.content.split("\n");
  for (let i = 0; i < Math.min(lines.length, MAX_LINES) && out.length < (opts.max ?? 20); i++) {
    const line = lines[i];
    // Schneller Vorfilter: ohne eines dieser Stücke kann keine Regel greifen.
    if (!/\d|heute|morgen|tag|woch|monat|ende|uhr|abend/i.test(line)) continue;
    const parsed = taskByLine.get(i);
    const task = parsed ? tasks.find((t) => t.line === i && t.normText === parsed.normText) : undefined;
    if (parsed && (parsed.done || task?.done)) continue;
    if (task) {
      // Aufgabe: Fälligkeit (`@Datum`), sonst das erste Datum der Zeile, mit dem gemerkten Bezug.
      const ref = task.dueRef ?? fallback;
      const { due, suggestion } = readTaskDates(parsed!.text, { reference: ref, isMember: (name) => task.mentions.includes(name) });
      const hit = due ?? suggestion;
      if (hit) push(hit, "task", `task:${task.id}`, task.id, original[i], ref);
      continue;
    }
    const ref = lineOrigin(versions, original[i], fallback);
    for (const h of findDates(line, { reference: ref, max: 3 })) push({ ...h, text: original[i].slice(h.start, h.end) }, "text", textKey(original[i], h.text), null, original[i], ref);
  }
  // Archiviertes Projekt, Topic oder archivierte Notiz: keine neuen Vorschläge (Eintragen ist gesperrt) — nur schon Eingetragenes bleibt sichtbar.
  const shown = note.archivedAt !== null || (await isPlaceArchived(note)) ? out.filter((o) => o.mark) : out;
  return shown.slice(0, opts.max ?? 20);
}
