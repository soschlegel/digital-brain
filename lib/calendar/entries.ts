/**
 * Merker der Terminvorschläge (CalendarEntry): eingetragen (Link, .ics,
 * Google) oder „Kein Termin“. Eintragen in den EIGENEN Kalender braucht nur
 * Leserecht an der Notiz; „Kein Termin“ blendet den Vorschlag für alle aus und
 * braucht deshalb EDITOR. Beides im AuditLog.
 */
import type { CalendarWay } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { requireEntryRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { calendarEventSchema, type CalendarEventInput } from "./event";
import { SUGGESTION_KEY_RE } from "./suggest";

const input = z.object({
  noteId: z.string().min(1).max(100),
  key: z.string().regex(SUGGESTION_KEY_RE, "Ungültiger Vorschlag."),
  way: z.enum(["LINK", "ICS", "GOOGLE", "DISMISSED"]),
});

export async function recordCalendarEntry(
  actor: Actor,
  raw: { noteId: string; key: string; way: CalendarWay; event?: CalendarEventInput; eventUrl?: string | null; externalId?: string | null; calendarId?: string | null },
): Promise<void> {
  const { noteId, key, way } = input.parse(raw);
  const note = await prisma.note.findUnique({ where: { id: noteId }, select: { id: true, projectId: true, topicId: true, archivedAt: true } });
  if (!note) throw new NotFoundError("Notiz nicht gefunden.");
  // Eintragen braucht nur Leserecht, merkt aber etwas an der Notiz — in archivierten Projekten, Topics und an archivierten Notizen gesperrt (Regel 7/7a/7b).
  await requireEntryRole(actor, note, way === "DISMISSED" ? "EDITOR" : "VIEWER", { changes: true });
  const ev = way === "DISMISSED" || !raw.event ? null : calendarEventSchema.parse(raw.event);
  const data = {
    way,
    userId: actor.userId,
    title: ev?.title ?? "",
    date: ev?.date ?? null,
    startTime: ev && !ev.allDay ? (ev.startTime ?? null) : null,
    allDay: ev?.allDay ?? true,
    eventUrl: raw.eventUrl ?? null,
    externalId: raw.externalId ?? null,
    calendarId: raw.calendarId ?? null,
    createdAt: new Date(),
  };
  await prisma.$transaction(async (tx) => {
    await tx.calendarEntry.upsert({ where: { noteId_key: { noteId, key } }, create: { noteId, key, ...data }, update: data });
    await audit({ actor, action: way === "DISMISSED" ? "calendar.dismiss" : "calendar.entry", entityType: "Note", entityId: noteId, projectId: note.projectId, topicId: note.topicId, details: { key, way, date: data.date } }, tx);
  });
}

/** „Kein Termin“ zurücknehmen (EDITOR). */
export async function clearCalendarEntry(actor: Actor, noteId: string, key: string): Promise<void> {
  const parsed = input.pick({ noteId: true, key: true }).parse({ noteId, key });
  const note = await prisma.note.findUnique({ where: { id: parsed.noteId }, select: { projectId: true, topicId: true, archivedAt: true } });
  if (!note) throw new NotFoundError("Notiz nicht gefunden.");
  await requireEntryRole(actor, note, "EDITOR");
  await prisma.calendarEntry.deleteMany({ where: { noteId: parsed.noteId, key: parsed.key } });
}
