/**
 * Weg 2 (direkt eintragen) für den Bestätigungsdialog. Nur wenn Google
 * eingerichtet UND in der Verwaltung eingeschaltet ist — sonst gibt es ihn
 * nicht (kein Knopf, kein Hinweis). Ohne verbundenes Konto bzw. Zielkalender
 * zeigt der Dialog einen Hinweis auf Einstellungen → Kalender.
 */
import { insertGoogleEventAction } from "@/app/(app)/projekte/calendar-actions";
import type { Actor } from "@/lib/access";
import { googleCalendarAvailability } from "@/lib/calendar/google/config";
import { calendarTargetFor, getGoogleConnection } from "@/lib/calendar/google/service";

import type { DirectWay } from "./calendar-dialog";

/** `subject`: Notiz-Id bzw. `file:<id>`/`bookmark:<id>`. */
export type DirectWayFactory = (subject: string, key: string) => DirectWay;

const SETTINGS = "/einstellungen/kalender";

export async function directWayFor(actor: Actor, place: { projectId: string; topicId: string | null }): Promise<DirectWayFactory> {
  if (actor.kind !== "session" || !(await googleCalendarAvailability()).available) return () => null;
  const conn = await getGoogleConnection(actor);
  if (!conn || conn.status !== "CONNECTED") return () => ({ state: "not-connected", settingsHref: SETTINGS });
  const target = await calendarTargetFor(actor.userId, place);
  if (!target) return () => ({ state: "no-target", settingsHref: SETTINGS });
  return (subject, key) => ({ state: "ready", calendarName: target.calendarName, action: insertGoogleEventAction.bind(null, subject, key) });
}
