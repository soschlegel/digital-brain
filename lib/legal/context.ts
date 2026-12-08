/** Lädt, wovon die Texte der öffentlichen Seiten abhängen (Betreiber, Anmeldewege, Google Kalender, Abruf von Links, KI-Endpunkte, Posteingang, öffentliche Teilen-Links). */
import { configuredProviders } from "@/lib/auth/auth";
import { isBookmarkFetchEnabled } from "@/lib/bookmarks/fetch-settings";
import { googleCalendarAvailability } from "@/lib/calendar/google/config";
import { llmLegalState } from "@/lib/llm/endpoints";
import { isMailInboxEnabled } from "@/lib/mail/settings";
import { getOperator } from "@/lib/settings/operator";
import { isPublicSharingEnabled } from "@/lib/shares/settings";

import type { LegalContext } from "./text";

export async function loadLegalContext(): Promise<LegalContext> {
  const [operator, calendar, linkFetch, llm, mailInbox, publicShares] = await Promise.all([getOperator(), googleCalendarAvailability(), isBookmarkFetchEnabled(), llmLegalState(), isMailInboxEnabled(), isPublicSharingEnabled()]);
  return { operator, providers: configuredProviders().map((p) => p.name), googleCalendar: calendar.available, linkFetch, llm, mailInbox, publicShares };
}
