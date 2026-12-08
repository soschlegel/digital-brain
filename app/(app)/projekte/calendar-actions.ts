"use server";

import { revalidatePath } from "next/cache";

import { runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { clearCalendarEntry, recordCalendarEntry } from "@/lib/calendar/entries";
import type { CalendarEventInput } from "@/lib/calendar/event";
import { insertGoogleEvent, insertGoogleEventForSource } from "@/lib/calendar/google/service";
import { clearSourceCalendarEntry, parseSubject, recordSourceCalendarEntry } from "@/lib/calendar/source-entries";

/**
 * Server Actions der Terminvorschläge. Eingetragen wird nur nach Bestätigung
 * im Dialog; Rechte prüfen die Dienste (lib/calendar, lib/access).
 *
 * `subject`: Id der Notiz bzw. `file:<id>` / `bookmark:<id>` für Vorschläge
 * aus der Erstauswertung von Dateien und Links (lib/calendar/source-entries.ts).
 */

/** Weg 1 (Link geöffnet bzw. .ics geladen) merken, damit der Hinweis nicht wiederkommt. */
export async function recordCalendarAction(subject: string, key: string, way: "LINK" | "ICS", event: CalendarEventInput): Promise<ActionState> {
  const res = await runAction(async () => {
    const actor = await requireActor();
    const s = parseSubject(subject);
    if (s.kind === "NOTE") await recordCalendarEntry(actor, { noteId: s.id, key, way, event });
    else await recordSourceCalendarEntry(actor, { sourceType: s.kind, sourceId: s.id, key, way, event });
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** „Kein Termin“: Vorschlag für alle ausblenden (bzw. mit `undo` wieder zeigen). */
export async function dismissCalendarAction(subject: string, key: string, undo: boolean): Promise<ActionState> {
  const res = await runAction(async () => {
    const actor = await requireActor();
    const s = parseSubject(subject);
    if (s.kind === "NOTE") {
      if (undo) await clearCalendarEntry(actor, s.id, key);
      else await recordCalendarEntry(actor, { noteId: s.id, key, way: "DISMISSED" });
    } else if (undo) await clearSourceCalendarEntry(actor, s.kind, s.id, key);
    else await recordSourceCalendarEntry(actor, { sourceType: s.kind, sourceId: s.id, key, way: "DISMISSED" });
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** Weg 2: direkt im Zielkalender des Ortes anlegen (verbundenes Google-Konto). */
export async function insertGoogleEventAction(subject: string, key: string, event: CalendarEventInput): Promise<ActionState & { eventUrl?: string }> {
  let eventUrl: string | undefined;
  const res = await runAction(async () => {
    const actor = await requireActor();
    const s = parseSubject(subject);
    const r = s.kind === "NOTE" ? await insertGoogleEvent(actor, { noteId: s.id, key, event }) : await insertGoogleEventForSource(actor, { sourceType: s.kind, sourceId: s.id, key, event });
    eventUrl = r.eventUrl ?? undefined;
    return { message: `Im Kalender „${r.calendarName}“ eingetragen.` };
  });
  if (res.ok) revalidatePath("/", "layout");
  return { ...res, eventUrl };
}
