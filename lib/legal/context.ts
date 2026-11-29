/** Lädt, wovon die Texte der öffentlichen Seiten abhängen (Betreiber, Anmeldewege, Google Kalender). */
import { configuredProviders } from "@/lib/auth/auth";
import { googleCalendarAvailability } from "@/lib/calendar/google/config";
import { getOperator } from "@/lib/settings/operator";

import type { LegalContext } from "./text";

export async function loadLegalContext(): Promise<LegalContext> {
  const [operator, calendar] = await Promise.all([getOperator(), googleCalendarAvailability()]);
  return { operator, providers: configuredProviders().map((p) => p.name), googleCalendar: calendar.available };
}
