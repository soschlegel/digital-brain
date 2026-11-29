"use server";

import { revalidatePath } from "next/cache";

import { runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { clearCalendarEntry, recordCalendarEntry } from "@/lib/calendar/entries";
import type { CalendarEventInput } from "@/lib/calendar/event";

/**
 * Server Actions der Terminvorschläge. Eingetragen wird nur nach Bestätigung
 * im Dialog; Rechte prüfen die Dienste (lib/calendar, lib/access).
 */

/** Weg 1 (Link geöffnet bzw. .ics geladen) merken, damit der Hinweis nicht wiederkommt. */
export async function recordCalendarAction(noteId: string, key: string, way: "LINK" | "ICS", event: CalendarEventInput): Promise<ActionState> {
  const res = await runAction(async () => {
    await recordCalendarEntry(await requireActor(), { noteId, key, way, event });
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

/** „Kein Termin“: Vorschlag für alle ausblenden (bzw. mit `undo` wieder zeigen). */
export async function dismissCalendarAction(noteId: string, key: string, undo: boolean): Promise<ActionState> {
  const res = await runAction(async () => {
    const actor = await requireActor();
    if (undo) await clearCalendarEntry(actor, noteId, key);
    else await recordCalendarEntry(actor, { noteId, key, way: "DISMISSED" });
  });
  if (res.ok) revalidatePath("/", "layout");
  return res;
}

