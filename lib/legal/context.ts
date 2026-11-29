/** Lädt, wovon die Texte der öffentlichen Seiten abhängen (Betreiber, Anmeldewege, Google Kalender, Abruf von Links). */
import { configuredProviders } from "@/lib/auth/auth";
import { isBookmarkFetchEnabled } from "@/lib/bookmarks/fetch-settings";
import { googleCalendarAvailability } from "@/lib/calendar/google/config";
import { getOperator } from "@/lib/settings/operator";

import type { LegalContext } from "./text";

export async function loadLegalContext(): Promise<LegalContext> {
  const [operator, calendar, linkFetch] = await Promise.all([getOperator(), googleCalendarAvailability(), isBookmarkFetchEnabled()]);
  return { operator, providers: configuredProviders().map((p) => p.name), googleCalendar: calendar.available, linkFetch };
}
