/**
 * Google Kalender (Weg 2): Zugangsdaten, feste Adressen, Bereiche und der
 * Schalter in der Verwaltung.
 *
 * - Zugangsdaten: dieselben wie die Anmeldung über Google
 *   (`AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`), eigene Weiterleitungsadresse
 *   `<PUBLIC_URL>/api/kalender/google/callback`.
 * - Sichtbar nur, wenn die Zugangsdaten gesetzt sind UND ein Admin es
 *   eingeschaltet hat (InstanceSetting `calendar.google.enabled`, Standard aus).
 * - Ausgehend nur an feste Google-Hosts. Ausnahme NUR für Tests:
 *   `GOOGLE_CALENDAR_TEST_BASE_URL=http://127.0.0.1:<port>` (lokaler
 *   Schein-Server) wirkt ausschließlich mit einer Datenbank, deren Name auf
 *   `_e2e`/`_test` endet (wie `GIT_MIRROR_ALLOW_LOCAL`), und nur für
 *   localhost — im Produktivstack ohne Wirkung.
 */
import { canAdministrate, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { isTestDatabase } from "@/lib/auth/dev-login";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { publicBaseUrl } from "@/mcp/context";

/**
 * Kleinste ausreichende Bereiche (developers.google.com/workspace/calendar/api/auth):
 * Kalenderliste lesen (Zielkalender wählen) und Termine anlegen. Bewusst
 * nicht `calendar.events.owned`: Damit ließe sich in einen gemeinsamen
 * Familienkalender, der dem Partner gehört, nicht schreiben.
 */
export const GOOGLE_CALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar.calendarlist.readonly", "https://www.googleapis.com/auth/calendar.events"] as const;

export const GOOGLE_HOSTS = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  revoke: "https://oauth2.googleapis.com/revoke",
  api: "https://www.googleapis.com/calendar/v3",
} as const;

export const CALENDAR_ENABLED_KEY = "calendar.google.enabled";
export const CALLBACK_PATH = "/api/kalender/google/callback";
export const HTTP_TIMEOUT_MS = 10_000;

export type GoogleCalendarConfig = {
  clientId: string;
  clientSecret: string;
  authUrl: string;
  tokenUrl: string;
  revokeUrl: string;
  apiBase: string;
  redirectUri: string;
  /** Gegen den Schein-Server (nur Tests). */
  test: boolean;
};

/** Schein-Server-Adresse, falls in dieser Umgebung erlaubt — sonst null. */
export function testBaseUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.GOOGLE_CALENDAR_TEST_BASE_URL?.trim();
  if (!raw || !isTestDatabase(env.DATABASE_URL)) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(u.hostname)) return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

export function googleCalendarConfig(env: NodeJS.ProcessEnv = process.env): GoogleCalendarConfig | null {
  const test = testBaseUrl(env);
  const clientId = env.AUTH_GOOGLE_ID?.trim() || (test ? "schein-client" : "");
  const clientSecret = env.AUTH_GOOGLE_SECRET?.trim() || (test ? "schein-geheimnis" : "");
  const base = publicBaseUrl(env);
  if (!clientId || !clientSecret || !base) return null;
  return {
    clientId,
    clientSecret,
    authUrl: test ? `${test}/o/oauth2/v2/auth` : GOOGLE_HOSTS.auth,
    tokenUrl: test ? `${test}/token` : GOOGLE_HOSTS.token,
    revokeUrl: test ? `${test}/revoke` : GOOGLE_HOSTS.revoke,
    apiBase: test ? `${test}/calendar/v3` : GOOGLE_HOSTS.api,
    redirectUri: `${base}${CALLBACK_PATH}`,
    test: Boolean(test),
  };
}

export async function isGoogleCalendarEnabled(): Promise<boolean> {
  const row = await prisma.instanceSetting.findUnique({ where: { key: CALENDAR_ENABLED_KEY } });
  return row?.value === true;
}

export type GoogleCalendarAvailability = { credentials: boolean; enabled: boolean; available: boolean; redirectUri: string | null };

/** Weg 2 sichtbar? Zugangsdaten gesetzt UND eingeschaltet. */
export async function googleCalendarAvailability(env: NodeJS.ProcessEnv = process.env): Promise<GoogleCalendarAvailability> {
  const cfg = googleCalendarConfig(env);
  const enabled = await isGoogleCalendarEnabled();
  return { credentials: Boolean(cfg), enabled, available: Boolean(cfg) && enabled, redirectUri: cfg?.redirectUri ?? null };
}

/** Schalter der Verwaltung (nur Admins über die Web-Sitzung; einschalten nur mit Zugangsdaten). */
export async function setGoogleCalendarEnabled(actor: Actor, enabled: boolean): Promise<void> {
  if (!canAdministrate(actor)) throw new AccessDeniedError();
  if (enabled && !googleCalendarConfig()) throw new ValidationError("Zuerst AUTH_GOOGLE_ID und AUTH_GOOGLE_SECRET setzen (docs/betrieb/zugangsdaten.md, Abschnitt 9).");
  await prisma.$transaction(async (tx) => {
    await tx.instanceSetting.upsert({ where: { key: CALENDAR_ENABLED_KEY }, create: { key: CALENDAR_ENABLED_KEY, value: enabled }, update: { value: enabled } });
    await audit({ actor, action: "settings.calendar_google", entityType: "InstanceSetting", entityId: CALENDAR_ENABLED_KEY, details: { enabled } }, tx);
  });
}
