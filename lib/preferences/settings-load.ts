import { canAdministrate } from "@/lib/access/rules";
import type { Actor } from "@/lib/access";
import { googleCalendarAvailability } from "@/lib/calendar/google/config";
import { isMailInboxEnabled } from "@/lib/mail/settings";

import { settingsEntries, type SettingsEntry } from "./settings-entries";

/**
 * Einträge der Einstellungsleiste für diese Person: „Kalender“ erst, wenn
 * Google eingerichtet und in der Verwaltung eingeschaltet ist; „Posteingang“
 * erst, wenn ein Admin ihn eingeschaltet hat; „Instanz“ nur für Admins (die
 * Seiten prüfen das Recht zusätzlich selbst).
 */
export async function loadSettingsEntries(actor: Actor): Promise<SettingsEntry[]> {
  const [calendar, mail] = await Promise.all([
    googleCalendarAvailability()
      .then((c) => c.available)
      .catch(() => false),
    isMailInboxEnabled().catch(() => false),
  ]);
  return settingsEntries({ calendar, mail, admin: canAdministrate(actor) });
}
